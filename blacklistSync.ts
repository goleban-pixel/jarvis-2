/**
 * Kara liste eşitleme: güncel phishing alan adı beslemelerini indirir ve SÜRECİN KENDİ BELLEĞİNDE
 * (Set) tutar. Redis'e yazılmaz → küçük/ücretsiz Redis planları dolmaz (400 bin alan adı ≈ 30-40 MB RAM).
 * Elle eklenen alan adları (domain_blacklist) PostgreSQL'de kalıcıdır ve her eşitlemede eklenir.
 * Her gateway süreci kendi kopyasını indirir.
 */
import { config } from '../config.js';
import { q } from '../core/db.js';
import { child } from '../core/logger.js';
import { K, redis } from '../core/redis.js';

const log = child('blacklist');
const MAX = Number(process.env.BLACKLIST_MAX ?? 500_000);

let domains = new Set<string>();
export const blacklistSize = () => domains.size;
export const isBlacklisted = (d: string) => domains.has(d);

export async function syncBlacklist() {
  const t = Date.now();
  const next = new Set<string>();
  for (const feed of config.PHISHING_FEEDS) {
    try {
      const res = await fetch(feed, { signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      for (const line of (await res.text()).split('\n')) {
        const l = line.trim().toLowerCase();
        if (l && !l.startsWith('#') && l.includes('.')) next.add(l);
        if (next.size >= MAX) break;
      }
    } catch (e) {
      log.warn({ feed, err: (e as Error).message }, 'besleme indirilemedi');
    }
  }
  const { rows } = await q(`SELECT domain FROM domain_blacklist`);
  for (const r of rows) next.add(r.domain as string);
  if (next.size) domains = next; // başarısız indirmede eski listeyi koru
  log.info({ total: domains.size, manual: rows.length, ms: Date.now() - t }, '🛡️ kara liste güncellendi');
}

export async function addManual(domain: string) {
  await q(`INSERT INTO domain_blacklist (domain, source) VALUES ($1, 'manual') ON CONFLICT DO NOTHING`, [domain]);
  domains.add(domain);
}

export function startBlacklistSync() {
  // eski sürümün Redis'e yazdığı dev listeyi sil (Redis'i dolduruyordu)
  redis.del(K.blacklist(), K.blacklist() + ':tmp').catch(() => {});
  syncBlacklist().catch((e) => log.error({ err: e }, 'ilk eşitleme hatası'));
  setInterval(() => syncBlacklist().catch(() => {}), config.BLACKLIST_SYNC_MINUTES * 6e4).unref();
}
