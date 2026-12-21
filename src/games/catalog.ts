/**
 * VERİ GÜDÜMLÜ OYUN KATALOĞU
 * Oyunlar dosya dosya yazılmaz; motor × parametre tablolarından üretilir.
 * Her oyun ayrıca tohum (seed) alır → aynı varyant her oynanışta farklı/prosedürel içerik üretir (sonsuz oyun).
 * Bellek: ~1000 küçük nesne (~200 B) ≈ 200 KB.
 */
import { norm, tokens } from '../core/util.js';
import type { GameDef } from './types.js';

const DIFF = ['kolay', 'orta', 'zor'] as const;
export const TRIVIA_CATS = ['genel', 'tarih', 'bilim', 'cografya', 'spor', 'sinema', 'teknoloji', 'marvel', 'muzik', 'edebiyat'] as const;
export const WORD_THEMES = ['hayvanlar', 'meyveler', 'sehirler', 'ulkeler', 'meslekler', 'marvel', 'teknoloji', 'spor', 'esyalar', 'karisik'] as const;
export const RPG_THEMES = ['zindan', 'uzay-istasyonu', 'stark-kulesi', 'buyulu-orman', 'sokovia', 'wakanda', 'kiyamet-sehri', 'korsan-adasi'] as const;

const defs: GameDef[] = [];
const add = (d: GameDef) => defs.push(d);

// Bilgi yarışmaları: kategori × zorluk × tur sayısı × kaynak (yerel/AI)
for (const c of TRIVIA_CATS) for (const d of DIFF) for (const r of [5, 10, 15, 20]) for (const src of ['yerel', 'ai'] as const) {
  add({ id: `trivia-${c}-${d}-${r}${src === 'ai' ? '-ai' : ''}`, engine: 'trivia', category: 'bilgi', minPlayers: 1, maxPlayers: 50,
    name: `${c[0].toUpperCase() + c.slice(1)} Bilgi Yarışması (${d}, ${r} soru${src === 'ai' ? ', AI' : ''})`,
    description: `${r} soruluk ${d} seviye ${c} yarışması. İlk doğru cevap puanı alır.${src === 'ai' ? ' Sorular yapay zekayla her seferinde yeniden üretilir.' : ''}`,
    params: { cat: c, diff: d, rounds: r, src }, tags: ['trivia', 'bilgi', c, d] });
}
// Adam asmaca: tema × can
for (const t of WORD_THEMES) for (const lives of [4, 5, 6, 7, 8]) add({ id: `adamasmaca-${t}-${lives}`, engine: 'hangman', category: 'kelime', minPlayers: 1, maxPlayers: 20,
  name: `Adam Asmaca: ${t} (${lives} can)`, description: `Harf veya kelime yazarak tahmin et.`, params: { theme: t, lives }, tags: ['kelime', 'adam asmaca', t] });
// Kelime karıştırma: tema × tur
for (const t of WORD_THEMES) for (const r of [3, 5, 10]) add({ id: `karisik-${t}-${r}`, engine: 'scramble', category: 'kelime', minPlayers: 1, maxPlayers: 50,
  name: `Karışık Kelime: ${t} (${r} tur)`, description: 'Harfleri karışmış kelimeyi ilk bulan kazanır.', params: { theme: t, rounds: r }, tags: ['kelime', 'anagram', t] });
// Sayı tahmini: aralık × deneme
for (const max of [10, 50, 100, 500, 1000, 10000]) for (const tries of [0, 7, 12]) add({ id: `sayitahmin-${max}${tries ? '-' + tries : ''}`, engine: 'numberguess', category: 'refleks', minPlayers: 1, maxPlayers: 20,
  name: `Sayı Tahmini 1-${max}${tries ? ` (${tries} hak)` : ''}`, description: 'Büyük/küçük ipuçlarıyla sayıyı bul.', params: { max, tries }, tags: ['sayı', 'tahmin'] });
