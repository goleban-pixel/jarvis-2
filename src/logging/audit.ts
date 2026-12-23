/**
 * GELİŞMİŞ KAYIT DEFTERİ (Audit & Event Logger)
 * - Her olay PostgreSQL'e (aylık bölümlenmiş, tam metin aranabilir) TOPLU yazılır (1 sn / 200 satır tampon).
 * - Silinen/düzenlenen mesajın eski içeriği için mesajlar Redis'te 7 gün önbelleklenir.
 * - Sunucunun log kanalına renkli embed gönderilir; olay türleri sunucu bazında kapatılabilir.
 * - Log kanalına giden embed'ler kanal başına birleştirilir → TEBHOS hız sınırına takılmaz.
 */
import { q } from '../core/db.js';
import { child } from '../core/logger.js';
import { K, redis } from '../core/redis.js';
import { getServer } from '../core/settings.js';
import { fmtDuration, truncate } from '../core/util.js';
import { COLORS, embed } from '../tebhos/embed.js';
import type { Gateway } from '../tebhos/gateway.js';
import { rest } from '../tebhos/rest.js';
import type { Embed, Message } from '../tebhos/types.js';

const log = child('audit');

export type AuditType =
  | 'message_delete' | 'message_bulk_delete' | 'message_edit' | 'member_join' | 'member_leave' | 'member_update'
  | 'role_create' | 'role_update' | 'role_delete' | 'channel_create' | 'channel_update' | 'channel_delete'
  | 'ban_add' | 'ban_remove' | 'timeout' | 'voice_join' | 'voice_leave' | 'voice_move' | 'command_use' | 'message_blocked';

const STYLE: Record<AuditType, { color: number; icon: string; title: string }> = {
  message_delete: { color: COLORS.danger, icon: '🗑️', title: 'Mesaj silindi' },
  message_bulk_delete: { color: COLORS.danger, icon: '🧹', title: 'Toplu mesaj silme' },
  message_edit: { color: COLORS.warn, icon: '✏️', title: 'Mesaj düzenlendi' },
  member_join: { color: COLORS.success, icon: '📥', title: 'Üye katıldı' },
  member_leave: { color: COLORS.muted, icon: '📤', title: 'Üye ayrıldı' },
  member_update: { color: COLORS.info, icon: '👤', title: 'Üye güncellendi' },
  role_create: { color: COLORS.success, icon: '🏷️', title: 'Rol oluşturuldu' },
  role_update: { color: COLORS.info, icon: '🏷️', title: 'Rol güncellendi' },
  role_delete: { color: COLORS.danger, icon: '🏷️', title: 'Rol silindi' },
  channel_create: { color: COLORS.success, icon: '📁', title: 'Kanal oluşturuldu' },
  channel_update: { color: COLORS.info, icon: '📁', title: 'Kanal güncellendi' },
  channel_delete: { color: COLORS.danger, icon: '📁', title: 'Kanal silindi' },
  ban_add: { color: COLORS.danger, icon: '⛔', title: 'Yasaklama' },
  ban_remove: { color: COLORS.success, icon: '✅', title: 'Yasak kaldırıldı' },
  timeout: { color: COLORS.orange, icon: '🔇', title: 'Susturma' },
  voice_join: { color: COLORS.success, icon: '🎙️', title: 'Sese katıldı' },
  voice_leave: { color: COLORS.muted, icon: '🎙️', title: 'Sesten ayrıldı' },
  voice_move: { color: COLORS.info, icon: '🔀', title: 'Ses kanalı değiştirdi' },
  command_use: { color: COLORS.purple, icon: '⌨️', title: 'Komut kullanıldı' },
  message_blocked: { color: COLORS.danger, icon: '🛡️', title: 'Mesaj engellendi' },
};

interface Row { server_id: string; event_type: AuditType; actor_id?: string; target_id?: string; channel_id?: string; data: Record<string, unknown> }

