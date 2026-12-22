/**
 * SESLİ KANAL OTURUMU (LiveKit)
 *
 *   Kullanıcı mikrofonu ─▶ AudioStream(16 kHz) ─▶ Deepgram STT (kişi başı akış, VAD olayları)
 *        │                                              │ utterance
 *        │ speechStart / partial (BARGE-IN)              ▼
 *        └──────── konuşan varsa: TTS'i kes ◀─── LLM (akış) ─▶ cümle böl ─▶ TTS (24 kHz) ─▶ AudioSource ─▶ odaya
 *
 * Kurallar:
 *  - Söz kesmeme: Biri konuşurken Jarvis başlamaz (konuşma bitene kadar en fazla 3 sn bekler).
 *  - Barge-in: Jarvis konuşurken kullanıcı konuşmaya başlarsa ses kuyruğu anında boşaltılır, LLM/TTS iptal edilir.
 *  - Uyandırma kelimesi: Odada birden fazla kişi varsa "Jarvis" ile başlayan cümlelere yanıt verir;
 *    yanıttan sonraki 20 sn "sohbet penceresi" boyunca uyandırma kelimesi gerekmez.
 */
import {
  AudioFrame, AudioSource, AudioStream, EncryptionType, LocalAudioTrack, Room, RoomEvent, TrackKind, TrackPublishOptions, TrackSource,
  type RemoteParticipant, type RemoteTrack,
} from '@livekit/rtc-node';
import { config } from '../config.js';
import { think } from '../ai/agent.js';
import { llm } from '../ai/llm/provider.js';
import { pushShortTerm, shortTerm } from '../ai/memory.js';
import { jarvisSystem } from '../ai/persona.js';
import { child } from '../core/logger.js';
import { getHitap } from '../core/settings.js';
import { norm, sleep } from '../core/util.js';
import type { Message } from '../tebhos/types.js';
import { DeepgramStream } from './stt.js';
import { createTTS, sentences, TTS_RATE, type TTS } from './tts.js';

const log = child('voice');
const FRAME = TTS_RATE / 50; // 20 ms
const TOOL_HINT = /(haber|güncel|bugün|son dakika|ara\b|araştır|hava durumu|skor|fiyat|komut|sustur|oyun|çiz|görsel|hatırla)/i;

export class VoiceSession {
  private room = new Room();
  private source = new AudioSource(TTS_RATE, 1);
  private tts: TTS = createTTS();
  private listeners = new Map<string, { stt: DeepgramStream; stop: () => void }>();
  private speakingUsers = new Set<string>();
  private botSpeaking = false;
  private current?: AbortController;
  private convoUntil = new Map<string, number>();
  private names = new Map<string, string>();
  private queue: Promise<void> = Promise.resolve();
  public readonly startedAt = Date.now();

  public readonly connectionId: string;

  constructor(public serverId: string, public channelId: string, private grant: { endpoint: string; token: string; connectionId: string; e2eeKey?: string }, public textChannelId?: string) {
    this.connectionId = grant.connectionId;
  }

