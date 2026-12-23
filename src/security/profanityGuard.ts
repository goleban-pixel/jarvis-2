/**
 * Küfür engeli — mesajı siler, kişiyi uyarır, tekrarlarsa susturur, kayıt defterine yazar.
 * Varsayılan AÇIK. Ayarlar: servers.settings.kufur = { enabled, mild, words[] }
 * Ceza basamakları (1 saat içinde): 1-2 → uyarı · 3 → 10 dk susturma · 5+ → 1 saat susturma
 * Düzenlenen mesajlar da denetlenir (önce temiz yazıp sonra küfre çevirme hilesi).
 */
import { createCase } from '../core/cases.js';
import { isStaff } from '../core/permissions.js';
import { child } from '../core/logger.js';
import { K, redis } from '../core/redis.js';
import { getServer } from '../core/settings.js';
import { audit } from '../logging/audit.js';
import { COLORS, embed } from '../tebhos/embed.js';
import { rest } from '../tebhos/rest.js';
import type { Message } from '../tebhos/types.js';
import { isExempt } from './guardConfig.js';
import { detectProfanity } from './profanity.js';

const log = child('kufur');

export interface KufurCfg { enabled: boolean; mild: boolean; words: string[]; staff: boolean }
export async function kufurCfg(serverId: string): Promise<KufurCfg> {
  const k = (await getServer(serverId)).settings.kufur ?? {};
  // staff: yetkililer de denetlensin mi? Varsayılan HAYIR (yetkililer muaf)
  return { enabled: k.enabled !== false, mild: k.mild !== false, words: k.words ?? [], staff: k.staff === true };
}

async function punish(m: { id: string; channelId: string; serverId: string; author: { id: string; username: string }; content: string }, match: string) {
  await audit.blocked(m, 'Küfür engeli', `yakalanan: "${match}"`).catch(() => {});
  await rest.deleteMessage(m.channelId, m.id, 'Küfür engeli').catch(() => {});
  const key = `jv:kufur:strike:${m.serverId}:${m.author.id}`;
  const strikes = Number(await redis.multi().incr(key).expire(key, 3600).exec().then((r) => r?.[0]?.[1] ?? 1).catch(() => 1));
  let extra = '';
  const ms = strikes >= 5 ? 60 * 6e4 : strikes >= 3 ? 10 * 6e4 : 0;
  if (ms) {
    const ok = await rest.timeout(m.serverId, m.author.id, ms, `Küfür (${strikes}. kez)`).then(() => true, () => false);
    if (ok) {
      await createCase({ serverId: m.serverId, action: 'timeout', userId: m.author.id, moderatorId: 'jarvis', reason: `Küfür (${strikes}. kez)`, durationMs: ms, via: 'kufur' }).catch(() => {});
      extra = ` ${ms >= 36e5 ? '1 saat' : '10 dakika'} susturuldunuz.`;
    }
  } else extra = ` (${strikes}/3 — 3. uyarıda susturulursunuz)`;
  const warn = await rest.send(m.channelId, { embeds: [embed().color(COLORS.danger).desc(`🤬 <@${m.author.id}>, bu sunucuda küfür yasak; mesajınızı kaldırdım.${extra}`).build()] }).catch(() => null);
  if (warn) setTimeout(() => rest.deleteMessage(m.channelId, warn.id).catch(() => {}), 8000).unref();
  log.info({ server: m.serverId, user: m.author.id, match, strikes }, 'küfür engellendi');
}

/** true → mesaj engellendi */
export async function onMessage(msg: Message): Promise<boolean> {
  if (!msg.serverId || msg.author.bot || !msg.content) return false;
  const cfg = await kufurCfg(msg.serverId);
  if (!cfg.enabled) return false;
  if (await isExempt(msg.serverId, msg.member?.roles ?? [], 'kufur')) return false;
  const hit0 = detectProfanity(msg.content, { extra: cfg.words, allowMild: !cfg.mild });
  if (!hit0) return false;
  if (!cfg.staff && (await isStaff(msg.serverId, msg.author.id, msg.member))) return false; // yetkililer muaf
  const hit = detectProfanity(msg.content, { extra: cfg.words, allowMild: !cfg.mild });
  if (!hit) return false;
  await punish({ ...msg, serverId: msg.serverId }, hit.match);
  return true;
}

/** Düzenlenen mesaj: yazarı mesaj önbelleğinden bulunur */
export async function onEdit(after: { id: string; channelId: string; serverId?: string; content?: string }) {
  if (!after.serverId || !after.content) return;
  const cfg = await kufurCfg(after.serverId);
  if (!cfg.enabled) return;
  const hit = detectProfanity(after.content, { extra: cfg.words, allowMild: !cfg.mild });
  if (!hit) return;
  const cached = await redis.get(K.msgCache(after.channelId, after.id)).catch(() => null);
  const c = cached ? JSON.parse(cached) : null;
  if (!c?.a) { await rest.deleteMessage(after.channelId, after.id, 'Küfür engeli').catch(() => {}); return; }
  const member = await rest.getMember(after.serverId, c.a).catch(() => null);
  if (member && (await isExempt(after.serverId, member.roles, 'kufur'))) return;
  if (!cfg.staff && (await isStaff(after.serverId, c.a, member ?? undefined))) return;
  await punish({ id: after.id, channelId: after.channelId, serverId: after.serverId, author: { id: c.a, username: c.n ?? c.a }, content: after.content }, hit.match);
}
