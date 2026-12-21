import { createHash, randomUUID } from 'node:crypto';

/** Türkçe duyarlı normalleştirme: küçük harf, aksan/şapka temizliği. */
export function norm(s: string): string {
  return s
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '');
}

export const tokens = (s: string) => norm(s).split(/[^a-z0-9]+/).filter((t) => t.length > 1);

export const sha1 = (s: string) => createHash('sha1').update(s).digest('hex');
export const uid = () => randomUUID().replace(/-/g, '').slice(0, 16);
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** "10dk", "2s", "1g", "30sn", "10m", "1h", "1d", "10 dakika" → ms */
export function parseDuration(input: string): number | null {
  const s = norm(input).replace(/\s+/g, '');
  const re = /(\d+(?:\.\d+)?)(saniye|dakika|hafta|saat|gun|sn|sa|dk|hf|s|m|h|g|d|w)?/g; // uzun birimler önce (sa ≠ s)
  const unit: Record<string, number> = {
    saniye: 1e3, sn: 1e3, s: 1e3,
    dakika: 6e4, dk: 6e4, m: 6e4,
    saat: 36e5, sa: 36e5, h: 36e5,
    gun: 864e5, g: 864e5, d: 864e5,
    hafta: 6048e5, hf: 6048e5, w: 6048e5,
  };
  let total = 0;
  let matched = false;
  for (const m of s.matchAll(re)) {
    if (!m[1]) continue;
    matched = true;
    total += parseFloat(m[1]) * (unit[m[2] ?? 'dk'] ?? 6e4);
  }
  return matched && total > 0 ? Math.round(total) : null;
}

export function fmtDuration(ms: number): string {
  const parts: string[] = [];
  const d = Math.floor(ms / 864e5); if (d) parts.push(`${d} gün`);
  const h = Math.floor((ms % 864e5) / 36e5); if (h) parts.push(`${h} saat`);
  const m = Math.floor((ms % 36e5) / 6e4); if (m) parts.push(`${m} dakika`);
  const s = Math.floor((ms % 6e4) / 1e3); if (s && !d) parts.push(`${s} saniye`);
  return parts.join(' ') || '0 saniye';
}

/** Mention ayrıştırma: <@123>, <@!123>, @123 veya çıplak id */
export function parseUserId(s: string): string | null {
  const m = s.match(/^<@!?([\w-]+)>$/) ?? s.match(/^@?([\w-]{5,})$/);
  return m ? m[1] : null;
}
export function parseChannelId(s: string): string | null {
  const m = s.match(/^<#([\w-]+)>$/) ?? s.match(/^#?([\w-]{5,})$/);
  return m ? m[1] : null;
}
export function parseRoleId(s: string): string | null {
  const m = s.match(/^<@&([\w-]+)>$/) ?? s.match(/^&?([\w-]{5,})$/);
  return m ? m[1] : null;
}

/** Deterministik PRNG (mulberry32) — prosedürel oyunlar için tohumlu rastgelelik */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const pick = <T>(arr: readonly T[], r: () => number = Math.random): T => arr[Math.floor(r() * arr.length)];
export function shuffle<T>(arr: T[], r: () => number = Math.random): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

export const chunk = <T>(arr: T[], n: number) =>
  Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

export const truncate = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