class AuditLogger {
  private buf: Row[] = [];
  private outbox = new Map<string, Embed[]>(); // log kanalı → bekleyen embed'ler
  private voice = new Map<string, string>(); // server:user → channel

  constructor() {
    setInterval(() => this.flush().catch((e) => log.error({ err: e }, 'flush hatası')), 1000).unref();
    setInterval(() => this.flushOutbox().catch(() => {}), 2000).unref();
    // bölümleri hazır tut
    const part = () => q(`SELECT ensure_audit_partition(now()::date); SELECT ensure_audit_partition((now() + interval '1 month')::date);`).catch(() => {});
    part(); setInterval(part, 864e5).unref();
  }

  async record(r: Row, e?: Embed) {
    this.buf.push(r);
    if (this.buf.length >= 200) await this.flush();
    if (!e) return;
    const s = await getServer(r.server_id);
    if (!s.logChannelId || s.settings.log?.disabled?.includes(r.event_type)) return;
    const arr = this.outbox.get(s.logChannelId) ?? [];
    arr.push(e);
    this.outbox.set(s.logChannelId, arr);
  }

  private async flush() {
    if (!this.buf.length) return;
    const rows = this.buf.splice(0, this.buf.length);
    const vals: unknown[] = [];
    const ph = rows.map((r, i) => {
      vals.push(r.server_id, r.event_type, r.actor_id ?? null, r.target_id ?? null, r.channel_id ?? null, JSON.stringify(r.data));
      const b = i * 6;
      return `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6})`;
    });
    await q(`INSERT INTO audit_logs (server_id, event_type, actor_id, target_id, channel_id, data) VALUES ${ph.join(',')}`, vals);
  }

  private async flushOutbox() {
    for (const [ch, embeds] of this.outbox) {
      this.outbox.delete(ch);
      for (let i = 0; i < embeds.length; i += 10) { // mesaj başına en fazla 10 embed
        await rest.send(ch, { embeds: embeds.slice(i, i + 10) }).catch((e) => log.warn({ ch, err: e.message }, 'log kanalına yazılamadı'));
      }
    }
  }

  private card(t: AuditType, lines: [string, string, boolean?][], footer?: string) {
    const s = STYLE[t];
    const b = embed().color(s.color).title(`${s.icon} ${s.title}`).now();
    for (const [n, v, inline] of lines) b.field(n, v, inline ?? true);
    if (footer) b.footer(footer);
    return b.build();
  }

  /** Jarvis bir mesajı silmeden HEMEN ÖNCE çağırır → silme logunda "Silen" doğru yazılır */
  async markDeletion(ids: string[], by: string, reason: string) {
    if (!ids.length) return;
    const m = redis.multi();
    for (const id of ids) m.set(`jv:delby:${id}`, JSON.stringify({ by, reason }), 'EX', 300);
    await m.exec().catch(() => {});
  }

  /** Güvenlik sisteminin engellediği mesaj: kim, ne yazdı, neden */
  async blocked(msg: { id: string; channelId: string; serverId?: string; author: { id: string; username: string }; content: string }, by: string, reason: string) {
    if (!msg.serverId) return;
    await this.markDeletion([msg.id], 'J.A.R.V.I.S.', `${by}: ${reason}`);
    await this.record(
      { server_id: msg.serverId, event_type: 'message_blocked', target_id: msg.author.id, channel_id: msg.channelId, data: { content: msg.content, by, reason } },
      this.card('message_blocked', [['Yazan', `<@${msg.author.id}> (${msg.author.username})`], ['Kanal', `<#${msg.channelId}>`], ['Engelleyen', by], ['Sebep', truncate(reason, 300), false], ['İçerik', truncate(msg.content || '*(boş)*', 1000), false]]),
    );
  }

