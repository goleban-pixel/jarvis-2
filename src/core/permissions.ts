import { config } from '../config.js';
import { rest } from '../tebhos/rest.js';
import type { Member } from '../tebhos/types.js';
import { getServer } from './settings.js';
import { redis } from './redis.js';

export type Permission =
  | 'ADMINISTRATOR' | 'MANAGE_SERVER' | 'MANAGE_MESSAGES' | 'MODERATE_MEMBERS'
  | 'KICK_MEMBERS' | 'BAN_MEMBERS' | 'MANAGE_CHANNELS' | 'MANAGE_ROLES';

export const PERM_TR: Record<Permission, string> = {
  ADMINISTRATOR: 'Yönetici', MANAGE_SERVER: 'Sunucuyu Yönet', MANAGE_MESSAGES: 'Mesajları Yönet',
  MODERATE_MEMBERS: 'Üyeleri Sustur', KICK_MEMBERS: 'Üyeleri At', BAN_MEMBERS: 'Üyeleri Yasakla',
  MANAGE_CHANNELS: 'Kanalları Yönet', MANAGE_ROLES: 'Rolleri Yönet',
};

export const isOwner = (userId: string) => config.OWNER_IDS.includes(userId);

/** Üyenin izinlerini (önbellekli) getirir. TEBHOS mesaj olayında izin göndermiyorsa REST'ten çeker. */
async function memberPerms(serverId: string, userId: string, member?: Member): Promise<Set<string>> {
  if (member?.permissions?.length) return new Set(member.permissions.map((p) => p.toUpperCase()));
  const key = `jv:cache:perms:${serverId}:${userId}`;
  const c = await redis.get(key);
  if (c) return new Set(JSON.parse(c));
  const m = await rest.getMember(serverId, userId).catch(() => undefined);
  const perms = (m?.permissions ?? []).map((p) => p.toUpperCase());
  await redis.set(key, JSON.stringify(perms), 'EX', 60);
  return new Set(perms);
}

export async function hasPerms(serverId: string | undefined, userId: string, needed: Permission[] = [], member?: Member) {
  if (isOwner(userId)) return true;
  if (!needed.length) return true;
  if (!serverId) return false;
  const s = await getServer(serverId);
  if (s.ownerId === userId) return true;
  const perms = await memberPerms(serverId, userId, member);
  if (perms.has('ADMINISTRATOR')) return true;
  return needed.every((p) => perms.has(p));
}
