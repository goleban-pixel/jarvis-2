import { pick, rng } from '../../core/util.js';
import { embed } from '../../tebhos/embed.js';
import type { GameEngine } from '../types.js';

interface S { qs: { t: string; a: number }[]; i: number; scores: Record<string, number>; askedAt: number; last?: string }

function make(op: string, lvl: number, r: () => number) {
  const max = [0, 10, 50, 200, 1000][lvl];
  const n = () => 1 + Math.floor(r() * max);
  const o = op === 'karisik' ? pick(['toplama', 'cikarma', 'carpma', 'bolme'], r) : op;
  const a = n(), b = n();
  switch (o) {
    case 'toplama': return { t: `${a} + ${b}`, a: a + b };
    case 'cikarma': return { t: `${Math.max(a, b)} − ${Math.min(a, b)}`, a: Math.abs(a - b) };
    case 'carpma': { const x = 1 + Math.floor(r() * Math.max(10, max / 10)); return { t: `${a} × ${x}`, a: a * x }; }
    default: { const x = 1 + Math.floor(r() * Math.max(9, max / 20)); return { t: `${a * x} ÷ ${x}`, a }; }
  }
}

const engine: GameEngine<S> = {
  type: 'mathrace', acceptsText: true, idleMs: 5 * 6e4,
  init(ctx) {
    const r = rng(ctx.seed);
    return { qs: Array.from({ length: ctx.params.rounds }, () => make(ctx.params.op, ctx.params.lvl, r)), i: 0, scores: {}, askedAt: Date.now() };
  },
  render: (s) => ({ embeds: [embed().title(`➗ Matematik Yarışı ${Math.min(s.i + 1, s.qs.length)}/${s.qs.length}`)
    .desc(s.qs[s.i] ? `# ${s.qs[s.i].t} = ?` : 'Bitti').field('Skor', Object.entries(s.scores).sort((a, b) => b[1] - a[1]).map(([u, p]) => `<@${u}>: ${p}`).join(' · ') || '—')
    .footer(s.last ?? 'Hızlı olan kazanır').build()] }),
  onAction(s, a) {
    if (a.value === '__init') { s.askedAt = Date.now(); return { state: s, rerender: false }; }
    if (a.kind !== 'text' || Number(a.value.replace(',', '.')) !== s.qs[s.i].a) return { state: s, ignore: true };
    const secs = (Date.now() - s.askedAt) / 1000;
    const pts = Math.max(3, Math.round(15 - secs));
    s.scores[a.userId] = (s.scores[a.userId] ?? 0) + pts;
    s.last = `⚡ <@${a.userId}> ${secs.toFixed(1)} sn'de bildi (+${pts})`;
    s.i++; s.askedAt = Date.now();
    if (s.i >= s.qs.length) {
      const top = Math.max(...Object.values(s.scores));
      return { state: s, finished: { winners: Object.keys(s.scores).filter((u) => s.scores[u] === top), points: s.scores } };
    }
    return { state: s };
  },
};
export default engine;
