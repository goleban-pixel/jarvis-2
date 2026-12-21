import { q, tx } from '../core/db.js';
import { UserError } from '../commands/types.js';

export async function wallet(serverId: string, userId: string) {
  const { rows } = await q(`INSERT INTO wallets (server_id, user_id) VALUES ($1,$2) ON CONFLICT (server_id, user_id) DO UPDATE SET user_id = EXCLUDED.user_id
                            RETURNING balance, bank, last_daily, last_work`, [serverId, userId]);
  return { balance: Number(rows[0].balance), bank: Number(rows[0].bank), lastDaily: rows[0].last_daily as Date | null, lastWork: rows[0].last_work as Date | null };
}

/** Atomik bakiye değişimi (eksiye düşmez; CHECK kısıtı + satır kilidi) */
export async function credit(serverId: string, userId: string, amount: number, reason: string) {
  return tx(async (c) => {
    await c.query(`INSERT INTO wallets (server_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [serverId, userId]);
    const { rows } = await c.query(`UPDATE wallets SET balance = balance + $3 WHERE server_id = $1 AND user_id = $2 AND balance + $3 >= 0 RETURNING balance`, [serverId, userId, amount]);
    if (!rows.length) throw new UserError('Yetersiz bakiye.');
    await c.query(`INSERT INTO ledger (server_id, from_user, to_user, amount, reason) VALUES ($1, $2, $3, $4, $5)`,
      [serverId, amount < 0 ? userId : null, amount >= 0 ? userId : null, Math.abs(amount), reason]);
    return Number(rows[0].balance);
  });
}

export async function transfer(serverId: string, from: string, to: string, amount: number) {
  if (amount <= 0 || !Number.isSafeInteger(amount)) throw new UserError('Geçerli bir miktar girin.');
  if (from === to) throw new UserError('Kendinize transfer yapamazsınız.');
  return tx(async (c) => {
    await c.query(`INSERT INTO wallets (server_id, user_id) VALUES ($1,$2),($1,$3) ON CONFLICT DO NOTHING`, [serverId, from, to]);
    // kilit sırası sabit → kilitlenme (deadlock) olmaz
    await c.query(`SELECT 1 FROM wallets WHERE server_id = $1 AND user_id = ANY($2) ORDER BY user_id FOR UPDATE`, [serverId, [from, to]]);
    const r = await c.query(`UPDATE wallets SET balance = balance - $3 WHERE server_id = $1 AND user_id = $2 AND balance >= $3 RETURNING balance`, [serverId, from, amount]);
    if (!r.rows.length) throw new UserError('Yetersiz bakiye.');
    await c.query(`UPDATE wallets SET balance = balance + $3 WHERE server_id = $1 AND user_id = $2`, [serverId, to, amount]);
    await c.query(`INSERT INTO ledger (server_id, from_user, to_user, amount, reason) VALUES ($1,$2,$3,$4,'transfer')`, [serverId, from, to, amount]);
    return Number(r.rows[0].balance);
  });
}

export async function claim(serverId: string, userId: string, kind: 'daily' | 'work', cooldownMs: number, amount: number) {
  const col = kind === 'daily' ? 'last_daily' : 'last_work';
  await wallet(serverId, userId);
  const { rows } = await q(`UPDATE wallets SET balance = balance + $3, ${col} = now()
     WHERE server_id = $1 AND user_id = $2 AND (${col} IS NULL OR ${col} < now() - ($4::bigint || ' milliseconds')::interval)
     RETURNING balance`, [serverId, userId, amount, cooldownMs]);
  if (!rows.length) {
    const w = await wallet(serverId, userId);
    const last = (kind === 'daily' ? w.lastDaily : w.lastWork)!.getTime();
    return { ok: false as const, waitMs: last + cooldownMs - Date.now() };
  }
  await q(`INSERT INTO ledger (server_id, to_user, amount, reason) VALUES ($1,$2,$3,$4)`, [serverId, userId, amount, kind]);
  return { ok: true as const, balance: Number(rows[0].balance) };
}

export async function leaderboard(serverId: string, limit = 10) {
  const { rows } = await q(`SELECT user_id, balance + bank AS total FROM wallets WHERE server_id = $1 ORDER BY total DESC LIMIT $2`, [serverId, limit]);
  return rows.map((r) => ({ userId: r.user_id as string, total: Number(r.total) }));
}