  /** Gateway olaylarına abone olur */
  attach(gw: Gateway) {
    gw.on('messageCreate', async (m) => {
      if (!m.serverId || m.author.bot) return;
      await redis.set(K.msgCache(m.channelId, m.id), JSON.stringify({ a: m.author.id, n: m.author.username, c: m.content, f: m.attachments.map((x) => x.url), t: m.createdAt }), 'EX', 7 * 86400);
    });
    gw.on('messageDelete', async (d) => {
      if (!d.serverId) return;
      const raw = await redis.getdel(K.msgCache(d.channelId, d.id));
      const old = raw ? JSON.parse(raw) : null;
      const delRaw = await redis.getdel(`jv:delby:${d.id}`).catch(() => null);
      const del = delRaw ? JSON.parse(delRaw) as { by: string; reason: string } : null;
      if (del?.by === 'J.A.R.V.I.S.' && del.reason && /link engeli|spam/i.test(del.reason)) return; // zaten "Mesaj engellendi" kartıyla kaydedildi
      const silen = del ? `${del.by}${del.reason ? ` — ${del.reason}` : ''}` : 'Yazan kendisi ya da bir yetkili (TEBHOS silen kişiyi bildirmiyor)';
      await this.record(
        { server_id: d.serverId, event_type: 'message_delete', target_id: old?.a, channel_id: d.channelId, data: { id: d.id, content: old?.c, files: old?.f, deletedBy: del?.by, reason: del?.reason } },
        this.card('message_delete', [['Yazar', old ? `<@${old.a}>` : 'bilinmiyor'], ['Kanal', `<#${d.channelId}>`], ['Silen', truncate(silen, 300)], ['İçerik', old?.c ? truncate(old.c, 1000) : '*(önbellekte yok)*', false], ...(old?.f?.length ? [['Ekler', old.f.join('\n'), false] as [string, string, boolean]] : [])], `Mesaj ID: ${d.id}`),
      );
    });
    gw.on('messageBulkDelete', async (d) => {
      if (!d.serverId) return;
      const delRaw = d.ids[0] ? await redis.get(`jv:delby:${d.ids[0]}`).catch(() => null) : null;
      const del = delRaw ? JSON.parse(delRaw) as { by: string; reason: string } : null;
      const msgs = (await Promise.all(d.ids.slice(0, 15).map((id) => redis.getdel(K.msgCache(d.channelId, id)).catch(() => null)))).filter(Boolean).map((r) => JSON.parse(r!));
      const preview = msgs.map((x) => `<@${x.a}>: ${truncate(x.c || '(ek)', 80)}`).join('\n');
      await this.record({ server_id: d.serverId, event_type: 'message_bulk_delete', channel_id: d.channelId, data: { count: d.ids.length, ids: d.ids, deletedBy: del?.by } },
        this.card('message_bulk_delete', [['Kanal', `<#${d.channelId}>`], ['Adet', String(d.ids.length)], ['Silen', del ? `${del.by}${del.reason ? ` — ${del.reason}` : ''}` : 'bilinmiyor'], ...(preview ? [['Silinenlerden', truncate(preview, 1000), false] as [string, string, boolean]] : [])]));
    });
    gw.on('messageUpdate', async ({ after }) => {
      if (!after.serverId || after.content === undefined) return;
      const key = K.msgCache(after.channelId, after.id);
      const raw = await redis.get(key);
      const old = raw ? JSON.parse(raw) : null;
      if (old?.c === after.content) return; // yalnızca gömme önizlemesi değişmiş
      if (old) await redis.set(key, JSON.stringify({ ...old, c: after.content }), 'KEEPTTL');
      await this.record(
        { server_id: after.serverId, event_type: 'message_edit', actor_id: old?.a, channel_id: after.channelId, data: { id: after.id, before: old?.c, after: after.content } },
        this.card('message_edit', [['Yazar', old ? `<@${old.a}>` : '?'], ['Kanal', `<#${after.channelId}>`], ['Önce', truncate(old?.c ?? '*(bilinmiyor)*', 1000), false], ['Sonra', truncate(after.content ?? '', 1000), false]]),
      );
    });
    gw.on('memberJoin', async (m) => {
      const age = m.user.createdAt ? fmtDuration(Date.now() - m.user.createdAt) : '?';
      const fresh = m.user.createdAt && Date.now() - m.user.createdAt < 7 * 864e5;
      await this.record({ server_id: m.serverId, event_type: 'member_join', target_id: m.user.id, data: { username: m.user.username, accountAgeMs: m.user.createdAt ? Date.now() - m.user.createdAt : null } },
        this.card('member_join', [['Üye', `<@${m.user.id}> (${m.user.username})`], ['Hesap yaşı', `${age}${fresh ? ' ⚠️ yeni hesap' : ''}`]]));
      await q(`INSERT INTO member_profiles (server_id, user_id, roles, joined_at) VALUES ($1,$2,$3, now())
               ON CONFLICT (server_id, user_id) DO UPDATE SET joined_at = now()`, [m.serverId, m.user.id, m.roles]).catch(() => {});
    });
    gw.on('memberLeave', async (d) => {
      await this.record({ server_id: d.serverId, event_type: 'member_leave', target_id: d.user.id, data: { username: d.user.username } },
        this.card('member_leave', [['Üye', `<@${d.user.id}> (${d.user.username})`]]));
    });
    gw.on('memberUpdate', async ({ serverId, after }) => {
      const { rows } = await q(`SELECT roles, nickname FROM member_profiles WHERE server_id=$1 AND user_id=$2`, [serverId, after.user.id]);
      const prev: string[] = rows[0]?.roles ?? [];
      const added = after.roles.filter((r) => !prev.includes(r));
      const removed = prev.filter((r) => !after.roles.includes(r));
      const nickChanged = rows[0] && rows[0].nickname !== (after.nickname ?? null);
      await q(`INSERT INTO member_profiles (server_id, user_id, roles, nickname) VALUES ($1,$2,$3,$4)
               ON CONFLICT (server_id, user_id) DO UPDATE SET roles = EXCLUDED.roles, nickname = EXCLUDED.nickname, updated_at = now()`,
        [serverId, after.user.id, after.roles, after.nickname ?? null]);
      if (!rows[0] || (!added.length && !removed.length && !nickChanged)) return;
      const lines: [string, string, boolean?][] = [['Üye', `<@${after.user.id}>`]];
      if (added.length) lines.push(['➕ Roller', added.map((r) => `<@&${r}>`).join(' ')]);
      if (removed.length) lines.push(['➖ Roller', removed.map((r) => `<@&${r}>`).join(' ')]);
      if (nickChanged) lines.push(['Takma ad', `${rows[0].nickname ?? '—'} → ${after.nickname ?? '—'}`]);
      await this.record({ server_id: serverId, event_type: 'member_update', target_id: after.user.id, data: { added, removed, nick: after.nickname } }, this.card('member_update', lines));
    });
    gw.on('roleCreate', (d) => this.record({ server_id: d.serverId, event_type: 'role_create', target_id: d.role.id, data: d.role }, this.card('role_create', [['Rol', `${d.role.name} (<@&${d.role.id}>)`]])));
    gw.on('roleUpdate', (d) => this.record({ server_id: d.serverId, event_type: 'role_update', target_id: d.role.id, data: d.role }, this.card('role_update', [['Rol', `<@&${d.role.id}>`], ['Ad', d.role.name]])));
    gw.on('roleDelete', (d) => this.record({ server_id: d.serverId, event_type: 'role_delete', target_id: d.roleId, data: {} }, this.card('role_delete', [['Rol ID', d.roleId]])));
    for (const [ev, type] of [['channelCreate', 'channel_create'], ['channelUpdate', 'channel_update'], ['channelDelete', 'channel_delete']] as const) {
      gw.on(ev, (c) => c.serverId ? this.record({ server_id: c.serverId, event_type: type, target_id: c.id, data: { name: c.name, type: c.type } }, this.card(type, [['Kanal', `#${c.name}`], ['Tür', c.type]])) : undefined);
    }
    gw.on('banAdd', (d) => this.record({ server_id: d.serverId, event_type: 'ban_add', target_id: d.user.id, data: { reason: d.reason } }, this.card('ban_add', [['Kullanıcı', `<@${d.user.id}> (${d.user.username})`], ['Sebep', d.reason ?? '—']])));
    gw.on('banRemove', (d) => this.record({ server_id: d.serverId, event_type: 'ban_remove', target_id: d.user.id, data: {} }, this.card('ban_remove', [['Kullanıcı', `<@${d.user.id}>`]])));
    gw.on('voiceStateUpdate', async (v) => {
      const key = `${v.serverId}:${v.userId}`;
      const prev = this.voice.get(key) ?? null;
      if (prev === v.channelId) return; // sadece mute/deaf değişimi
      v.channelId ? this.voice.set(key, v.channelId) : this.voice.delete(key);
      const type: AuditType = !prev ? 'voice_join' : !v.channelId ? 'voice_leave' : 'voice_move';
      const lines: [string, string, boolean?][] = [['Üye', `<@${v.userId}>`]];
      if (prev) lines.push(['Önceki', `<#${prev}>`]);
      if (v.channelId) lines.push(['Yeni', `<#${v.channelId}>`]);
      await this.record({ server_id: v.serverId, event_type: type, actor_id: v.userId, channel_id: v.channelId ?? prev ?? undefined, data: { from: prev, to: v.channelId } }, this.card(type, lines));
    });
  }

