/**
 * UZUN VADELİ VEKTÖR HAFIZA (RAG) — pgvector
 *  - Kısa süreli: Redis LIST (kanal+kullanıcı başı son 12 tur, 2 saat TTL) → sohbet akışı
 *  - Uzun süreli: PostgreSQL `memories` (HNSW kosinüs dizini) → kişiye, sunucuya ve kişi@sunucu'ya özel
 *  - Geri getirme: kişi + sunucu kapsamında en yakın K kayıt; önem ve tazelikle yeniden sıralama
 *  - Yazma: her anlamlı sohbet turu (özet halinde) + açık "hatırla" istekleri (fact/preference, yüksek önem)
 */
import { config } from '../config.js';
import { q, toVector } from '../core/db.js';
import { child } from '../core/logger.js';
import { K, redis } from '../core/redis.js';
import { llm, type Turn } from './llm/provider.js';

const log = child('memory');
const STM_TURNS = 12;

export async function shortTerm(serverId: string, channelId: string, userId: string): Promise<Turn[]> {
  const raw = await redis.lrange(K.shortMem(serverId || 'dm', channelId, userId), 0, -1);
  return raw.map((r) => JSON.parse(r));
}

export async function pushShortTerm(serverId: string, channelId: string, userId: string, user: string, model: string) {
  const k = K.shortMem(serverId || 'dm', channelId, userId);
  await redis.multi()
    .rpush(k, JSON.stringify({ role: 'user', parts: [{ text: user }] }), JSON.stringify({ role: 'model', parts: [{ text: model }] }))
    .ltrim(k, -STM_TURNS * 2, -1)
    .expire(k, 7200)
    .exec();
}

export async function remember(o: { scope: 'user' | 'server' | 'member'; userId?: string; serverId?: string; content: string; kind?: string; importance?: number }) {
  if (o.content.length < 12) return;
  try {
    const emb = await llm().embed(o.content);
    await q(`INSERT INTO memories (scope, server_id, user_id, kind, content, embedding, importance) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [o.scope, o.serverId ?? null, o.userId ?? null, o.kind ?? 'exchange', o.content.slice(0, 2000), toVector(emb), o.importance ?? 1]);
  } catch (e) {
    log.warn({ err: (e as Error).message }, 'hafızaya yazılamadı');
  }
}

export async function recall(query: string, userId: string, serverId?: string, k = 6): Promise<{ content: string; kind: string; score: number }[]> {
  const emb = toVector(await llm().embed(query));
  const { rows } = await q(
    `SELECT id, content, kind, importance, created_at, 1 - (embedding <=> $1::vector) AS sim
       FROM memories
      WHERE (scope = 'user' AND user_id = $2)
         OR (scope = 'member' AND user_id = $2 AND server_id = $3)
         OR (scope = 'server' AND server_id = $3)
      ORDER BY embedding <=> $1::vector
      LIMIT 24`, [emb, userId, serverId ?? '']);
  const now = Date.now();
  const ranked = rows
    .map((r) => {
      const ageDays = (now - new Date(r.created_at).getTime()) / 864e5;
      const score = Number(r.sim) * 0.75 + Math.min(r.importance, 5) * 0.04 + Math.exp(-ageDays / 60) * 0.05;
      return { id: r.id, content: r.content as string, kind: r.kind as string, score };
    })
    .filter((r) => r.score > 0.45)
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
  if (ranked.length) q(`UPDATE memories SET last_used_at = now() WHERE id = ANY($1)`, [ranked.map((r) => r.id)]).catch(() => {});
  return ranked;
}

/** Sohbet turunu kalıcı hafızaya almaya değer mi? Ucuz sezgisel filtre (her selamı kaydetmeyiz). */
export function worthRemembering(user: string) {
  if (user.length < 25) return false;
  return /(\bben\b|benim|bana|sev|sevmem|tercih|adım|ismim|yaşım|çalışıyorum|okuyorum|proje|hatırla|unutma|her zaman|asla|favori|doğum günü)/i.test(user);
}

export async function forget(userId: string, serverId?: string) {
  const { rowCount } = await q(`DELETE FROM memories WHERE user_id = $1 AND ($2::text IS NULL OR server_id = $2 OR scope = 'user')`, [userId, serverId ?? null]);
  // KEYS yerine SCAN: büyük Redis'te sunucuyu bloklamaz
  let cursor = '0';
  do {
    const [next, keys] = await redis.scan(cursor, 'MATCH', `jv:ai:stm:*:*:${userId}`, 'COUNT', 500);
    cursor = next;
    if (keys.length) await redis.del(...keys);
  } while (cursor !== '0');
  return rowCount ?? 0;
}

export const EMBED_DIM = config.EMBED_DIM;
