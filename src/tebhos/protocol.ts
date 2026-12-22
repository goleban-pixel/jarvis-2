/**
 * ⚠️ TEBHOS'A ÖZGÜ TEK DOSYA ⚠️
 * TEBHOS'un herkese açık bir protokol belgesi bulunamadığı için gateway, yaygın
 * "op-kodlu WebSocket" düzeninde (HELLO → IDENTIFY → HEARTBEAT → DISPATCH) yazıldı.
 * TEBHOS belgesindeki op kodları / olay adları / alan adları farklıysa SADECE bu dosyayı düzenleyin.
 */
import type {
  Attachment, Channel, GatewayEvents, Interaction, Member, Message, User, VoiceState,
} from './types.js';

export const OP = {
  DISPATCH: 0,
  HEARTBEAT: 1,
  IDENTIFY: 2,
  PRESENCE: 3,
  VOICE_STATE: 4,
  RESUME: 6,
  RECONNECT: 7,
  INVALID_SESSION: 9,
  HELLO: 10,
  HEARTBEAT_ACK: 11,
  VOICE_REJECT: 12, // TEBHOS: ses odasına giriş reddedildi { code, message }
} as const;

/** Kalıcı kapanma kodları: tekrar bağlanmanın anlamı yok (token hatalı vb.) */
export const FATAL_CLOSE_CODES = new Set([4004, 4010, 4011, 4012, 4013, 4014]);

// Gerçek TEBHOS rotaları (docs.tebhos.com; eski Jarvis ve Multiverse Jukebox botlarında doğrulandı)
export const REST_ROUTES = {
  me: () => `/users/@me`,
  user: (u: string) => `/users/${u}`,
  dm: () => `/users/@me/channels`,
  messages: (ch: string) => `/channels/${ch}/messages`,
  message: (ch: string, m: string) => `/channels/${ch}/messages/${m}`,
  bulkDelete: (ch: string) => `/channels/${ch}/messages/bulk-delete`,
  channel: (ch: string) => `/channels/${ch}`,
  channelPerm: (ch: string, target: string) => `/channels/${ch}/permissions/${target}`,
  serverChannels: (s: string) => `/guilds/${s}/channels`,
  server: (s: string) => `/guilds/${s}`,
  roles: (s: string) => `/guilds/${s}/roles`,
  member: (s: string, u: string) => `/guilds/${s}/members/${u}`,
  memberRole: (s: string, u: string, r: string) => `/guilds/${s}/members/${u}/roles/${r}`,
  ban: (s: string, u: string) => `/guilds/${s}/bans/${u}`,
  interactionReply: (id: string, token: string) => `/interactions/${id}/${token}/callback`,
};

// ---------- Ham → normalleştirilmiş dönüştürücüler ----------
const ts = (v: unknown) => (v ? new Date(v as string).getTime() : undefined);

export function normUser(u: any): User {
  return {
    id: String(u?.id),
    username: u?.username ?? u?.name ?? 'bilinmeyen',
    displayName: u?.display_name ?? u?.global_name ?? u?.username,
    bot: !!u?.bot,
    createdAt: ts(u?.created_at),
    avatarUrl: u?.avatar_url ?? undefined,
  };
}

export function normMember(m: any, serverId?: string): Member {
  return {
    serverId: String(serverId ?? m?.server_id ?? m?.guild_id),
    user: normUser(m?.user ?? m),
    nickname: m?.nick ?? m?.nickname ?? undefined,
    roles: (m?.roles ?? []).map(String),
    joinedAt: ts(m?.joined_at),
    permissions: m?.permissions_list ?? m?.permissions ?? undefined,
  };
}

export function normAttachment(a: any): Attachment {
  return { id: String(a.id), url: a.url, filename: a.filename ?? 'dosya', contentType: a.content_type, size: a.size };
}

export function normMessage(d: any): Message {
  const serverId = d.server_id ?? d.guild_id;
  return {
    id: String(d.id),
    channelId: String(d.channel_id),
    serverId: serverId ? String(serverId) : undefined,
    author: normUser(d.author),
    member: d.member ? normMember({ ...d.member, user: d.author }, serverId) : undefined,
    content: d.content ?? '',
    attachments: (d.attachments ?? []).map(normAttachment),
    mentions: (d.mentions ?? []).map((m: any) => String(m.id ?? m)),
    createdAt: ts(d.timestamp ?? d.created_at) ?? Date.now(),
    editedAt: ts(d.edited_timestamp ?? d.edited_at),
    replyToId: d.referenced_message?.id ?? d.reply_to ?? undefined,
  };
}

export function normChannel(c: any): Channel {
  const t = c.type;
  const type: Channel['type'] =
    t === 0 || t === 'text' ? 'text' : t === 2 || t === 'voice' ? 'voice' : t === 4 || t === 'category' ? 'category' : 'other';
  return {
    id: String(c.id),
    serverId: c.server_id ?? c.guild_id,
    name: c.name ?? '',
    type,
    parentId: c.parent_id ?? undefined,
    overwrites: (c.permission_overwrites ?? c.overwrites ?? []).map((o: any) => ({
      id: String(o.id), type: o.type === 1 || o.type === 'member' ? 'member' : 'role',
      allow: String(o.allow ?? '0'), deny: String(o.deny ?? '0'),
    })),
  };
}

