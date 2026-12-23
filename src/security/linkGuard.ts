/**
 * AKILLI LİNK & PHISHING ENGELİ
 * Katmanlar (ucuzdan pahalıya; erken çıkış):
 *  1) Gizlenmiş URL'leri de yakalayan regex (hxxp, [.], (dot), boşluklu)
 *  2) Sunucu beyaz listesi + rol muafiyeti → izin
 *  3) Kara liste (Redis SET, güncel phishing beslemeleri + elle eklenenler; üst alan adları da kontrol edilir)
 *  4) Sezgisel risk puanı: IP adresi, punycode/homoglif, marka benzerliği, şüpheli TLD, @ ile kullanıcı adı hilesi, davet linki, kısaltıcı
 *  5) Yönlendirme analizi: kısaltıcı/şüpheli link → HEAD ile en fazla 5 adım takip (SSRF korumalı), son hedef tekrar puanlanır
 */
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { parse } from 'tldts';
import { createCase } from '../core/cases.js';
import { child } from '../core/logger.js';
import { K, redis } from '../core/redis.js';
import { levenshtein, sha1 } from '../core/util.js';
import { COLORS, embed } from '../tebhos/embed.js';
import { rest } from '../tebhos/rest.js';
import type { Message } from '../tebhos/types.js';
import { isBlacklisted } from './blacklistSync.js';
import { audit } from '../logging/audit.js';
import { isStaff } from '../core/permissions.js';
import { getGuard, isExempt, whitelist } from './guardConfig.js';

const log = child('linkguard');

