import pg from 'pg';
import { config } from '../config.js';
import { child } from './logger.js';

const log = child('db');

export const pool = new pg.Pool({
  connectionString: config.DATABASE_URL,
  max: config.DATABASE_POOL_MAX,
  idleTimeoutMillis: 30_000,
  ssl: /sslmode=require|render\.com|neon\.tech|supabase/.test(config.DATABASE_URL)
    ? { rejectUnauthorized: false }
    : undefined,
});
pool.on('error', (e) => log.error({ err: e }, 'pg havuz hatası'));

export async function q<T extends pg.QueryResultRow = any>(text: string, params: unknown[] = []) {
  const t = Date.now();
  const res = await pool.query<T>(text, params as any[]);
  const ms = Date.now() - t;
  if (ms > 250) log.warn({ ms, text: text.slice(0, 120) }, 'yavaş sorgu');
  return res;
}

export async function tx<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

/** pgvector literal: [0.1,0.2,...] */
export const toVector = (v: number[]) => `[${v.join(',')}]`;