export function normInteraction(d: any): Interaction {
  return {
    id: String(d.id),
    token: d.token,
    kind: d.type === 2 || d.type === 'command' ? 'command' : 'component',
    customId: d.data?.custom_id ?? d.custom_id ?? d.data?.name ?? '',
    values: d.data?.values,
    channelId: String(d.channel_id),
    serverId: d.server_id ?? d.guild_id,
    messageId: d.message?.id,
    user: normUser(d.member?.user ?? d.user),
    member: d.member ? normMember(d.member, d.server_id ?? d.guild_id) : undefined,
  };
}

export function normVoiceState(d: any): VoiceState {
  return {
    serverId: String(d.server_id ?? d.guild_id),
    userId: String(d.user_id),
    connectionId: d.connection_id ? String(d.connection_id) : undefined,
    channelId: d.channel_id ? String(d.channel_id) : null,
    selfMute: d.self_mute,
    selfDeaf: d.self_deaf,
  };
}

/**
 * Ham olay adı → [normalleştirilmiş ad, dönüştürücü]
 * Yeni bir TEBHOS olayı eklemek = buraya bir satır eklemek.
 */
type Mapper = { [K in keyof GatewayEvents]?: (d: any) => GatewayEvents[K] };
export const EVENT_MAP: Record<string, [keyof GatewayEvents, (d: any) => any]> = {
  MESSAGE_CREATE: ['messageCreate', normMessage],
  MESSAGE_UPDATE: ['messageUpdate', (d) => ({ after: { ...normMessage({ author: {}, ...d }), id: String(d.id) } })],
  MESSAGE_DELETE: ['messageDelete', (d) => ({ id: String(d.id), channelId: String(d.channel_id), serverId: d.server_id ?? d.guild_id })],
  MESSAGE_DELETE_BULK: ['messageBulkDelete', (d) => ({ ids: d.ids.map(String), channelId: String(d.channel_id), serverId: d.server_id ?? d.guild_id })],
  MEMBER_JOIN: ['memberJoin', (d) => normMember(d)],
  GUILD_MEMBER_ADD: ['memberJoin', (d) => normMember(d)],
  MEMBER_LEAVE: ['memberLeave', (d) => ({ serverId: String(d.server_id ?? d.guild_id), user: normUser(d.user) })],
  GUILD_MEMBER_REMOVE: ['memberLeave', (d) => ({ serverId: String(d.server_id ?? d.guild_id), user: normUser(d.user) })],
  MEMBER_UPDATE: ['memberUpdate', (d) => ({ serverId: String(d.server_id ?? d.guild_id), after: normMember(d) })],
  GUILD_MEMBER_UPDATE: ['memberUpdate', (d) => ({ serverId: String(d.server_id ?? d.guild_id), after: normMember(d) })],
  ROLE_CREATE: ['roleCreate', (d) => ({ serverId: String(d.server_id ?? d.guild_id), role: { id: String(d.role.id), name: d.role.name } })],
  ROLE_UPDATE: ['roleUpdate', (d) => ({ serverId: String(d.server_id ?? d.guild_id), role: { id: String(d.role.id), name: d.role.name, permissions: d.role.permissions } })],
  ROLE_DELETE: ['roleDelete', (d) => ({ serverId: String(d.server_id ?? d.guild_id), roleId: String(d.role_id) })],
  CHANNEL_CREATE: ['channelCreate', normChannel],
  CHANNEL_UPDATE: ['channelUpdate', normChannel],
  CHANNEL_DELETE: ['channelDelete', normChannel],
  BAN_ADD: ['banAdd', (d) => ({ serverId: String(d.server_id ?? d.guild_id), user: normUser(d.user), reason: d.reason })],
  GUILD_BAN_ADD: ['banAdd', (d) => ({ serverId: String(d.server_id ?? d.guild_id), user: normUser(d.user), reason: d.reason })],
  BAN_REMOVE: ['banRemove', (d) => ({ serverId: String(d.server_id ?? d.guild_id), user: normUser(d.user) })],
  VOICE_STATE_UPDATE: ['voiceStateUpdate', normVoiceState],
  VOICE_SERVER_UPDATE: ['voiceServerUpdate', (d) => ({
    serverId: String(d.guild_id ?? d.server_id), channelId: String(d.channel_id), connectionId: String(d.connection_id),
    endpoint: d.endpoint, token: d.token, e2eeKey: d.e2ee_key ?? undefined,
  })],
  INTERACTION_CREATE: ['interactionCreate', normInteraction],
  SERVER_CREATE: ['serverCreate', (d) => ({ id: String(d.id), name: d.name, ownerId: d.owner_id })],
  GUILD_CREATE: ['serverCreate', (d) => ({ id: String(d.id), name: d.name, ownerId: d.owner_id })],
};
export type { Mapper };

/** Bileşenleri (buton/menü) TEBHOS JSON biçimine çevirir */
export function serializeComponents(rows: import('./types.js').ActionRow[] | undefined) {
  if (!rows) return undefined;
  const style = { primary: 1, secondary: 2, success: 3, danger: 4 } as const;
  return rows.map((row) => ({
    type: 1,
    components: row.map((c) =>
      c.type === 'button'
        ? { type: 2, custom_id: c.id, label: c.label, style: style[c.style ?? 'secondary'], disabled: c.disabled, emoji: c.emoji ? { name: c.emoji } : undefined }
        : { type: 3, custom_id: c.id, placeholder: c.placeholder, options: c.options },
    ),
  }));
}
