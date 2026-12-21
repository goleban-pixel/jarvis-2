import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { child } from '../core/logger.js';
import { norm, tokens } from '../core/util.js';
import { generateTemplateCommands } from './templates/generators.js';
import type { Category, CommandFile, CommandMeta, CommandModule } from './types.js';

const log = child('registry');
const here = dirname(fileURLToPath(import.meta.url));

/**
 * Komut kaydı
 * - Bellekte YALNIZCA hafif meta tutulur (Map<isim, meta>).
 * - Modül kodu ilk kullanımda dinamik import ile yüklenir (tembel yükleme).
 * - Şablon komutlar tek bir paylaşılan işleyici kullanır → 1000 komut = 1000 küçük JSON nesnesi.
 * - Ters dizin (inverted index) ile anlık arama ve doğal dil aday seçimi.
 */
class Registry {
  private byName = new Map<string, CommandMeta>();
  private alias = new Map<string, string>();
  private loaded = new Map<string, CommandModule>(); // dosya → modül önbelleği
  private index = new Map<string, Set<string>>(); // token → komut adları

  get size() { return this.byName.size; }
  all() { return [...this.byName.values()]; }
  byCategory(c: Category) { return this.all().filter((m) => m.category === c); }

  register(meta: CommandMeta, mod?: CommandModule) {
    const name = norm(meta.name);
    if (this.byName.has(name)) { log.warn({ name }, 'yinelenen komut adı, atlandı'); return; }
    this.byName.set(name, meta);
    for (const a of meta.aliases ?? []) this.alias.set(norm(a), name);
    if (mod && meta.source?.kind === 'module') this.loaded.set(meta.source.file + '#' + name, mod);
    const words = new Set([
      ...tokens(meta.name), ...(meta.aliases ?? []).flatMap(tokens),
      ...tokens(meta.description), ...(meta.keywords ?? []).flatMap(tokens), meta.category,
    ]);
    for (const w of words) {
      for (let i = 3; i <= w.length; i++) { // önek dizini: "sus" → "sustur"
        const p = w.slice(0, i);
        if (!this.index.has(p)) this.index.set(p, new Set());
        this.index.get(p)!.add(name);
      }
    }
  }

  resolve(nameOrAlias: string): CommandMeta | undefined {
    const n = norm(nameOrAlias);
    return this.byName.get(n) ?? this.byName.get(this.alias.get(n) ?? '');
  }

  /** Puanlı arama: isim tam eşleşme > alias > önek > anahtar kelime */
  search(query: string, limit = 10): CommandMeta[] {
    const qt = tokens(query);
    const score = new Map<string, number>();
    for (const t of qt) {
      for (const name of this.index.get(t) ?? []) score.set(name, (score.get(name) ?? 0) + (t.length > 3 ? 2 : 1));
      const exact = this.resolve(t);
      if (exact) score.set(norm(exact.name), (score.get(norm(exact.name)) ?? 0) + 10);
    }
    return [...score.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([n]) => this.byName.get(n)!);
  }

  /** Modülü tembel yükler */
  async module(meta: CommandMeta): Promise<CommandModule | undefined> {
    if (meta.source?.kind !== 'module') return undefined;
    const key = meta.source.file + '#' + norm(meta.name);
    const hit = this.loaded.get(key);
    if (hit) return hit;
    const mod = (await import(pathToFileURL(meta.source.file).href)) as CommandFile;
    for (const c of mod.commands) this.loaded.set(meta.source.file + '#' + norm(c.meta.name), c);
    return this.loaded.get(key);
  }

  async load() {
    const t = Date.now();
    // 1) Yerleşik modüller: manifest varsa sadece meta oku (kod yüklenmez)
    const manifestPath = join(here, 'manifest.json');
    let usedManifest = false;
    try {
      const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as CommandMeta[];
      for (const m of manifest) {
        if (m.source?.kind === 'module') m.source.file = join(here, 'builtin', m.source.file + (import.meta.url.endsWith('.ts') ? '.ts' : '.js'));
        this.register(m);
      }
      usedManifest = true;
    } catch {
      // geliştirme: manifest yok → modülleri doğrudan içe aktar
      const dir = join(here, 'builtin');
      for (const f of (await readdir(dir)).filter((f) => /\.(ts|js)$/.test(f) && !f.endsWith('.d.ts'))) {
        const file = join(dir, f);
        const mod = (await import(pathToFileURL(file).href)) as CommandFile;
        for (const c of mod.commands) this.register({ ...c.meta, source: { kind: 'module', file } }, c);
      }
    }
    // 2) Şablon (veri güdümlü) komutlar
    for (const m of generateTemplateCommands()) this.register(m);
    // 3) data/commands/*.json — kod yazmadan komut ekleme
    const dataDir = join(here, '..', '..', 'data', 'commands');
    try {
      for (const f of (await readdir(dataDir)).filter((x) => x.endsWith('.json'))) {
        const arr = JSON.parse(await readFile(join(dataDir, f), 'utf8')) as CommandMeta[];
        arr.forEach((m) => this.register(m));
      }
    } catch { /* klasör yoksa sorun değil */ }

    const byCat: Record<string, number> = {};
    for (const m of this.byName.values()) byCat[m.category] = (byCat[m.category] ?? 0) + 1;
    log.info({ total: this.size, byCat, manifest: usedManifest, ms: Date.now() - t }, '📦 komutlar yüklendi');
  }
}

export const registry = new Registry();
