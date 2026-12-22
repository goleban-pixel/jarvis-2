/**
 * TEBHOS veri tipleri (normalleştirilmiş).
 * Gateway'den gelen ham JSON, protocol.ts içindeki normalize* fonksiyonlarıyla bu tiplere çevrilir.
 * TEBHOS alan adları farklıysa SADECE protocol.ts değişir; botun geri kalanı etkilenmez.
 */
export interface User {
  id: string;
  username: string;
  displayName?: string;
  bot?: boolean;
  createdAt?: number; // ms epoch — hesap yaşı (anti-raid)
  avatarUrl?: string;
}

export interface Member {
  serverId: string;
  user: User;
  nickname?: string;
  roles: string[];
  joinedAt?: number;
  permissions?: string[]; // normalize edilmiş izin adları
}

export interface Attachment {
  id: string;
  url: string;
  filename: string;
  contentType?: string;
  size?: number;
}

export interface Message {
  id: string;
  channelId: string;
  serverId?: string; // DM ise yok
  author: User;
  member?: Member;
  content: string;
  attachments: Attachment[];
  mentions: string[]; // kullanıcı id'leri
  createdAt: number;
  editedAt?: number;
  replyToId?: string;
}

export interface EmbedField { name: string; value: string; inline?: boolean }
export interface Embed {
  title?: string;
  description?: string;
  color?: number;
  fields?: EmbedField[];
  footer?: { text: string };
  thumbnail?: { url: string };
  image?: { url: string };
  timestamp?: string;
  author?: { name: string; icon_url?: string };
}

export type ButtonStyle = 'primary' | 'secondary' | 'success' | 'danger';
export interface Button { type: 'button'; id: string; label: string; style?: ButtonStyle; emoji?: string; disabled?: boolean }
export interface Select { type: 'select'; id: string; placeholder?: string; options: { label: string; value: string; description?: string }[] }
export type Component = Button | Select;
export type ActionRow = Component[];

export interface MessagePayload {
  content?: string;
  embeds?: Embed[];
  components?: ActionRow[];
  replyTo?: string;
  allowedMentions?: { users?: string[]; roles?: string[]; everyone?: boolean };
}

export interface Interaction {
  id: string;
  token?: string;
  kind: 'component' | 'command';
  customId: string;
  values?: string[];
  channelId: string;
  serverId?: string;
  messageId?: string;
  user: User;
  member?: Member;
}

export interface Channel {
  id: string;
  serverId?: string;
  name: string;
  type: 'text' | 'voice' | 'category' | 'other';
  parentId?: string;
  overwrites?: PermissionOverwrite[];
}

export interface PermissionOverwrite {
  id: string; // rol veya kullanıcı id
  type: 'role' | 'member';
  allow: string; // bitfield (sayısal string)
  deny: string;
}

export interface VoiceState {
  serverId: string;
  userId: string;
  connectionId?: string; // TEBHOS: her ses bağlantısının kimliği
  channelId: string | null; // null = ayrıldı
  selfMute?: boolean;
  selfDeaf?: boolean;
}

/** Bot içinde kullanılan normalleştirilmiş olay adları */
export interface GatewayEvents {
  ready: { userId: string; sessionId: string; servers: string[] };
  messageCreate: Message;
  messageUpdate: { before?: Message; after: Partial<Message> & { id: string; channelId: string; serverId?: string } };
  messageDelete: { id: string; channelId: string; serverId?: string };
  messageBulkDelete: { ids: string[]; channelId: string; serverId?: string };
  memberJoin: Member;
  memberLeave: { serverId: string; user: User };
  memberUpdate: { serverId: string; before?: Member; after: Member };
  roleCreate: { serverId: string; role: { id: string; name: string } };
  roleUpdate: { serverId: string; role: { id: string; name: string; permissions?: string[] } };
  roleDelete: { serverId: string; roleId: string };
  channelCreate: Channel;
  channelUpdate: Channel;
  channelDelete: Channel;
  banAdd: { serverId: string; user: User; reason?: string };
  banRemove: { serverId: string; user: User };
  voiceStateUpdate: VoiceState;
  /** op 4 isteğine TEBHOS'un cevabı: LiveKit adresi + token (+ uçtan uca şifreleme anahtarı) */
  voiceServerUpdate: { serverId: string; channelId: string; connectionId: string; endpoint: string; token: string; e2eeKey?: string };
  /** op 12: ses odasına giriş reddi */
  voiceReject: { code: string; message?: string };
  interactionCreate: Interaction;
  serverCreate: { id: string; name: string; ownerId?: string };
  raw: { t: string; d: unknown };
}
