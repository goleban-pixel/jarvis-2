/** Basit, sıralı SQL göç çalıştırıcı. Kullanım: npm run migrate */
import { readdir, readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from '../src/core/db.js';

const here = dirname(fileURLToPath(import.meta.url));
// hem tsx (scripts/) hem derlenmiş (dist/scripts/) için
const candidates = [join(here, '..', 'db', 'migrations'), join(here, '..', '..', 'db', 'migrations')];

async function main() {
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ DEFAULT now())`);
  let dir = '';
  for (const c of candidates) {
    try { await readdir(c); dir = c; break; } catch { /* sonraki */ }
  }
  if (!dir) throw new Error('db/migrations klasörü bulunamadı');
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  const done = new Set((await pool.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
  for (const f of files) {
    if (done.has(f)) continue;
    const sql = await readFile(join(dir, f), 'utf8');
    console.log(`→ ${f} uygulanıyor`);
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query(sql);
      await c.query('INSERT INTO schema_migrations(name) VALUES ($1)', [f]);
      await c.query('COMMIT');
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    } finally {
      c.release();
    }
  }
  console.log('✅ Göçler tamam');
  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
