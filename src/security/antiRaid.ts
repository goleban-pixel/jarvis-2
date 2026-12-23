/**
 * BASKIN KORUMA (ANTI-RAID)
 *
 * Sinyaller (hepsi Redis ZSET sliding-window, atomik Lua):
 *  1) Katılım hızı: son N sn'de katılan üye sayısı. Yeni hesaplar "ağırlıklı" sayılır
 *     (3 günlük hesap = 2 katılım gibi) → bot ordularını daha erken yakalar.
 *  2) Kişi başı mesaj hızı: kullanıcı N sn'de M'den fazla mesaj.
 *  3) Toplu yinelenen içerik: aynı mesaj özeti N sn'de K farklı kullanıcıdan geldiyse (koordineli spam).
 *
 * Tetiklenince: Kilit Modu → tüm metin kanallarında @everyone için SEND_MESSAGES reddi,
 * önceki izinler Redis'e yedeklenir, süre sonunda otomatik geri yüklenir; yöneticilere acil bildirim.
 */
import { createCase } from '../core/cases.js';
import { hasPerms } from '../core/permissions.js';
import { audit } from '../logging/audit.js';
import { BIT, mergeOverwrite } from '../tebhos/perms.js';
import { q } from '../core/db.js';
import { child } from '../core/logger.js';
import { K, redis } from '../core/redis.js';
import { getServer } from '../core/settings.js';
import { hit, members } from '../core/slidingWindow.js';
import { sha1, fmtDuration } from '../core/util.js';
import { COLORS, embed } from '../tebhos/embed.js';
import { rest } from '../tebhos/rest.js';
import type { Member, Message } from '../tebhos/types.js';
import { getGuard, isExempt } from './guardConfig.js';

const log = child('antiraid');
const unlockTimers = new Map<string, NodeJS.Timeout>();

export async function onMemberJoin(m: Member) {
  const g = (await getGuard(m.serverId)).antiraid;
  if (!g.enabled || m.user.bot) return;
  const windowMs = g.joinWindowSec * 1000;
  const ageDays = m.user.createdAt ? (Date.now() - m.user.createdAt) / 864e5 : Infinity;
  const isNew = ageDays < g.minAccountAgeDays;
  const weight = isNew ? g.newAccountWeight : 1;
  const key = K.joins(m.serverId);
  let count = 0;
  for (let i = 0; i < weight; i++) count = await hit(redis, key, windowMs, `${m.user.id}:${i}`);

  if (count >= g.joinLimit && !(await redis.exists(K.lockdown(m.serverId)))) {
    const recent = [...new Set((await members(redis, key, windowMs)).map((x) => x.split(':')[0]))];
    await lockdown(m.serverId, 'join_rate', 'antiraid', { joins: count, windowSec: g.joinWindowSec, users: recent.slice(0, 50) }, g.lockdownMinutes);
    // baskın sırasında katılanlara işlem uygula
    if (g.action !== 'none') for (const u of recent) await punish(m.serverId, u, g.action, 'Anti-raid: toplu katılım').catch(() => {});
  } else if (isNew && (await redis.exists(K.lockdown(m.serverId))) && g.action !== 'none') {
    // kilit modundayken gelen yeni hesaplar doğrudan işlem görür
    await punish(m.serverId, m.user.id, g.action, 'Anti-raid: kilit modunda yeni hesap').catch(() => {});
  }
}

/** true dönerse mesaj spam olarak işlendi (diğer işleyiciler durmalı) */
export async function onMessage(msg: Message, opts: { toBot?: boolean } = {}): Promise<boolean> {
  if (!msg.serverId || msg.author.bot) return false;
  const g = (await getGuard(msg.serverId)).antiraid;
  if (!g.enabled) return false;
  if (await isExempt(msg.serverId, msg.member?.roles ?? [], 'spam')) return false;
  // moderatörler spam filtresine takılmaz (izinler 60 sn önbellekli)
  if (await hasPerms(msg.serverId, msg.author.id, ['MANAGE_MESSAGES'], msg.member)) return false;

  // Bota yazılan komutlar susturma sayacına girmez (dispatcher kendi hız sınırını uygular)
  const rate = opts.toBot ? 0 : await hit(redis, K.msgRate(msg.serverId, msg.author.id), g.msgWindowSec * 1000, msg.id);
  if (rate > g.msgLimit) {
    if (rate === g.msgLimit + 1) await audit.blocked(msg, 'Spam koruması', `${g.msgWindowSec} sn'de ${rate} mesaj`).catch(() => {});
    else await audit.markDeletion([msg.id], 'J.A.R.V.I.S.', 'Spam koruması');
    await rest.deleteMessage(msg.channelId, msg.id, 'spam').catch(() => {});
    if (rate === g.msgLimit + 1) { // aynı kişiye tekrar tekrar ceza yağdırma
      await punish(msg.serverId, msg.author.id, 'timeout', `Spam: ${rate} mesaj / ${g.msgWindowSec} sn`, 10 * 6e4);
      await alert(msg.serverId, embed().color(COLORS.warn).title('🚨 Spam tespit edildi').desc(`<@${msg.author.id}> ${g.msgWindowSec} sn'de ${rate} mesaj gönderdi → 10 dk susturuldu.`).now().build());
    }
    return true;
  }

  const normalized = msg.content.toLowerCase().replace(/\s+/g, ' ').trim();
  // Bota yazılan mesajlar toplu kopya sayılmaz: 80 kişi "jarvis nerde" yazınca spam sanılıp silinmesin
  if (!opts.toBot && normalized.length >= 8) {
    const h = sha1(normalized).slice(0, 16);
    const dup = await hit(redis, K.dupContent(msg.serverId, h), g.dupWindowSec * 1000, msg.author.id);
    if (dup >= g.dupLimit) {
      await audit.blocked(msg, 'Spam koruması', `aynı mesaj ${dup} farklı kişiden (koordineli spam)`).catch(() => {});
      await rest.deleteMessage(msg.channelId, msg.id, 'toplu spam').catch(() => {});
      if (!(await redis.exists(K.lockdown(msg.serverId)))) {
        const users = await members(redis, K.dupContent(msg.serverId, h), g.dupWindowSec * 1000);
        await lockdown(msg.serverId, 'dup_spam', 'antiraid', { users, sample: normalized.slice(0, 200) }, g.lockdownMinutes);
        for (const u of users) await punish(msg.serverId, u, 'timeout', 'Koordineli spam', 30 * 6e4).catch(() => {});
      }
      return true;
    }
  }
  return false;
}

