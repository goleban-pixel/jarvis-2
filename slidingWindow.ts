import type { Redis } from 'ioredis';

/**
 * Atomik sliding-window sayacı (Redis ZSET + Lua).
 * Pencere dışındaki kayıtları siler, yenisini ekler, penceredeki toplamı döner.
 */
const LUA = `
local key    = KEYS[1]
local now    = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local member = ARGV[3]
redis.call('ZREMRANGEBYSCORE', key, 0, now - window)
redis.call('ZADD', key, now, member)
local c = redis.call('ZCARD', key)
redis.call('PEXPIRE', key, window)
return c
`;

export async function hit(r: Redis, key: string, windowMs: number, member?: string): Promise<number> {
  const now = Date.now();
  const m = member ?? `${now}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    return (await r.eval(LUA, 1, key, now, windowMs, m)) as number;
  } catch {
    return 0; // Redis hatası (dolu/erişilemez) → sayaç devre dışı, bot cevap vermeye devam eder
  }
}

/** Penceredeki üyeleri (ör. son 10 sn katılan kullanıcılar) getirir. */
export async function members(r: Redis, key: string, windowMs: number): Promise<string[]> {
  return r.zrangebyscore(key, Date.now() - windowMs, '+inf').catch(() => [] as string[]);
}

/** Basit hız sınırı: true = izin ver */
export async function allow(r: Redis, key: string, limit: number, windowMs: number) {
  return (await hit(r, key, windowMs)) <= limit;
}
