import { Redis } from 'ioredis';
import { config } from '../config.js';
import { child } from './logger.js';

const log = child('redis');

export function createRedis(name: string, bullmq = false) {
  const r = new Redis(config.REDIS_URL, {
    // BullMQ engelleyici komutlar için null ister
    maxRetriesPerRequest: bullmq ? null : 3,
    enableReadyCheck: true,
    lazyConnect: true, // ilk komutta bağlanır (derleme/manifest sırasında gereksiz bağlantı yok)
    connectionName: `jarvis:${name}`,
  });
  r.on('error', (e) => log.error({ err: e.message, name }, 'redis hatası'));
  return r;
}

export const redis = createRedis('main');

/**
 * Redis anahtar stratejisi — tek yerden.
 * Biçim: jv:<alan>:<kapsam>:<id>  (jv = jarvis ad alanı; çok kiracılı kümelerde çakışmaz)
 */
export const K = {
  // önbellek
  serverSettings: (s: string) => `jv:cache:server:${s}`, // HASH/JSON, TTL 5dk
  msgCache: (ch: string, m: string) => `jv:msg:${ch}:${m}`, // silme/düzenleme farkı için, TTL 7g
  userProfile: (u: string) => `jv:cache:user:${u}`,
  // hız sınırı / cooldown
  cooldown: (cmd: string, u: string) => `jv:cd:${cmd}:${u}`, // SET NX PX
  rate: (bucket: string, id: string) => `jv:rl:${bucket}:${id}`, // ZSET sliding window
  // güvenlik
  joins: (s: string) => `jv:sec:joins:${s}`, // ZSET (sliding window)
  msgRate: (s: string, u: string) => `jv:sec:msg:${s}:${u}`, // ZSET
  dupContent: (s: string, h: string) => `jv:sec:dup:${s}:${h}`, // ZSET of userIds
  lockdown: (s: string) => `jv:sec:lockdown:${s}`, // JSON önceki izinler
  blacklist: () => `jv:sec:blacklist`, // SET alan adları
  whitelist: (s: string) => `jv:sec:wl:${s}`, // SET
  exemptRoles: (s: string) => `jv:sec:exempt:${s}`, // SET
  urlVerdict: (h: string) => `jv:sec:url:${h}`, // yönlendirme analizi önbelleği
  // oyun
  game: (id: string) => `jv:game:${id}`, // JSON oturum, TTL
  gameChannel: (ch: string) => `jv:game:ch:${ch}`, // aktif oturum id
  gameLock: (id: string) => `jv:game:lock:${id}`,
  // yapay zeka
  shortMem: (s: string, ch: string, u: string) => `jv:ai:stm:${s}:${ch}:${u}`, // LIST son N tur
  webCache: (h: string) => `jv:ai:web:${h}`,
  newsCache: (h: string) => `jv:ai:news:${h}`,
  pending: (id: string) => `jv:pending:${id}`, // onay bekleyen işlemler
  // ses
  voiceOwner: (s: string) => `jv:voice:owner:${s}`, // hangi worker sahip
};
