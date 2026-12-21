/**
 * Kara liste eşitleme: güncel phishing alan adı beslemelerini indirir,
 * geçici bir Redis SET'e doldurup RENAME ile ATOMİK olarak değiştirir (okuyucular hiç boş liste görmez).
 * Elle eklenen alan adları (domain_blacklist, source='manual') her zaman korunur.
 * Çoklu süreçte yalnızca biri eşitler (Redis kilidi).
 */
import { config } from '../config.js';
import { q } from '../core/db.js';
import { child } from '../core/logger.js';
import { K, redis } from '../core/redis.js';
import { chunk } from '../core/util.js';

const log = child('blacklist');

export async function syncBlacklist() {
  const lock = await redis.set('jv:lock:blacklist', '1', 'EX', 600, 'NX');
  if (!lock) return;
  const t = Date.now();
  const tmp = K.blacklist() + ':tmp';
  await redis.del(tmp);
  let total = 0;
  for (const feed of config.PHISHING_FEEDS) {
    try {
      const res = await fetch(feed, { signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const domains = (await res.text()).split('\n').map((l) => l.trim().toLowerCase()).filter((l) => l && !l.startsWith('#') && l.includes('.'));
      for (const c of chunk(domains, 5000)) await redis.sadd(tmp, ...c);
      total += domains.length;
    } catch (e) {
      log.warn({ feed, err: (e as Error).message }, 'besleme indirilemedi');
    }
  }
  const { rows } = await q(`SELECT domain FROM domain_blacklist`);
  if (rows.length) for (const c of chunk(rows.map((r) => r.domain as string), 5000)) await redis.sadd(tmp, ...c);
  if ((await redis.scard(tmp)) > 0) await redis.rename(tmp, K.blacklist());
  log.info({ total, manual: rows.length, ms: Date.now() - t }, '🛡️ kara liste güncellendi');
}

export async function addManual(domain: string) {
  await q(`INSERT INTO domain_blacklist (domain, source) VALUES ($1, 'manual') ON CONFLICT DO NOTHING`, [domain]);
  await redis.sadd(K.blacklist(), domain);
}

export function startBlacklistSync() {
  syncBlacklist().catch((e) => log.error({ err: e }, 'ilk eşitleme hatası'));
  setInterval(() => syncBlacklist().catch(() => {}), config.BLACKLIST_SYNC_MINUTES * 6e4).unref();
}
