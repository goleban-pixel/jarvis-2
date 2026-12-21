/**
 * Birim öz-testi (veritabanı gerektirmez): komut/oyun sayıları + 13 motorun her birine
 * rastgele (fuzz) hamle yağdırıp hata/çökme olmadığını, bazı kuralları da doğrular.
 */
process.env.TEBHOS_TOKEN ??= 'x';
process.env.DATABASE_URL ??= 'postgres://x@localhost/x';
process.env.LOG_LEVEL = 'error';

const { generateTemplateCommands } = await import('../src/commands/templates/generators.js');
const { HANDLERS, evaluate } = await import('../src/commands/templates/handlers.js');
const { GAMES } = await import('../src/games/catalog.js');
const { parseDuration } = await import('../src/core/util.js');
const { extractUrls } = await import('../src/security/linkGuard.js');

let fail = 0;
const ok = (c: boolean, label: string) => { console.log(`${c ? '✅' : '❌'} ${label}`); if (!c) fail++; };

// --- Komutlar ---
const tpl = generateTemplateCommands();
const { readdir } = await import('node:fs/promises');
let builtin = 0;
for (const f of await readdir(new URL('../src/commands/builtin/', import.meta.url))) builtin += (await import(`../src/commands/builtin/${f}`)).commands.length;
const names = new Set(tpl.map((t) => t.name));
ok(names.size === tpl.length, `şablon komut adları benzersiz (${tpl.length})`);
console.log(`   yerleşik: ${builtin} · şablon: ${tpl.length} · toplam: ${builtin + tpl.length}`);

// her şablon komutu en az bir kez çalıştır
let ran = 0;
for (const m of tpl) {
  if (m.source?.kind !== 'template') continue;
  const args: Record<string, unknown> = {};
  for (const a of m.args ?? []) args[a.name] = a.type === 'number' ? 12 : a.type === 'user' ? 'u2' : a.name === 'sayi' ? '101' : a.name === 'girdi' ? (m.name === 'romacoz' ? 'XIV' : m.name === 'hesapla' ? '2+2' : '12 18') : 'Merhaba Dünya';
  const out: unknown[] = [];
  try {
    await HANDLERS[m.source.template](m.source.params, { args, author: { id: 'u1' }, reply: async (p: unknown) => out.push(p) } as any);
    if (out.length) ran++;
  } catch (e) { console.log('   hata', m.name, (e as Error).message); }
}
ok(ran === tpl.length, `tüm şablon komutları çalıştı (${ran}/${tpl.length})`);
ok(evaluate('2*(3+4)^2') === 98 && Math.abs(evaluate('sqrt(16)+sin(90)') - 5) < 1e-9, 'güvenli ifade değerlendirici');
let threw = false; try { evaluate('process.exit()'); } catch { threw = true; }
ok(threw, 'kod enjeksiyonu reddedilir');
ok(parseDuration('10dk') === 6e5 && parseDuration('1sa30dk') === 54e5 && parseDuration('2 gün') === 1728e5, 'süre ayrıştırma (10dk, 1sa30dk, 2 gün)');
ok(extractUrls('bak hxxps://evil[.]com/x ve www.site.com').length === 2, 'gizlenmiş link yakalama');

// --- Oyunlar ---
const byEngine: Record<string, number> = {};
for (const g of GAMES) byEngine[g.engine] = (byEngine[g.engine] ?? 0) + 1;
ok(new Set(GAMES.map((g) => g.id)).size === GAMES.length, `oyun kimlikleri benzersiz (${GAMES.length} oyun)`);
console.log('   motor başına:', JSON.stringify(byEngine));

