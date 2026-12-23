import { q } from './db.js';
import { redis, K } from './redis.js';

export interface ServerSettings {
  id: string;
  ownerId?: string;
  logChannelId?: string;
  alertChannelId?: string;
  settings: {
    log?: { disabled?: string[] }; // kapatılan log olayları
    ai?: { enabled?: boolean; autoReplyOnMention?: boolean };
    greet?: { enabled?: boolean; channelId?: string };
    kufur?: { enabled?: boolean; mild?: boolean; words?: string[]; staff?: boolean };
  };
}

const TTL = 300;

/** Sunucu ayarları: önce Redis, yoksa PostgreSQL (read-through cache). */
export async function getServer(id: string): Promise<ServerSettings> {
  const c = await redis.get(K.serverSettings(id)).catch(() => null);
  if (c) return JSON.parse(c);
  const { rows } = await q(
    `INSERT INTO servers (id) VALUES ($1) ON CONFLICT (id) DO UPDATE SET id = EXCLUDED.id
     RETURNING id, owner_id, log_channel_id, alert_channel_id, settings`, [id]);
  const r = rows[0];
  const s: ServerSettings = {
    id: r.id, ownerId: r.owner_id ?? undefined, logChannelId: r.log_channel_id ?? undefined,
    alertChannelId: r.alert_channel_id ?? undefined, settings: r.settings ?? {},
  };
  await redis.set(K.serverSettings(id), JSON.stringify(s), 'EX', TTL).catch(() => {});
  return s;
}

export async function updateServer(id: string, patch: Partial<{ owner_id: string; name: string; log_channel_id: string | null; alert_channel_id: string | null; settings: object }>) {
  const keys = Object.keys(patch);
  if (!keys.length) return;
  const sets = keys.map((k, i) => (k === 'settings' ? `settings = settings || $${i + 2}::jsonb` : `${k} = $${i + 2}`));
  await q(`INSERT INTO servers (id) VALUES ($1) ON CONFLICT DO NOTHING`, [id]);
  await q(`UPDATE servers SET ${sets.join(', ')}, updated_at = now() WHERE id = $1`, [
    id, ...keys.map((k) => (k === 'settings' ? JSON.stringify((patch as any)[k]) : (patch as any)[k])),
  ]);
  await redis.del(K.serverSettings(id));
}

export async function getHitap(userId: string, fallback: string): Promise<string> {
  const c = await redis.get(K.userProfile(userId)).catch(() => null);
  if (c !== null) return c || fallback;
  const { rows } = await q(`SELECT hitap FROM user_profiles WHERE user_id = $1`, [userId]);
  const h = rows[0]?.hitap ?? '';
  await redis.set(K.userProfile(userId), h, 'EX', 3600).catch(() => {});
  return h || fallback;
}

export async function setHitap(userId: string, hitap: string) {
  await q(`INSERT INTO user_profiles (user_id, hitap) VALUES ($1,$2)
           ON CONFLICT (user_id) DO UPDATE SET hitap = EXCLUDED.hitap, updated_at = now()`, [userId, hitap]);
  await redis.del(K.userProfile(userId));
}
