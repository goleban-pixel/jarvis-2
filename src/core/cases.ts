import { q } from './db.js';

/** Moderasyon vakası oluşturur; sunucu başına artan vaka numarası döner. */
export async function createCase(c: {
  serverId: string; action: string; userId?: string; moderatorId: string; reason?: string; durationMs?: number; via?: string;
}): Promise<number> {
  const { rows } = await q<{ case_no: number }>(
    `INSERT INTO moderation_cases (server_id, case_no, action, user_id, moderator_id, reason, duration_ms, via, expires_at)
     VALUES ($1, COALESCE((SELECT MAX(case_no) FROM moderation_cases WHERE server_id = $1), 0) + 1, $2, $3, $4, $5, $6, $7,
             CASE WHEN $6::bigint IS NULL THEN NULL ELSE now() + ($6::bigint || ' milliseconds')::interval END)
     RETURNING case_no`,
    [c.serverId, c.action, c.userId ?? null, c.moderatorId, c.reason ?? null, c.durationMs ?? null, c.via ?? 'command'],
  );
  return rows[0].case_no;
}
