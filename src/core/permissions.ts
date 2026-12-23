/**
 * Yetki kontrolü — TEBHOS'un gerçek rol/izin sistemine göre (bitfield):
 *  üye izinleri = @everyone rolü (id = sunucu id) | üyenin rolleri; ADMINISTRATOR varsa her şey.
 * Sunucu sahibi ve OWNER_IDS her zaman yetkilidir. Roller 5 dk, üyenin rolleri 60 sn önbelleklenir.
 */
import { config } from '../config.js';
import { rest } from '../tebhos/rest.js';
import { ALL, BIT, toBig } from '../tebhos/perms.js';
import type { Member } from '../tebhos/types.js';
import { getServer, updateServer } from './settings.js';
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

async function cached<T>(key: string, ttl: number, load: () => Promise<T>): Promise<T> {
  const c = await redis.get(key).catch(() => null);
  if (c) return JSON.parse(c);
  const v = await load();
  await redis.set(key, JSON.stringify(v), 'EX', ttl).catch(() => {});
  return v;
}

const roleMap = (serverId: string) =>
  cached(`jv:cache:roles:${serverId}`, 300, async () =>
    Object.fromEntries((await rest.roles(serverId)).map((r) => [String(r.id), String(r.permissions ?? '0')])) as Record<string, string>);

async function memberRoles(serverId: string, userId: string, member?: Member): Promise<string[]> {
  if (member?.roles) return member.roles;
  return cached(`jv:cache:mroles:${serverId}:${userId}`, 60, async () => (await rest.getMember(serverId, userId)).roles);
}

async function ownerOf(serverId: string): Promise<string | undefined> {
  const s = await getServer(serverId);
  if (s.ownerId) return s.ownerId;
  const g = await rest.guild(serverId).catch(() => undefined);
  if (g?.owner_id) await updateServer(serverId, { owner_id: String(g.owner_id) }).catch(() => {});
  return g?.owner_id ? String(g.owner_id) : undefined;
}

/** Üyenin sunucudaki toplam izin bitleri */
export async function permissionBits(serverId: string, userId: string, member?: Member): Promise<bigint> {
  if (isOwner(userId) || (await ownerOf(serverId)) === userId) return ALL;
  const [roles, mine] = await Promise.all([roleMap(serverId), memberRoles(serverId, userId, member)]);
  let bits = toBig(roles[serverId]); // @everyone
  for (const r of mine) bits |= toBig(roles[r]);
  return bits & BIT.ADMINISTRATOR ? ALL : bits;
}

/** Yetkili mi? (yönetici / sunucuyu yönet / mesajları yönet / üyeleri sustur / sunucu sahibi / OWNER_IDS) — otomatik cezalardan muaf */
export async function isStaff(serverId: string, userId: string, member?: Member): Promise<boolean> {
  if (isOwner(userId)) return true;
  try {
    const bits = await permissionBits(serverId, userId, member);
    return (bits & (BIT.ADMINISTRATOR | BIT.MANAGE_SERVER | BIT.MANAGE_MESSAGES | BIT.MODERATE_MEMBERS)) !== 0n;
  } catch { return false; }
}

export async function hasPerms(serverId: string | undefined, userId: string, needed: Permission[] = [], member?: Member) {
  if (isOwner(userId)) return true;
  if (!needed.length) return true;
  if (!serverId) return false;
  try {
    const bits = await permissionBits(serverId, userId, member);
    return needed.every((p) => (bits & BIT[p]) === BIT[p]);
  } catch {
    return false;
  }
}