  /** Komut kullanımları (dispatcher kancasından) — log kanalına sadece başarısız/yetkili komutları gönderir */
  commandUsed(u: { serverId?: string; channelId: string; userId: string; command: string; args: unknown; ok: boolean; ms: number; via: string; error?: string }) {
    if (!u.serverId) return;
    void this.record({ server_id: u.serverId, event_type: 'command_use', actor_id: u.userId, channel_id: u.channelId, data: { command: u.command, args: u.args, ok: u.ok, ms: u.ms, via: u.via, error: u.error } },
      u.via === 'nl' || !u.ok ? this.card('command_use', [['Kullanıcı', `<@${u.userId}>`], ['Komut', `\`${u.command}\` (${u.via})`], ['Durum', u.ok ? `✅ ${u.ms} ms` : `❌ ${u.error ?? ''}`]]) : undefined);
  }

  /** Moderasyon olaylarını (susturma vb.) da kaydeder */
  moderation(serverId: string, type: AuditType, actor: string, target: string, data: Record<string, unknown>) {
    return this.record({ server_id: serverId, event_type: type, actor_id: actor, target_id: target, data },
      this.card(type, [['Hedef', `<@${target}>`], ['Yetkili', actor === 'jarvis' ? 'J.A.R.V.I.S.' : `<@${actor}>`], ...Object.entries(data).map(([k, v]) => [k, String(v)] as [string, string])]));
  }

  async search(serverId: string, opts: { text?: string; type?: string; userId?: string; limit?: number }) {
    const where = ['server_id = $1'];
    const p: unknown[] = [serverId];
    if (opts.type) { p.push(opts.type); where.push(`event_type = $${p.length}`); }
    if (opts.userId) { p.push(opts.userId); where.push(`(actor_id = $${p.length} OR target_id = $${p.length})`); }
    if (opts.text) { p.push(opts.text); where.push(`search @@ plainto_tsquery('simple', $${p.length})`); }
    p.push(Math.min(opts.limit ?? 10, 50));
    const { rows } = await q(`SELECT event_type, actor_id, target_id, channel_id, data, created_at FROM audit_logs WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT $${p.length}`, p);
    return rows;
  }
}

export const audit = new AuditLogger();
export type { Message };
