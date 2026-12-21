/**
 * Türk Daması: taşlar ileri/yana bir kare (geri yok), alma ortogonal atlama ile, ALMA ZORUNLU,
 * çoklu alma aynı taşla devam eder. Son sıraya ulaşan taş "dama" olur (her yöne uzun gider/alır).
 * Not: "en çok taşı alan yolu seçme" kuralı sadeleştirildi (herhangi bir alma geçerli).
 */
import { embed } from '../../tebhos/embed.js';
import type { GameEngine } from '../types.js';

type Cell = 0 | 1 | 2 | 3 | 4; // 1 beyaz, 2 siyah, 3 beyaz dama, 4 siyah dama
interface S { b: Cell[]; turn: 1 | 2; p: [string, string]; chain?: number }
const owner = (c: Cell) => (c === 1 || c === 3 ? 1 : c === 2 || c === 4 ? 2 : 0);
const isKing = (c: Cell) => c >= 3;
const idx = (x: number, y: number) => y * 8 + x;
const inb = (x: number, y: number) => x >= 0 && y >= 0 && x < 8 && y < 8;
const sq = (s: string) => { const m = s.match(/^([a-h])([1-8])$/); return m ? idx(m[1].charCodeAt(0) - 97, Number(m[2]) - 1) : -1; };

function dirs(c: Cell): [number, number][] {
  if (isKing(c)) return [[1, 0], [-1, 0], [0, 1], [0, -1]];
  return owner(c) === 1 ? [[1, 0], [-1, 0], [0, 1]] : [[1, 0], [-1, 0], [0, -1]];
}

function captures(s: S, from: number): { to: number; cap: number }[] {
  const c = s.b[from], me = owner(c), x0 = from % 8, y0 = Math.floor(from / 8), out: { to: number; cap: number }[] = [];
  for (const [dx, dy] of dirs(c)) {
    let x = x0 + dx, y = y0 + dy;
    if (isKing(c)) while (inb(x, y) && s.b[idx(x, y)] === 0) { x += dx; y += dy; }
    if (!inb(x, y) || owner(s.b[idx(x, y)]) !== 3 - me) continue;
    const cap = idx(x, y);
    x += dx; y += dy;
    while (inb(x, y) && s.b[idx(x, y)] === 0) { out.push({ to: idx(x, y), cap }); if (!isKing(c)) break; x += dx; y += dy; }
  }
  return out;
}
function anyCapture(s: S) { return s.b.some((c, i) => owner(c) === s.turn && captures(s, i).length > 0); }

const engine: GameEngine<S> = {
  type: 'dama', acceptsText: true, idleMs: 60 * 6e4,
  init(ctx) {
    const b = Array<Cell>(64).fill(0);
    for (let x = 0; x < 8; x++) { b[idx(x, 1)] = 1; b[idx(x, 2)] = 1; b[idx(x, 5)] = 2; b[idx(x, 6)] = 2; }
    return { b, turn: 1, p: [ctx.players[0], ctx.players[1]] };
  },
  render(s) {
    const ch = ['·', '○', '●', '◎', '◉'];
    const rows = Array.from({ length: 8 }, (_, r) => { const y = 7 - r; return `${y + 1} ` + Array.from({ length: 8 }, (_, x) => ch[s.b[idx(x, y)]]).join(' '); });
    return { embeds: [embed().title('⚪⚫ Türk Daması').desc('```\n' + rows.join('\n') + '\n  a b c d e f g h\n```' +
      `\nSıra: ${s.turn === 1 ? '○ Beyaz' : '● Siyah'} <@${s.p[s.turn - 1]}>${s.chain !== undefined ? ' — almaya devam edin!' : ''}`).footer('Hamle: a3-a4 · Alma zorunlu · ◎◉ = dama').build()] };
  },
  onAction(s, a) {
    if (a.value === '__init') return { state: s, rerender: false };
    if (a.kind !== 'text' || a.userId !== s.p[s.turn - 1]) return { state: s, ignore: true };
    const m = a.value.toLowerCase().match(/^([a-h][1-8])\s*[-x:]\s*([a-h][1-8])$/);
    if (!m) return { state: s, ignore: true };
    const from = sq(m[1]), to = sq(m[2]);
    if (owner(s.b[from]) !== s.turn) return { state: s, notice: 'O karede sizin taşınız yok.', rerender: false };
    if (s.chain !== undefined && from !== s.chain) return { state: s, notice: `Aynı taşla (${String.fromCharCode(97 + (s.chain % 8))}${Math.floor(s.chain / 8) + 1}) almaya devam etmelisiniz.`, rerender: false };
    const caps = captures(s, from);
    const mustCapture = s.chain !== undefined || anyCapture(s);
    const cap = caps.find((c) => c.to === to);
    if (mustCapture && !cap) return { state: s, notice: '⚠️ Alma zorunlu!', rerender: false };
    if (!cap) {
      const c = s.b[from], dx = (to % 8) - (from % 8), dy = Math.floor(to / 8) - Math.floor(from / 8);
      const ok = dirs(c).some(([ux, uy]) => {
        if (isKing(c)) {
          if (ux ? dy !== 0 || Math.sign(dx) !== ux : dx !== 0 || Math.sign(dy) !== uy) return false;
          for (let k = 1; k <= Math.abs(dx || dy); k++) if (s.b[from + k * (ux + uy * 8)] !== 0) return false;
          return true;
        }
        return dx === ux && dy === uy && s.b[to] === 0;
      });
      if (!ok) return { state: s, notice: 'Geçersiz hamle.', rerender: false };
    }
    s.b[to] = s.b[from]; s.b[from] = 0;
    if (cap) s.b[cap.cap] = 0;
    const ty = Math.floor(to / 8);
    if ((s.b[to] === 1 && ty === 7) || (s.b[to] === 2 && ty === 0)) s.b[to] = (s.b[to] + 2) as Cell;
    if (cap && captures(s, to).length) { s.chain = to; return { state: s }; }
    s.chain = undefined;
    const opp = (3 - s.turn) as 1 | 2;
    const oppPieces = s.b.filter((c) => owner(c) === opp).length;
    if (!oppPieces) return { state: s, finished: { winners: [a.userId], losers: [s.p[opp - 1]] } };
    s.turn = opp;
    return { state: s };
  },
};
export default engine;