const URL_RE = /\b((?:h(?:tt|xx)ps?):\/\/|www\.)[^\s<>"'`]+|\b[a-z0-9-]{2,}(?:\.|\[\.\]|\(dot\)|\s\.\s)(?:[a-z0-9-]+(?:\.|\[\.\]))*(?:com|net|org|io|gg|xyz|ru|tk|ml|ga|cf|top|link|click|app|site|online|shop|live|me|co|tr|info|biz|ly|cc|su)\b[^\s<>"']*/gi;
const SHORTENERS = new Set(['bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'is.gd', 'cutt.ly', 'shorturl.at', 'rb.gy', 'ow.ly', 'buff.ly', 'tiny.cc', 'bl.ink', 'rebrand.ly', 'v.gd', 'qr.ae', 'adf.ly', 'shorte.st', 'linktr.ee']);
const RISKY_TLDS = new Set(['tk', 'ml', 'ga', 'cf', 'gq', 'xyz', 'top', 'click', 'link', 'zip', 'mov', 'ru', 'su', 'cn', 'icu', 'buzz', 'rest', 'fit', 'monster']);
const BRANDS = ['tebhos', 'discord', 'steam', 'steamcommunity', 'google', 'instagram', 'facebook', 'paypal', 'apple', 'microsoft', 'epicgames', 'roblox', 'twitch', 'binance', 'garanti', 'ziraat', 'akbank', 'isbank', 'yapikredi', 'papara', 'turkcell', 'edevlet', 'trendyol', 'hepsiburada'];
const INVITE_RE = /(tebhos\.(?:gg|com\/invite)|discord(?:app)?\.(?:gg|com\/invite))\/[\w-]+/i;
const OFFICIAL: Record<string, string[]> = { steam: ['steampowered.com', 'steamcommunity.com'], discord: ['discord.com', 'discord.gg', 'discordapp.com'], tebhos: ['tebhos.com'] };

export interface Verdict { url: string; domain: string; risk: number; reasons: string[]; finalUrl?: string }

export function extractUrls(text: string): string[] {
  const deobf = text.replace(/hxxp/gi, 'http').replace(/\[\.\]|\(dot\)|\s\.\s/gi, '.');
  return [...new Set((deobf.match(URL_RE) ?? []).map((u) => (/^https?:\/\//i.test(u) ? u : 'http://' + u)))].slice(0, 10);
}

async function blacklisted(domain: string): Promise<boolean> {
  // a.b.evil.com → evil.com da kontrol edilir
  const parts = domain.split('.');
  const cands = parts.map((_, i) => parts.slice(i).join('.')).filter((d) => d.includes('.'));
  return cands.some(isBlacklisted);
}

function heuristic(u: URL, p: ReturnType<typeof parse>): { risk: number; reasons: string[] } {
  const reasons: string[] = [];
  let risk = 0;
  const host = u.hostname.toLowerCase();
  if (isIP(host)) { risk += 35; reasons.push('IP adresli link'); }
  if (host.includes('xn--')) { risk += 30; reasons.push('punycode/homoglif alan adı'); }
  if (u.username || u.href.includes('@')) { risk += 25; reasons.push('@ ile kullanıcı adı hilesi'); }
  if (p.publicSuffix && RISKY_TLDS.has(p.publicSuffix)) { risk += 20; reasons.push(`riskli uzantı .${p.publicSuffix}`); }
  if ((p.subdomain?.split('.').length ?? 0) >= 3) { risk += 10; reasons.push('çok katmanlı alt alan adı'); }
  // leetspeak/homoglif normalize: disc0rd → discord, st3am → steam, paypa1 → paypal
  const deLeet = (x: string) => x.replace(/0/g, 'o').replace(/[1!|]/g, 'l').replace(/3/g, 'e').replace(/4|@/g, 'a').replace(/5|\$/g, 's').replace(/7/g, 't').replace(/rn/g, 'm').replace(/vv/g, 'w');
  const rawLabel = (p.domainWithoutSuffix ?? '').toLowerCase();
  const label = deLeet(rawLabel).replace(/[^a-z0-9]/g, '');
  const parts = deLeet(rawLabel).split(/[-_.]/).filter(Boolean);
  for (const b of BRANDS) {
    const official = OFFICIAL[b] ?? [`${b}.com`, `${b}.com.tr`, `${b}.gov.tr`];
    if (official.includes(p.domain ?? '')) continue;
    const near = (x: string) => x !== b && levenshtein(x, b) <= (b.length > 6 ? 2 : 1);
    if ((label !== b || rawLabel !== b) && (near(label) || parts.some(near) || (label.includes(b) && label.length > b.length) || (label === b && rawLabel !== b))) {
      risk += 45; reasons.push(`"${b}" taklidi`); break;
    }
    if (host.includes(b) && !official.some((o) => host.endsWith(o))) { risk += 20; reasons.push(`alt alanda "${b}" geçiyor`); break; }
  }
  if (/(free|bedava|nitro|gift|hediye|claim|airdrop|giveaway|verify|dogrula|login|giris)/i.test(u.href)) { risk += 15; reasons.push('oltalama anahtar kelimesi'); }
  return { risk, reasons };
}

const PRIVATE = [/^10\./, /^127\./, /^169\.254\./, /^172\.(1[6-9]|2\d|3[01])\./, /^192\.168\./, /^0\./, /^::1$/, /^f[cd]/i, /^fe80/i];
async function safeHost(host: string) {
  try {
    const { address } = await lookup(host);
    return !PRIVATE.some((r) => r.test(address));
  } catch { return false; }
}

/** SSRF korumalı yönlendirme takibi (içerik indirmez, yalnızca HEAD/GET başlıkları) */
async function resolveRedirects(url: string, max = 5): Promise<string> {
  let cur = url;
  for (let i = 0; i < max; i++) {
    const u = new URL(cur);
    if (!['http:', 'https:'].includes(u.protocol) || !(await safeHost(u.hostname))) return cur;
    const res = await fetch(cur, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(3000) }).catch(() => null);
    const loc = res?.headers.get('location');
    if (!res || res.status < 300 || res.status >= 400 || !loc) return cur;
    cur = new URL(loc, cur).href;
  }
  return cur;
}

export async function analyze(url: string, cfg: { blockShorteners: boolean; blockInvites: boolean; resolveRedirects: boolean }, wl: Set<string>): Promise<Verdict> {
  let u: URL;
  try { u = new URL(url); } catch { return { url, domain: '', risk: 0, reasons: [] }; }
  const p = parse(u.hostname);
  const domain = (p.domain ?? u.hostname).toLowerCase();
  if (wl.has(domain) || wl.has(u.hostname)) return { url, domain, risk: 0, reasons: ['beyaz liste'] };

  const cacheK = K.urlVerdict(sha1(url));
  const cached = await redis.get(cacheK);
  if (cached) return JSON.parse(cached);

  const v: Verdict = { url, domain, risk: 0, reasons: [] };
  if (await blacklisted(u.hostname.toLowerCase())) { v.risk = 100; v.reasons.push('kara listede (bilinen phishing/zararlı)'); }
  else {
    const h = heuristic(u, p);
    v.risk += h.risk; v.reasons.push(...h.reasons);
    if (cfg.blockInvites && INVITE_RE.test(url)) { v.risk += 70; v.reasons.push('başka sunucu daveti'); }
    const isShort = SHORTENERS.has(domain);
    if (isShort && cfg.blockShorteners) { v.risk += 70; v.reasons.push('link kısaltıcı'); }
    if ((isShort || v.risk >= 20) && cfg.resolveRedirects) {
      const final = await resolveRedirects(url).catch(() => url);
      if (final !== url) {
        v.finalUrl = final;
        const fu = new URL(final);
        const fp = parse(fu.hostname);
        if (await blacklisted(fu.hostname.toLowerCase())) { v.risk = 100; v.reasons.push(`yönlendirme hedefi kara listede: ${fp.domain}`); }
        else if (!wl.has(fp.domain ?? '')) { const fh = heuristic(fu, fp); v.risk += fh.risk; v.reasons.push(...fh.reasons.map((r) => `hedef: ${r}`)); }
      }
    }
  }
  v.risk = Math.min(100, v.risk);
  await redis.set(cacheK, JSON.stringify(v), 'EX', 3600);
  return v;
}

/** true → mesaj engellendi */
export async function onMessage(msg: Message): Promise<boolean> {
  if (!msg.serverId || msg.author.bot) return false;
  const urls = extractUrls(msg.content);
  if (!urls.length) return false;
  const g = (await getGuard(msg.serverId)).linkguard;
  if (!g.enabled || (await isExempt(msg.serverId, msg.member?.roles ?? [], 'link'))) return false;
  const wl = await whitelist(msg.serverId);
  const verdicts = await Promise.all(urls.map((u) => analyze(u, g, wl)));
  const worst = verdicts.sort((a, b) => b.risk - a.risk)[0];
  if (!worst || worst.risk < g.maxRisk) return false;
  if (await isStaff(msg.serverId, msg.author.id, msg.member)) return false; // yetkililer muaf

  log.info({ server: msg.serverId, user: msg.author.id, worst }, 'link engellendi');
  await audit.blocked(msg, 'Link engeli', `${worst.domain} (risk ${worst.risk}/100): ${worst.reasons.slice(0, 3).join(', ')}`).catch(() => {});
  await rest.deleteMessage(msg.channelId, msg.id, `Link engeli: ${worst.reasons.join(', ')}`).catch(() => {});
  if (g.action !== 'delete') {
    await rest.send(msg.channelId, { embeds: [embed().color(COLORS.danger).desc(`🛡️ <@${msg.author.id}>, paylaştığınız bağlantıyı güvenlik nedeniyle kaldırdım.\n**Sebep:** ${worst.reasons.slice(0, 3).join(', ')}`).build()] }).catch(() => {});
  }
  if (g.action === 'delete_timeout' || worst.risk >= 100) {
    await rest.timeout(msg.serverId, msg.author.id, 30 * 6e4, 'Zararlı link').catch(() => {});
    await createCase({ serverId: msg.serverId, action: 'timeout', userId: msg.author.id, moderatorId: 'jarvis', reason: `Zararlı link: ${worst.domain}`, durationMs: 30 * 6e4, via: 'linkguard' });
  }
  return true;
}
