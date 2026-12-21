/** Ölçek testi: 10.000 komut + 10.000 oyun tanımı belleğe yüklenince bellek ve arama süresi */
process.env.TEBHOS_TOKEN ??= 'x';
process.env.DATABASE_URL ??= 'postgres://x@localhost/x';
process.env.LOG_LEVEL = 'error';
const { registry } = await import('../src/commands/registry.js');
const { GAMES, searchGames } = await import('../src/games/catalog.js');

const heap = () => { (globalThis as any).gc?.(); return process.memoryUsage().heapUsed / 1048576; };
const h0 = heap();
await registry.load();
const h1 = heap();
const real = registry.size;
const words = ['sustur', 'oyun', 'haber', 'çevir', 'hesapla', 'rol', 'kanal', 'müzik', 'log', 'güvenlik', 'ekonomi', 'zar', 'kart', 'metin'];
for (let i = 0; i < 10_000 - real; i++) {
  registry.register({ name: `sentetik-${i}`, category: 'araclar', description: `Sentetik komut ${i} ${words[i % words.length]} ${words[(i * 7) % words.length]}`,
    keywords: [words[i % 3]], args: [{ name: 'metin', type: 'text', description: 'x' }], source: { kind: 'template', template: 'text', params: { fn: 'buyuk' } } });
}
const h2 = heap();
let t = performance.now();
for (let i = 0; i < 10_000; i++) registry.resolve(`sentetik-${i % 9000}`);
const resolveUs = ((performance.now() - t) / 10_000) * 1000;
t = performance.now();
for (let i = 0; i < 1000; i++) registry.search('şu kişiyi 10 dakika sustur');
const searchMs = (performance.now() - t) / 1000;

const many = Array.from({ length: Math.ceil(10_000 / GAMES.length) }, (_, k) => GAMES.map((g) => ({ ...g, id: `${g.id}-${k}`, params: { ...g.params } }))).flat().slice(0, 10_000);
const h3 = heap();
t = performance.now();
for (let i = 0; i < 100; i++) searchGames('marvel trivia zor');
const gameSearchMs = (performance.now() - t) / 100;

console.log(JSON.stringify({
  gercekKomut: real, toplamKomut: registry.size, gercekOyun: GAMES.length, oyunTanimi: many.length,
  bellekMB: { baslangic: h0.toFixed(1), gercekKomutlar: (h1 - h0).toFixed(1), komut10k: (h2 - h0).toFixed(1), oyun10k: (h3 - h2).toFixed(1) },
  komutCozumleme_us: resolveUs.toFixed(2), dogalDilAdayArama_ms: searchMs.toFixed(3), oyunArama_ms: gameSearchMs.toFixed(3),
}, null, 2));
process.exit(0);
