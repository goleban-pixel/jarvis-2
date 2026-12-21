/** Nim — tek kişide J.A.R.V.I.S. optimal (XOR) stratejiyle oynar */
import { rng } from '../../core/util.js';
import { embed } from '../../tebhos/embed.js';
import type { GameEngine } from '../types.js';

interface S { heaps: number[]; p: string[]; turn: number; misere: boolean; log: string[] }

function botMove(s: S): [number, number] {
  const x = s.heaps.reduce((a, b) => a ^ b, 0);
  const big = s.heaps.filter((h) => h > 1).length;
  if (s.misere && big <= 1) {
    // misère sonu: tek yığın kalacak şekilde, 1'lerin sayısı tek kalsın
    const i = s.heaps.findIndex((h) => h > 1);
    if (i >= 0) { const ones = s.heaps.filter((h) => h === 1).length; return [i, ones % 2 ? s.heaps[i] : s.heaps[i] - 1]; }
  }
  if (x) for (let i = 0; i < s.heaps.length; i++) { const t = s.heaps[i] ^ x; if (t < s.heaps[i]) return [i, s.heaps[i] - t]; }
  const i = s.heaps.findIndex((h) => h > 0);
  return [i, 1];
}

function apply(s: S, i: number, n: number, who: string) {
  s.heaps[i] -= n;
  s.log.push(`${who === 'bot' ? 'J.A.R.V.I.S.' : `<@${who}>`}: ${i + 1}. yığından ${n}`);
}

const engine: GameEngine<S> = {
  type: 'nim', acceptsText: true,
  init(ctx) {
    const r = rng(ctx.seed);
    return { heaps: Array.from({ length: ctx.params.heaps }, () => 1 + Math.floor(r() * ctx.params.max)), p: ctx.players.length > 1 ? ctx.players.slice(0, 2) : [ctx.players[0], 'bot'], turn: 0, misere: ctx.params.misere, log: [] };
  },
  render: (s) => ({ embeds: [embed().title(`🪨 Nim${s.misere ? ' (son alan kaybeder)' : ''}`)
    .desc(s.heaps.map((h, i) => `**${i + 1}.** ${'🔹'.repeat(Math.min(h, 20))} (${h})`).join('\n') + `\n\nSıra: ${s.p[s.turn] === 'bot' ? 'J.A.R.V.I.S.' : `<@${s.p[s.turn]}>`}`)
    .field('Son hamleler', s.log.slice(-5).join('\n') || '—').footer('Yazın: <yığın> <adet>  örn. 2 3').build()] }),
  onAction(s, a) {
    if (a.value === '__init') return { state: s, rerender: false };
    if (a.kind !== 'text' || a.userId !== s.p[s.turn]) return { state: s, ignore: true };
    const m = a.value.match(/^(\d+)\s+(\d+)$/);
    if (!m) return { state: s, ignore: true };
    const i = Number(m[1]) - 1, n = Number(m[2]);
    if (!(i >= 0 && i < s.heaps.length && n >= 1 && n <= s.heaps[i])) return { state: s, notice: 'Geçersiz hamle.', rerender: false };
    const end = (last: string) => {
      const other = s.p.find((u) => u !== last)!;
      const winner = s.misere ? other : last;
      return { state: s, finished: { winners: [winner], losers: s.p.filter((u) => u !== winner) } };
    };
    apply(s, i, n, a.userId);
    if (s.heaps.every((h) => h === 0)) return end(a.userId);
    s.turn = 1 - s.turn;
    if (s.p[s.turn] === 'bot') {
      const [bi, bn] = botMove(s);
      apply(s, bi, Math.max(1, bn), 'bot');
      if (s.heaps.every((h) => h === 0)) return end('bot');
      s.turn = 1 - s.turn;
    }
    return { state: s };
  },
};
export default engine;
