/**
 * SES KONTROL DÜZLEMİ (çok sunucu, çok süreç)
 *  - Gateway süreci "katıl/ayrıl" komutlarını Redis Pub/Sub ile yayınlar.
 *  - Her voice-worker dinler; KATIL'da Redis kilidini (SET NX) ilk alan oturumu açar → bir sunucu = tek oturum.
 *  - Sahiplik anahtarı 30 sn'de bir yenilenir; worker çökerse anahtar düşer, başka worker devralabilir.
 *  - Kapasite: worker başına VOICE_MAX_SESSIONS; dolu worker kilit almaz.
 */
import { child } from '../core/logger.js';
import { createRedis, K, redis } from '../core/redis.js';
import { uid } from '../core/util.js';
import { VoiceSession } from './session.js';

const log = child('voice-ctl');
const CHANNEL = 'jv:voice:cmd';
const WORKER_ID = `${process.env.HOSTNAME ?? 'local'}-${uid().slice(0, 6)}`;
const MAX = Number(process.env.VOICE_MAX_SESSIONS ?? 25);

/** Kullanıcının bulunduğu ses kanalı (gateway VOICE_STATE olaylarından tutulur) — `${server}:${user}` → kanal */
export const voiceLocation = new Map<string, string>();

type Cmd = { op: 'join'; serverId: string; channelId: string; by: string } | { op: 'leave'; serverId: string };

export async function requestJoin(serverId: string, channelId: string, by: string) {
  await redis.publish(CHANNEL, JSON.stringify({ op: 'join', serverId, channelId, by } satisfies Cmd));
}
export async function requestLeave(serverId: string) {
  await redis.publish(CHANNEL, JSON.stringify({ op: 'leave', serverId } satisfies Cmd));
}
export async function voiceStatus(serverId: string) { return redis.get(K.voiceOwner(serverId)); }

export function startVoiceWorker() {
  const sessions = new Map<string, VoiceSession>();
  const sub = createRedis('voice-sub');
  sub.subscribe(CHANNEL);
  sub.on('message', async (_ch, raw) => {
    const cmd = JSON.parse(raw) as Cmd;
    try {
      if (cmd.op === 'join') {
        const mine = sessions.get(cmd.serverId);
        if (mine) { if (mine.channelId === cmd.channelId) return; await mine.stop(); sessions.delete(cmd.serverId); await redis.del(K.voiceOwner(cmd.serverId)); }
        if (sessions.size >= MAX) return;
        const got = await redis.set(K.voiceOwner(cmd.serverId), `${WORKER_ID}:${cmd.channelId}`, 'EX', 60, 'NX');
        if (!got) return; // başka worker aldı
        const s = new VoiceSession(cmd.serverId, cmd.channelId);
        sessions.set(cmd.serverId, s);
        await s.start().catch(async (e) => {
          log.error({ err: e.message, server: cmd.serverId }, 'sese katılınamadı');
          sessions.delete(cmd.serverId);
          await redis.del(K.voiceOwner(cmd.serverId));
        });
      } else if (cmd.op === 'leave') {
        const s = sessions.get(cmd.serverId);
        if (!s) return;
        await s.stop();
        sessions.delete(cmd.serverId);
        await redis.del(K.voiceOwner(cmd.serverId));
      }
    } catch (e) { log.error({ err: e }, 'ses komutu hatası'); }
  });
  setInterval(() => { for (const id of sessions.keys()) void redis.expire(K.voiceOwner(id), 60); }, 30_000).unref();
  const shutdown = async () => { for (const [id, s] of sessions) { await s.stop().catch(() => {}); await redis.del(K.voiceOwner(id)); } };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
  log.info({ worker: WORKER_ID, max: MAX }, '🎧 ses işçisi hazır');
}
