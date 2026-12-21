import type { Permission } from '../core/permissions.js';
import type { Member, Message, MessagePayload, User } from '../tebhos/types.js';

export const CATEGORIES = {
  moderasyon: '🛡️ Moderasyon',
  eglence: '🎮 Eğlence',
  'yapay-zeka': '🧠 Yapay Zeka',
  bilgi: '📚 Bilgi',
  araclar: '🧰 Araçlar',
  ekonomi: '💰 Ekonomi',
  muzik: '🎵 Müzik & Ses',
  kayit: '📜 Kayıt',
  guvenlik: '🔒 Güvenlik',
  gelistirici: '⚙️ Geliştirici',
} as const;
export type Category = keyof typeof CATEGORIES;

export type ArgType = 'user' | 'channel' | 'role' | 'duration' | 'number' | 'string' | 'text';

export interface ArgSpec {
  name: string;
  type: ArgType;
  required?: boolean;
  description: string;
  /** string tipi için izin verilen değerler (alt komutlar) */
  choices?: string[];
}

/** Bellekte tutulan hafif tanım (1000+ komutta bile birkaç yüz KB) */
export interface CommandMeta {
  name: string;
  aliases?: string[];
  category: Category;
  description: string;
  usage?: string;
  examples?: string[];
  /** Doğal dil eşleştirmesi için ek anahtar kelimeler */
  keywords?: string[];
  args?: ArgSpec[];
  permissions?: Permission[];
  cooldownMs?: number;
  ownerOnly?: boolean;
  serverOnly?: boolean;
  /** Doğal dilden tetiklenirse butonla onay iste (ban, kick, temizle) */
  confirm?: boolean;
  /** Komutun kaynağı: tembel yüklenen modül dosyası veya şablon */
  source?: { kind: 'module'; file: string } | { kind: 'template'; template: string; params: Record<string, unknown> };
}

export interface CommandContext {
  message: Message;
  serverId?: string;
  channelId: string;
  author: User;
  member?: Member;
  args: Record<string, any>;
  rawArgs?: string[];
  rest: string; // argümanlardan sonra kalan serbest metin
  via: 'prefix' | 'nl' | 'agent' | 'interaction';
  hitap: string;
  reply(p: MessagePayload | string): Promise<unknown>;
}

export interface CommandModule {
  meta: CommandMeta;
  run(ctx: CommandContext): Promise<unknown>;
}

/** Bir kategori dosyası birden çok komut export edebilir */
export type CommandFile = { commands: CommandModule[] };

export class UserError extends Error {}