// Matematik yarışı: işlem × zorluk × tur
for (const op of ['toplama', 'cikarma', 'carpma', 'bolme', 'karisik']) for (const lvl of [1, 2, 3, 4]) for (const r of [5, 10, 20]) add({ id: `matematik-${op}-${lvl}-${r}`, engine: 'mathrace', category: 'refleks', minPlayers: 1, maxPlayers: 50,
  name: `Matematik Yarışı: ${op} Sv.${lvl} (${r} soru)`, description: 'Doğru cevabı ilk yazan puanı alır.', params: { op, lvl, rounds: r }, tags: ['matematik', 'hız'] });
// m,n,k oyunları: XOX, Connect-4, Gomoku ve tüm ara varyantlar
for (let w = 3; w <= 8; w++) for (let h = 3; h <= 8; h++) for (let k = 3; k <= Math.min(5, Math.max(w, h)); k++) for (const gravity of [false, true]) {
  if (k > w && k > h) continue;
  const named = !gravity && w === 3 && h === 3 && k === 3 ? 'XOX' : gravity && w === 7 && h === 6 && k === 4 ? 'Dört Bağla' : !gravity && w >= 7 && k === 5 ? 'Gomoku' : null;
  add({ id: `mnk-${w}x${h}-${k}${gravity ? '-g' : ''}`, engine: 'mnk', category: 'masa', minPlayers: 2, maxPlayers: 2,
    name: `${named ?? (gravity ? 'Düşen Taşlar' : 'Sıra Bağla')} ${w}×${h} (${k} yan yana)`, description: gravity ? 'Taşlar sütunun en altına düşer.' : `Yan yana ${k} taş diz.`,
    params: { w, h, k, gravity }, tags: ['masa', 'iki kişilik', named ?? 'mnk'] });
}
// Satranç: başlangıç açılışları
const OPENINGS: Record<string, string> = {
  standart: '', italyan: 'e4 e5 Nf3 Nc6 Bc4', sicilya: 'e4 c5', fransiz: 'e4 e6', 'karo-kann': 'e4 c6', 'vezir-gambiti': 'd4 d5 c4',
  'kral-hint': 'd4 Nf6 c4 g6', ispanyol: 'e4 e5 Nf3 Nc6 Bb5', iskandinav: 'e4 d5', londra: 'd4 d5 Bf4', ingiliz: 'c4', 'kral-gambiti': 'e4 e5 f4',
};
for (const [o, moves] of Object.entries(OPENINGS)) add({ id: `satranc-${o}`, engine: 'chess', category: 'masa', minPlayers: 2, maxPlayers: 2,
  name: `Satranç (${o})`, description: 'Hamleleri SAN ile yaz: e4, Nf3, O-O', params: { moves }, tags: ['satranç', 'masa'] });
add({ id: 'dama', engine: 'dama', category: 'masa', minPlayers: 2, maxPlayers: 2, name: 'Türk Daması', description: 'Hamle: a3-a4, alma: a4xa6. Alma zorunlu.', params: {}, tags: ['dama', 'masa'] });
// Blackjack: deste × kurpiyer kuralı
for (const decks of [1, 2, 4, 6, 8]) for (const soft17 of [false, true]) add({ id: `blackjack-${decks}${soft17 ? '-h17' : ''}`, engine: 'blackjack', category: 'kart', minPlayers: 1, maxPlayers: 1,
  name: `Blackjack (${decks} deste${soft17 ? ', kurpiyer soft 17 çeker' : ''})`, description: '21\'i geçmeden kurpiyeri yen.', params: { decks, soft17 }, tags: ['kart', 'blackjack', '21'] });
// TKM
for (const mode of ['klasik', 'spock']) for (const bo of [1, 3, 5, 7]) add({ id: `tkm-${mode}-${bo}`, engine: 'rps', category: 'refleks', minPlayers: 1, maxPlayers: 2,
  name: `Taş Kağıt Makas${mode === 'spock' ? ' Kertenkele Spock' : ''} (${bo} el)`, description: 'Tek kişi bota karşı, iki kişi birbirine.', params: { mode, bestOf: bo }, tags: ['tkm', 'refleks'] });