async function punish(serverId: string, userId: string, action: string, reason: string, ms = 60 * 6e4) {
  if (action === 'timeout') await rest.timeout(serverId, userId, ms, reason);
  else if (action === 'kick') await rest.kick(serverId, userId, reason);
  else if (action === 'ban') await rest.ban(serverId, userId, reason, 3600);
  else return;
  await createCase({ serverId, action, userId, moderatorId: 'jarvis', reason, durationMs: action === 'timeout' ? ms : undefined, via: 'antiraid' });
}

export async function lockdown(serverId: string, trigger: string, by: string, stats: object, minutes: number) {
  // NX: aynı anda iki süreç kilitlemesin
  const ok = await redis.set(K.lockdown(serverId), '{}', 'EX', minutes * 60 + 300, 'NX');
  if (!ok) return false;
  log.warn({ serverId, trigger, stats }, '🔒 KİLİT MODU');
  const channels = (await rest.channels(serverId)).filter((c) => c.type === 'text');
  const backup: Record<string, { allow: string; deny: string } | null> = {};
  await Promise.all(channels.map(async (c) => {
    const prev = c.overwrites?.find((o) => o.id === serverId && o.type === 'role');
    backup[c.id] = prev ? { allow: prev.allow, deny: prev.deny } : null;
    const next = mergeOverwrite(prev, { deny: BIT.SEND_MESSAGES | BIT.ADD_REACTIONS | BIT.CREATE_INVITE });
    await rest.setOverwrite(c.id, { id: serverId, type: 'role', ...next }, `Kilit modu: ${trigger}`).catch((e) => log.warn({ ch: c.id, err: e.message }, 'izin değiştirilemedi'));
  }));
  await redis.set(K.lockdown(serverId), JSON.stringify(backup), 'EX', minutes * 60 + 300);
  const { rows } = await q(`INSERT INTO raid_incidents (server_id, trigger, stats) VALUES ($1,$2,$3) RETURNING id`, [serverId, trigger, JSON.stringify(stats)]);
  await alert(serverId, embed().color(COLORS.danger).title('🛑 BASKIN ALGILANDI — KİLİT MODU AKTİF')
    .desc(`Efendim, sunucuya koordineli bir saldırı tespit ettim ve **${channels.length} kanalı** yazışmaya kapattım.`)
    .field('Tetikleyici', trigger, true).field('Süre', fmtDuration(minutes * 6e4), true).field('Olay #', String(rows[0].id), true)
    .field('Ayrıntı', '```json\n' + JSON.stringify(stats).slice(0, 900) + '\n```')
    .footer(`Erken açmak için: !jarvis kilit-modu kapat · Başlatan: ${by}`).now().build(), true);
  if (minutes > 0) {
    clearTimeout(unlockTimers.get(serverId));
    unlockTimers.set(serverId, setTimeout(() => unlock(serverId, 'otomatik').catch(() => {}), minutes * 6e4));
  }
  return true;
}

export async function unlock(serverId: string, by: string) {
  const raw = await redis.get(K.lockdown(serverId));
  if (!raw) return false;
  const backup = JSON.parse(raw) as Record<string, { allow: string; deny: string } | null>;
  await Promise.all(Object.entries(backup).map(([ch, prev]) =>
    (prev ? rest.setOverwrite(ch, { id: serverId, type: 'role', ...prev }, 'Kilit modu bitti') : rest.deleteOverwrite(ch, serverId)).catch(() => {})));
  await redis.del(K.lockdown(serverId));
  clearTimeout(unlockTimers.get(serverId));
  await q(`UPDATE raid_incidents SET ended_at = now() WHERE server_id = $1 AND ended_at IS NULL`, [serverId]);
  await alert(serverId, embed().color(COLORS.success).title('🔓 Kilit modu kaldırıldı').desc(`Kanallar önceki izinlerine geri döndü. (${by})`).now().build());
  return true;
}

async function alert(serverId: string, e: ReturnType<ReturnType<typeof embed>['build']>, ping = false) {
  const s = await getServer(serverId);
  const ch = s.alertChannelId ?? s.logChannelId;
  if (ch) await rest.send(ch, { content: ping ? '@here' : undefined, embeds: [e], allowedMentions: { everyone: ping } }).catch(() => {});
  if (ping && s.ownerId) await rest.dm(s.ownerId, { embeds: [e] }).catch(() => {});
}
