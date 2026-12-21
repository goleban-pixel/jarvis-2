/**
 * Komut manifesti üretir: yerleşik modüllerin SADECE meta verisi → src/commands/manifest.json
 * Çalışma zamanında bot bu JSON'u okur; modül kodu ilk kullanımda yüklenir (tembel yükleme).
 * Kullanım: npm run manifest  (build öncesi otomatik çalıştırmak için package.json'a eklenebilir)
 */
import { readdir, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.env.TEBHOS_TOKEN ??= 'manifest';
process.env.DATABASE_URL ??= 'postgres://x@localhost/x';

const here = dirname(fileURLToPath(import.meta.url));
const dir = join(here, '..', 'src', 'commands', 'builtin');
const out: unknown[] = [];
for (const f of (await readdir(dir)).filter((x) => x.endsWith('.ts'))) {
  const mod = await import(pathToFileURL(join(dir, f)).href);
  for (const c of mod.commands) out.push({ ...c.meta, source: { kind: 'module', file: basename(f, '.ts') } });
}
await writeFile(join(here, '..', 'src', 'commands', 'manifest.json'), JSON.stringify(out, null, 0));
console.log(`✅ manifest: ${out.length} yerleşik komut`);
process.exit(0);