  async start() {
    const { endpoint: url, token, e2eeKey } = this.grant;
    this.room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack, _pub, p: RemoteParticipant) => {
      if (track.kind === TrackKind.KIND_AUDIO) this.listen(p, track);
    });
    this.room.on(RoomEvent.TrackUnsubscribed, (_t, _pub, p: RemoteParticipant) => this.unlisten(p.identity));
    this.room.on(RoomEvent.ParticipantDisconnected, (p: RemoteParticipant) => this.unlisten(p.identity));
    this.room.on(RoomEvent.Disconnected, () => log.warn({ server: this.serverId }, 'LiveKit bağlantısı koptu'));
    await this.room.connect(url, token, {
      autoSubscribe: true, dynacast: false,
      // TEBHOS ses odaları uçtan uca şifreli olabilir: anahtar geldiyse hem dinleme hem konuşma şifrelenir
      ...(e2eeKey ? { encryption: { encryptionType: EncryptionType.GCM, keyProviderOptions: { sharedKey: new TextEncoder().encode(e2eeKey) } } } : {}),
    });
    const track = LocalAudioTrack.createAudioTrack('jarvis-voice', this.source);
    await this.room.localParticipant!.publishTrack(track, new TrackPublishOptions({ source: TrackSource.SOURCE_MICROPHONE, dtx: false, red: false }));
    log.info({ server: this.serverId, channel: this.channelId }, '🎙️ sesli kanala katıldım');
    void this.say(`Sistemler çevrimiçi. Dinliyorum.`);
  }

  private listen(p: RemoteParticipant, track: RemoteTrack) {
    if (this.listeners.has(p.identity)) return;
    if (!config.DEEPGRAM_API_KEY) { log.warn('DEEPGRAM_API_KEY yok — STT kapalı'); return; }
    this.names.set(p.identity, p.name || p.identity);
    const stt = new DeepgramStream(p.identity, 16000);
    const stream = new AudioStream(track, { sampleRate: 16000, numChannels: 1 });
    let alive = true;
    (async () => {
      for await (const frame of stream as unknown as AsyncIterable<AudioFrame>) {
        if (!alive) break;
        stt.write(frame.data);
      }
    })().catch((e) => log.warn({ err: e.message }, 'ses akışı bitti'));

    const bargeIn = () => {
      this.speakingUsers.add(p.identity);
      if (this.botSpeaking) { log.debug({ who: p.identity }, '✋ barge-in'); this.interrupt(); }
    };
    stt.on('speechStart', bargeIn);
    stt.on('partial', (t: string) => { if (t.split(' ').length >= 2) bargeIn(); });
    stt.on('utterance', (text: string) => { this.speakingUsers.delete(p.identity); this.onUtterance(p.identity, text); });
    stt.on('closed', () => { this.unlisten(p.identity); });
    this.listeners.set(p.identity, { stt, stop: () => { alive = false; stt.close(); } });
  }

  private unlisten(id: string) {
    this.listeners.get(id)?.stop();
    this.listeners.delete(id);
    this.speakingUsers.delete(id);
  }

  private interrupt() {
    this.current?.abort();
    this.source.clearQueue();
    this.botSpeaking = false;
  }

  private onUtterance(userId: string, text: string) {
    const humans = this.room.remoteParticipants.size;
    const wake = norm(config.VOICE_WAKE_WORD);
    const n = norm(text);
    const inConvo = (this.convoUntil.get(userId) ?? 0) > Date.now();
    if (humans > 1 && !inConvo && !n.includes(wake)) return; // kalabalıkta uyandırma kelimesi şart
    const clean = text.replace(new RegExp(`^\\s*(hey\\s+)?${config.VOICE_WAKE_WORD}[,!.\\s]*`, 'i'), '').trim();
    if (!clean) { void this.say('Efendim?'); this.convoUntil.set(userId, Date.now() + 20_000); return; }
    // sıraya koy: aynı anda iki cevap üst üste binmez
    this.queue = this.queue.then(() => this.respond(userId, clean)).catch((e) => log.error({ err: e }, 'yanıt hatası'));
  }

  private async respond(userId: string, text: string) {
    this.interrupt();
    const ac = new AbortController();
    this.current = ac;
    const t0 = Date.now();
    const fake: Message = {
      id: `voice-${t0}`, channelId: this.channelId, serverId: this.serverId,
      author: { id: userId, username: this.names.get(userId) ?? userId }, content: text, attachments: [], mentions: [], createdAt: t0,
    };
    let textStream: AsyncIterable<string>;
    if (TOOL_HINT.test(text)) {
      // araç gerektiren istek: ajan (web/haber/komut) → tek seferde
      const ans = await think(fake, text, { voice: true, signal: ac.signal });
      textStream = (async function* () { yield ans; })();
    } else {
      // hızlı yol: araçsız akışlı yanıt (ilk ses ~ <1 sn)
      const hitap = await getHitap(userId, config.DEFAULT_HITAP);
      const history = await shortTerm(this.serverId, fake.channelId, userId);
      const system = jarvisSystem({ hitap, userName: fake.author.username, memories: '', now: new Date().toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' }), voice: true });
      const raw = llm().stream({ system, history: [...history, { role: 'user', parts: [{ text }] }], signal: ac.signal, temperature: 0.6, maxTokens: 300 });
      const collected: string[] = [];
      textStream = (async function* () { for await (const c of raw) { collected.push(c); yield c; } await pushShortTerm(fake.serverId!, fake.channelId, userId, text, collected.join('')); })();
    }
    await this.speak(sentences(textStream), ac.signal);
    this.convoUntil.set(userId, Date.now() + 20_000);
    log.debug({ ms: Date.now() - t0, userId }, 'ses yanıtı tamam');
  }

  async say(text: string) {
    const ac = new AbortController();
    this.current = ac;
    await this.speak((async function* () { yield text; })(), ac.signal);
  }

  private async speak(parts: AsyncIterable<string>, signal: AbortSignal) {
    // söz kesme: biri konuşuyorsa bitmesini bekle (en fazla 3 sn)
    for (let i = 0; i < 30 && this.speakingUsers.size && !signal.aborted; i++) await sleep(100);
    let rem = Buffer.alloc(0);
    for await (const sentence of parts) {
      if (signal.aborted) return;
      this.botSpeaking = true;
      try {
        for await (const pcm of this.tts.synth(sentence, signal)) {
          if (signal.aborted) return;
          rem = Buffer.concat([rem, pcm]);
          const bytes = FRAME * 2;
          while (rem.length >= bytes) {
            const slice = rem.subarray(0, bytes);
            rem = rem.subarray(bytes);
            const data = new Int16Array(slice.buffer.slice(slice.byteOffset, slice.byteOffset + bytes));
            await this.source.captureFrame(new AudioFrame(data, TTS_RATE, 1, FRAME));
          }
        }
      } catch (e) {
        if (!signal.aborted) log.warn({ err: (e as Error).message }, 'TTS hatası');
        return;
      } finally {
        if (signal.aborted) this.botSpeaking = false;
      }
    }
    await this.source.waitForPlayout?.();
    this.botSpeaking = false;
  }

  async stop() {
    this.interrupt();
    for (const id of [...this.listeners.keys()]) this.unlisten(id);
    this.tts.close();
    await this.room.disconnect();
    log.info({ server: this.serverId }, 'sesli kanaldan ayrıldım');
  }
}
