/**
 * TTS soyutlaması → 24 kHz mono PCM16 parçaları üretir (akış halinde, düşük gecikme)
 *  - Cartesia Sonic (WebSocket, kalıcı bağlantı, ~90 ms ilk ses)
 *  - ElevenLabs Flash (HTTP stream)
 */
import WebSocket from 'ws';
import { config } from '../config.js';
import { uid } from '../core/util.js';

export const TTS_RATE = 24000;

export interface TTS {
  synth(text: string, signal: AbortSignal): AsyncGenerator<Buffer>;
  close(): void;
}

class CartesiaTTS implements TTS {
  private ws?: WebSocket;
  private listeners = new Map<string, (m: any) => void>();

  private conn(): Promise<WebSocket> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return Promise.resolve(this.ws);
    return new Promise((res, rej) => {
      const ws = new WebSocket(`wss://api.cartesia.ai/tts/websocket?api_key=${config.CARTESIA_API_KEY}&cartesia_version=2024-11-13`);
      ws.on('open', () => { this.ws = ws; res(ws); });
      ws.on('error', rej);
      ws.on('message', (raw) => { try { const m = JSON.parse(raw.toString()); this.listeners.get(m.context_id)?.(m); } catch { /* yok say */ } });
    });
  }

  async *synth(text: string, signal: AbortSignal): AsyncGenerator<Buffer> {
    const ws = await this.conn();
    const ctx = uid();
    const queue: (Buffer | null | Error)[] = [];
    let wake: (() => void) | null = null;
    const push = (x: Buffer | null | Error) => { queue.push(x); wake?.(); };
    this.listeners.set(ctx, (m) => {
      if (m.type === 'chunk') push(Buffer.from(m.data, 'base64'));
      else if (m.type === 'done') push(null);
      else if (m.type === 'error') push(new Error(m.error ?? 'cartesia hatası'));
    });
    const onAbort = () => { ws.send(JSON.stringify({ context_id: ctx, cancel: true })); push(null); };
    signal.addEventListener('abort', onAbort, { once: true });
    ws.send(JSON.stringify({
      model_id: config.CARTESIA_MODEL, transcript: text, language: config.STT_LANGUAGE, context_id: ctx,
      voice: { mode: 'id', id: config.CARTESIA_VOICE_ID },
      output_format: { container: 'raw', encoding: 'pcm_s16le', sample_rate: TTS_RATE },
    }));
    try {
      for (;;) {
        if (!queue.length) await new Promise<void>((r) => (wake = r));
        wake = null;
        const x = queue.shift()!;
        if (x === null) return;
        if (x instanceof Error) throw x;
        yield x;
      }
    } finally {
      this.listeners.delete(ctx);
      signal.removeEventListener('abort', onAbort);
    }
  }
  close() { this.ws?.close(); }
}

class ElevenLabsTTS implements TTS {
  async *synth(text: string, signal: AbortSignal): AsyncGenerator<Buffer> {
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${config.ELEVENLABS_VOICE_ID}/stream?output_format=pcm_${TTS_RATE}&optimize_streaming_latency=3`, {
      method: 'POST', signal,
      headers: { 'xi-api-key': config.ELEVENLABS_API_KEY ?? '', 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, model_id: config.ELEVENLABS_MODEL, voice_settings: { stability: 0.55, similarity_boost: 0.8, style: 0.15 } }),
    });
    if (!res.ok || !res.body) throw new Error(`ElevenLabs ${res.status}`);
    for await (const c of res.body as unknown as AsyncIterable<Uint8Array>) yield Buffer.from(c);
  }
  close() { /* bağlantısız */ }
}

/** Gemini TTS — ek anahtar gerektirmez (GEMINI_API_KEY). Cümle başına çağrılır; 24 kHz PCM döner. */
class GeminiTTS implements TTS {
  async *synth(text: string, signal: AbortSignal): AsyncGenerator<Buffer> {
    const { llm } = await import('../ai/llm/provider.js');
    const r = await llm().raw().models.generateContent({
      model: config.GEMINI_TTS_MODEL,
      contents: [{ role: 'user', parts: [{ text: `Sakin, kendinden emin, hafif İngiliz uşağı zarafetinde, doğal Türkçe konuş: ${text}` }] }],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: config.GEMINI_TTS_VOICE } } },
        abortSignal: signal,
      },
    });
    const part = r.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
    if (!part?.inlineData?.data) throw new Error('Gemini TTS ses döndürmedi');
    const pcm = Buffer.from(part.inlineData.data, 'base64');
    const rate = Number(/rate=(\d+)/.exec(part.inlineData.mimeType ?? '')?.[1] ?? TTS_RATE);
    // farklı örnekleme hızı gelirse basit doğrusal yeniden örnekleme (24 kHz'e)
    if (rate === TTS_RATE) { yield pcm; return; }
    const src = new Int16Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.byteLength / 2));
    const out = new Int16Array(Math.floor((src.length * TTS_RATE) / rate));
    for (let i = 0; i < out.length; i++) out[i] = src[Math.min(src.length - 1, Math.floor((i * rate) / TTS_RATE))];
    yield Buffer.from(out.buffer);
  }
  close() { /* bağlantısız */ }
}

export const createTTS = (): TTS =>
  config.TTS_PROVIDER === 'elevenlabs' ? new ElevenLabsTTS() : config.TTS_PROVIDER === 'cartesia' ? new CartesiaTTS() : new GeminiTTS();

/** LLM akışını cümlelere böler → ilk cümle hazır olur olmaz seslendirmeye başlanır */
export async function* sentences(stream: AsyncIterable<string>): AsyncGenerator<string> {
  let buf = '';
  for await (const t of stream) {
    buf += t;
    let m: RegExpMatchArray | null;
    while ((m = buf.match(/^(.+?[.!?…:;])(\s+|$)/s)) && m[1].length > 12) {
      yield m[1].trim();
      buf = buf.slice(m[0].length);
    }
    if (buf.length > 220) { const cut = buf.lastIndexOf(',', 200); const i = cut > 40 ? cut + 1 : 200; yield buf.slice(0, i).trim(); buf = buf.slice(i); }
  }
  if (buf.trim()) yield buf.trim();
}
