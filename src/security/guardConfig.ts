import { q } from '../core/db.js';
import { K, redis } from '../core/redis.js';

export interface AntiRaidCfg {
  enabled: boolean; joinLimit: number; joinWindowSec: number;
  minAccountAgeDays: number; newAccountWeight: number;
  msgLimit: number; msgWindowSec: number; dupLimit: number; dupWindowSec: number;
  lockdownMinutes: number; action: 'timeout' | 'kick' | 'ban' | 'none';
}
export interface LinkGuardCfg {
  enabled: boolean; blockInvites: boolean; blockShorteners: boolean;
  resolveRedirects: boolean; maxRisk: number; action: 'delete' | 'delete_warn' | 'delete_timeout';
}
export interface GuardCfg { antiraid: AntiRaidCfg; linkguard: LinkGuardCfg }

const cacheKey = (s: string) => `jv:cache:guard:${s}`;

export async function getGuard(serverId: string): Promise<GuardCfg> {
  const c = await redis.get(cacheKey(serverId)).catch(() => null);
  if (c) return JSON.parse(c);
  await q(`INSERT INTO servers (id) VALUES ($1) ON CONFLICT DO NOTHING`, [serverId]);
  const { rows } = await q(
    `INSERT INTO guard_settings (server_id) VALUES ($1) ON CONFLICT (server_id) DO UPDATE SET server_id = EXCLUDED.server_id
     RETURNING antiraid, linkguard`, [serverId]);
  const g: GuardCfg = { antiraid: rows[0].antiraid, linkguard: rows[0].linkguard };
  await redis.set(cacheKey(serverId), JSON.stringify(g), 'EX', 300).catch(() => {});
  return g;
}

export async function patchGuard(serverId: string, part: 'antiraid' | 'linkguard', patch: Record<string, unknown>) {
  await getGuard(serverId);
  await q(`UPDATE guard_settings SET ${part} = ${part} || $2::jsonb, updated_at = now() WHERE server_id = $1`, [serverId, JSON.stringify(patch)]);
  await redis.del(cacheKey(serverId));
}

// --- Beyaz liste & rol muafiyeti (Redis SET + PostgreSQL kalıcı) ---
async function warm(key: string, sql: string, serverId: string) {
  if (await redis.exists(key)) return;
  const { rows } = await q(sql, [serverId]);
  const vals = rows.map((r) => Object.values(r)[0] as string);
  const p = redis.multi().sadd(key, '__init__', ...vals).expire(key, 3600);
  await p.exec();
}

export async function whitelist(serverId: string): Promise<Set<string>> {
  const k = K.whitelist(serverId);
  await warm(k, `SELECT domain FROM link_whitelist WHERE server_id = $1`, serverId);
  return new Set(await redis.smembers(k));
}
export async function addWhitelist(serverId: string, domain: string, by: string) {
  await q(`INSERT INTO link_whitelist (server_id, domain, added_by) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [serverId, domain, by]);
  await redis.del(K.whitelist(serverId));
}
export async function removeWhitelist(serverId: string, domain: string) {
  await q(`DELETE FROM link_whitelist WHERE server_id = $1 AND domain = $2`, [serverId, domain]);
  await redis.del(K.whitelist(serverId));
}

export async function exemptRoles(serverId: string): Promise<Set<string>> {
  const k = K.exemptRoles(serverId);
  await warm(k, `SELECT role_id || ':' || scope FROM guard_exempt_roles WHERE server_id = $1`, serverId);
  return new Set(await redis.smembers(k));
}
export async function isExempt(serverId: string, roles: string[], scope: 'link' | 'spam' | 'kufur') {
  if (!roles.length) return false;
  const set = await exemptRoles(serverId);
  return roles.some((r) => set.has(`${r}:all`) || set.has(`${r}:${scope}`));
}
export async function setExempt(serverId: string, roleId: string, scope: string, on: boolean) {
  if (on) await q(`INSERT INTO guard_exempt_roles VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [serverId, roleId, scope]);
  else await q(`DELETE FROM guard_exempt_roles WHERE server_id=$1 AND role_id=$2 AND scope=$3`, [serverId, roleId, scope]);
  await redis.del(K.exemptRoles(serverId));
}