// Vampir-Köylü (sosyal çıkarım)
for (const [cfg, roles] of Object.entries({ mini: { vampir: 1, doktor: 1, gozcu: 0 }, klasik: { vampir: 1, doktor: 1, gozcu: 1 }, kalabalik: { vampir: 2, doktor: 1, gozcu: 1 }, kaos: { vampir: 3, doktor: 1, gozcu: 1 }, 'doktorsuz': { vampir: 2, doktor: 0, gozcu: 1 } })) {
  for (const speed of ['normal', 'hizli']) add({ id: `vampirkoylu-${cfg}-${speed}`, engine: 'werewolf', category: 'sosyal', minPlayers: cfg === 'mini' ? 4 : cfg === 'kaos' ? 9 : 5, maxPlayers: 20,
    name: `Vampir Köylü: ${cfg} (${speed})`, description: 'Gece vampirler avlanır, gündüz köy oylar. Roller DM ile gelir.', params: { roles, speed }, tags: ['sosyal', 'çıkarım', 'vampir'] });
}
// Metin RPG: tema × zorluk × uzunluk (her oynanış tohumla farklı harita)
for (const t of RPG_THEMES) for (const d of ['acemi', 'kahraman', 'efsane', 'kabus']) for (const len of [5, 8, 12, 20]) add({ id: `rpg-${t}-${d}-${len}`, engine: 'dungeon', category: 'rpg', minPlayers: 1, maxPlayers: 6,
  name: `Macera: ${t} (${d}, ${len} oda)`, description: 'Prosedürel üretilen odalarda ilerle, savaş, ganimet topla.', params: { theme: t, diff: d, length: len }, tags: ['rpg', 'macera', t] });
// Nim (strateji): yığın sayısı × max × misère
for (let heaps = 2; heaps <= 6; heaps++) for (const max of [5, 9, 15]) for (const misere of [false, true]) add({ id: `nim-${heaps}-${max}${misere ? '-m' : ''}`, engine: 'nim', category: 'strateji', minPlayers: 1, maxPlayers: 2,
  name: `Nim: ${heaps} yığın (≤${max})${misere ? ' — son alan kaybeder' : ''}`, description: 'Sıranda bir yığından istediğin kadar al. Komut: "2 3" (2. yığından 3).', params: { heaps, max, misere }, tags: ['strateji', 'nim', 'matematik'] });

// BOM (sayı oyunu): N × hedef × katı mod
for (let n = 3; n <= 9; n++) for (const target of [30, 50, 100]) for (const strict of [false, true]) add({ id: `bom-${n}-${target}${strict ? '-k' : ''}`, engine: 'bom', category: 'refleks', minPlayers: 2, maxPlayers: 15,
  name: `BOM ${n} (${target}'e kadar${strict ? `, içinde ${n} geçen de bom` : ''})`, description: `Sırayla sayın; ${n}'in katlarında "bom" deyin.`, params: { n, target, strict }, tags: ['sayı', 'bom', 'parti'] });
// Kelime zinciri: min harf × can × son 1/2 harf
for (const minLen of [2, 3, 4, 5]) for (const lives of [1, 2, 3]) for (const tail of [1, 2]) add({ id: `zincir-${minLen}-${lives}${tail === 2 ? '-iki' : ''}`, engine: 'zincir', category: 'kelime', minPlayers: 2, maxPlayers: 15,
  name: `Kelime Zinciri (${minLen}+ harf, ${lives} can${tail === 2 ? ', son iki harf' : ''})`, description: 'Önceki kelimenin son harfiyle başlayan kelime yazın.', params: { minLen, lives, tail }, tags: ['kelime', 'zincir', 'parti'] });

export const GAMES: readonly GameDef[] = defs;
const byId = new Map(defs.map((d) => [d.id, d]));
export const getGame = (id: string) => byId.get(norm(id));

/** "marvel trivia zor" gibi serbest arama */
export function searchGames(query: string, limit = 10): GameDef[] {
  const qt = tokens(query);
  if (!qt.length) return defs.slice(0, limit);
  return defs
    .map((d) => {
      const hay = tokens(`${d.id} ${d.name} ${d.tags.join(' ')} ${d.category}`);
      const s = qt.reduce((a, t) => a + (hay.some((h) => h === t) ? 3 : hay.some((h) => h.startsWith(t)) ? 1 : 0), 0);
      return [d, s] as const;
    })
    .filter(([, s]) => s > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([d]) => d);
}
