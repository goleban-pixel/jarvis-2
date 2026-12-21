/** Genelleştirilmiş m,n,k oyunu: XOX (3,3,3), Dört Bağla (7,6,4 + yerçekimi), Gomoku (8,8,5) ve tüm ara varyantlar */
import { btn, embed } from '../../tebhos/embed.js';
import type { ActionRow } from '../../tebhos/types.js';
import type { GameEngine } from '../types.js';

interface S { b: number[]; w: number; h: number; k: number; g: boolean; turn: number; p: string[]; lastMove?: number }
const SYM = ['⬛', '❌', '⭕'];
const COLS = 'ABCDEFGH';

function winner(s: S, idx: number): boolean {
  const x = idx % s.w, y = Math.floor(idx / s.w), v = s.b[idx];
  for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    let c = 1;
    for (const d of [1, -1]) {
      let nx = x + dx * d, ny = y + dy * d;
      while (nx >= 0 && ny >= 0 && nx < s.w && ny < s.h && s.b[ny * s.w + nx] === v) { c++; nx += dx * d; ny += dy * d; }
    }
    if (c >= s.k) return true;
  }
  return false;
}

/** "B3" / "3" (yerçekimli: sütun) → hücre indeksi */
function parseMove(s: S, v: string): number | null {
  const t = v.trim().toUpperCase();
  if (s.g) {
    const col = /^\d$/.test(t) ? Number(t) - 1 : COLS.indexOf(t[0] ?? '');
    if (col < 0 || col >= s.w) return null;
    for (let y = s.h - 1; y >= 0; y--) if (!s.b[y * s.w + col]) return y * s.w + col;
    return null;
  }
  let m = t.match(/^([A-H])([1-8])$/);
  if (!m) { const r = t.match(/^([1-8])([A-H])$/); if (r) m = [r[0], r[2], r[1]] as unknown as RegExpMatchArray; }
  if (!m) return null;
  const col = COLS.indexOf(m[1]), row = Number(m[2]) - 1;
  return col < s.w && row < s.h ? row * s.w + col : null;
}

const engine: GameEngine<S> = {
  type: 'mnk', acceptsText: true,
  init: (ctx) => ({ b: Array(ctx.params.w * ctx.params.h).fill(0), w: ctx.params.w, h: ctx.params.h, k: ctx.params.k, g: ctx.params.gravity, turn: 0, p: ctx.players.slice(0, 2) }),
  render(s) {
    const head = '⬜' + [...COLS.slice(0, s.w)].map((c) => String.fromCodePoint(0x1f1e6 + COLS.indexOf(c))).join('');
    const grid = Array.from({ length: s.h }, (_, y) => `${y + 1}\uFE0F\u20E3` + s.b.slice(y * s.w, y * s.w + s.w).map((v) => SYM[v]).join('')).join('\n');
    const components: ActionRow[] = [];
    if (!s.g && s.h <= 4 && s.w <= 5) { // 5 satır sınırı: 4 satır tahta + 1 satır "bitir"
      for (let y = 0; y < s.h; y++) components.push(Array.from({ length: s.w }, (_, x) => { const i = y * s.w + x; return { ...btn(String(i), s.b[i] ? (s.b[i] === 1 ? 'X' : 'O') : '·', s.b[i] ? 'secondary' : 'primary'), disabled: !!s.b[i] }; }));
    } else if (s.g && s.w <= 5) {
      components.push(Array.from({ length: s.w }, (_, x) => btn(COLS[x], `↓${COLS[x]}`, 'primary')));
    }
    return {
      embeds: [embed().title(`${SYM[1]} <-> ${SYM[2]}  ${s.k} yan yana`).desc(`${head}\n${grid}\n\nSıra: ${SYM[s.turn + 1]} <@${s.p[s.turn]}>`)
        .footer(s.g ? 'Sütun harfini yazın (örn. C)' : 'Hücre yazın (örn. B3)').build()],
      components: components.slice(0, 4),
    };
  },
  onAction(s, a) {
    if (a.value === '__init') return { state: s, rerender: false };
    if (s.p.length < 2) return { state: s, ignore: true };
    if (a.userId !== s.p[s.turn]) return { state: s, ignore: true };
    const idx = a.kind === 'button' && /^\d+$/.test(a.value) && !s.g ? Number(a.value) : parseMove(s, a.value);
    if (idx === null || s.b[idx]) return { state: s, ignore: a.kind === 'text' };
    s.b[idx] = s.turn + 1; s.lastMove = idx;
    if (winner(s, idx)) return { state: s, finished: { winners: [a.userId], losers: [s.p[1 - s.turn]] } };
    if (s.b.every(Boolean)) return { state: s, finished: { winners: [], summary: '🤝 Berabere' } };
    s.turn = 1 - s.turn;
    return { state: s };
  },
};
export default engine;
