import { rng } from '../../core/util.js';
import { embed } from '../../tebhos/embed.js';
import type { GameEngine } from '../types.js';

interface S { n: number; lo: number; hi: number; tries: number; max: number; log: string[] }

const engine: GameEngine<S> = {
  type: 'numberguess', acceptsText: true,
  init: (ctx) => ({ n: 1 + Math.floor(rng(ctx.seed)() * ctx.params.max), lo: 1, hi: ctx.params.max, tries: 0, max: ctx.params.tries, log: [] }),
  render: (s) => ({ embeds: [embed().title('🔢 Sayı Tahmini').desc(`Aralık: **${s.lo} – ${s.hi}**\nDeneme: ${s.tries}${s.max ? `/${s.max}` : ''}`)
    .field('Son tahminler', s.log.slice(-6).join('\n') || '—').build()] }),
  onAction(s, a) {
    if (a.value === '__init') return { state: s, rerender: false };
    const g = Number(a.value);
    if (a.kind !== 'text' || !Number.isInteger(g)) return { state: s, ignore: true };
    s.tries++;
    if (g === s.n) return { state: s, finished: { winners: [a.userId], summary: `Sayı **${s.n}** idi · ${s.tries} denemede`, points: { [a.userId]: Math.max(5, 50 - s.tries * 3) } } };
    if (g < s.n) { s.lo = Math.max(s.lo, g + 1); s.log.push(`<@${a.userId}> ${g} → ⬆️ daha büyük`); }
    else { s.hi = Math.min(s.hi, g - 1); s.log.push(`<@${a.userId}> ${g} → ⬇️ daha küçük`); }
    if (s.max && s.tries >= s.max) return { state: s, finished: { winners: [], summary: `Haklar bitti. Sayı **${s.n}** idi.` } };
    return { state: s };
  },
};
export default engine;