const ACTIONS: Record<string, string[]> = {
  trivia: ['0', '1', '2', '3', 'A', 'B'], hangman: 'abcçdefgğhıijklmnoöprsştuüvyz'.split(''), scramble: ['elma', 'xx'],
  numberguess: Array.from({ length: 40 }, (_, i) => String(i * 13)), mathrace: Array.from({ length: 30 }, (_, i) => String(i)),
  mnk: ['A1', 'B2', 'C3', 'A2', 'B1', '0', '1', '2', '3', '4', '5', 'C', 'D', 'A', 'B'], chess: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'O-O', 'zz'],
  dama: ['a3-a4', 'a6-a5', 'b3-b4', 'b6-b5', 'a4xa6', 'c3-c4'], blackjack: ['hit', 'stand', 'double'], rps: ['tas', 'kagit', 'makas', 'spock'],
  werewolf: ['p1', 'p2', 'p3', 'p4', 'p5', 'pas', '__tick'], dungeon: ['saldir', 'savun', 'iksir', 'ilerle', 'kac', 'al-iksir'], nim: ['1 1', '2 1', '1 2', '3 1'], bom: ['1', '2', 'bom', '4', '5'], zincir: ['elma', 'armut', 'tavuk', 'kalem', 'masa', 'ağaç'],
};
const { default: _t } = await import('../src/games/engines/hangman.js'); void _t;
for (const engineName of Object.keys(byEngine)) {
  const eng = (await import(`../src/games/engines/${engineName}.js`)).default;
  const defs = GAMES.filter((g) => g.engine === engineName && !(g.params as any).src?.includes?.('ai'));
  let games = 0, finished = 0, errors = 0;
  for (const def of defs.slice(0, 25)) {
    for (let run = 0; run < 4; run++) {
      const players = Array.from({ length: Math.max(def.minPlayers, 2) }, (_, i) => `p${i + 1}`).slice(0, Math.max(def.minPlayers, Math.min(def.maxPlayers, 5)));
      const ctx = { def, players, seed: run * 7 + 1, params: def.params, channelId: 'c' };
      try {
        let s = await eng.init(ctx);
        s = (await eng.onAction(s, { userId: players[0], kind: 'button', value: '__init' }, ctx)).state;
        eng.render(s, ctx);
        for (let step = 0; step < 300; step++) {
          const v = ACTIONS[engineName][Math.floor(Math.random() * ACTIONS[engineName].length)];
          const u = players[Math.floor(Math.random() * players.length)];
          const r = await eng.onAction(s, { userId: u, kind: /^[0-9]$|hit|stand|double|tas|kagit|makas|spock|saldir|savun|iksir|ilerle|kac|al-|^p\d|pas|__tick/.test(v) && !['numberguess', 'mathrace', 'nim'].includes(engineName) ? 'button' : 'text', value: v }, ctx);
          s = r.state;
          eng.render(s, ctx);
          if (r.finished) { finished++; break; }
        }
        games++;
      } catch (e) { errors++; if (errors < 3) console.log(`   ${def.id}:`, (e as Error).stack?.split('\n').slice(0, 3).join(' | ')); }
    }
  }
  ok(errors === 0, `motor "${engineName}": ${games} rastgele oyun, ${finished} bitti, ${errors} hata`);
}

// Kural doğrulamaları
const chess = (await import('../src/games/engines/chess.js')).default;
{
  const def = GAMES.find((g) => g.id === 'satranc-standart')!;
  const ctx = { def, players: ['w', 'b'], seed: 1, params: def.params, channelId: 'c' };
  let s = chess.init(ctx) as any; let fin: any;
  for (const [u, m] of [['w', 'f3'], ['b', 'e5'], ['w', 'g4'], ['b', 'Qh4#']]) { const r = await chess.onAction(s, { userId: u, kind: 'text', value: m }, ctx); s = r.state; fin = r.finished; }
  ok(fin?.winners?.[0] === 'b', 'satranç: Çoban matı (Fool\'s mate) siyah kazanır');
}
const nim = (await import('../src/games/engines/nim.js')).default;
{
  // J.A.R.V.I.S. kazanan pozisyonda asla kaybetmemeli: insan rastgele oynar
  let botWins = 0;
  for (let i = 0; i < 200; i++) {
    const def = GAMES.find((g) => g.id === 'nim-3-9')!;
    const ctx = { def, players: ['h'], seed: i, params: def.params, channelId: 'c' };
    let s = nim.init(ctx) as any;
    if (s.heaps.reduce((a: number, b: number) => a ^ b, 0) !== 0) continue; // insan kazanan pozisyonda başlıyorsa atla
    for (let k = 0; k < 100; k++) {
      const idx = s.heaps.findIndex((h: number) => h > 0);
      const r = await nim.onAction(s, { userId: 'h', kind: 'text', value: `${idx + 1} ${1 + Math.floor(Math.random() * s.heaps[idx])}` }, ctx);
      s = r.state;
      if (r.finished) { if (r.finished.winners[0] === 'bot') botWins++; else { botWins = -999; } break; }
    }
  }
  ok(botWins > 0, `nim: J.A.R.V.I.S. kazanan pozisyonlarda hiç kaybetmedi (${botWins} galibiyet)`);
}

console.log(fail ? `\n❌ ${fail} test başarısız` : '\n✅ Öz-test tamam');
process.exit(fail ? 1 : 0);
