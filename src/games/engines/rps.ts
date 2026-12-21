import { btn, embed } from '../../tebhos/embed.js';
import type { GameEngine } from '../types.js';

const MOVES: Record<string, { e: string; beats: string[] }> = {
  tas: { e: '🪨', beats: ['makas', 'kertenkele'] }, kagit: { e: '📄', beats: ['tas', 'spock'] }, makas: { e: '✂️', beats: ['kagit', 'kertenkele'] },
  kertenkele: { e: '🦎', beats: ['spock', 'kagit'] }, spock: { e: '🖖', beats: ['makas', 'tas'] },
};
interface S { p: string[]; picks: Record<string, string>; score: Record<string, number>; need: number; log: string[]; mode: string }

const engine: GameEngine<S> = {
  type: 'rps',
  init: (ctx) => ({ p: ctx.players.length > 1 ? ctx.players.slice(0, 2) : [ctx.players[0], 'bot'], picks: {}, score: {}, need: Math.ceil(ctx.params.bestOf / 2), log: [], mode: ctx.params.mode }),
  render(s) {
    const moves = Object.keys(MOVES).filter((m) => s.mode === 'spock' || !['kertenkele', 'spock'].includes(m));
    const sc = s.p.map((u) => `${u === 'bot' ? 'J.A.R.V.I.S.' : `<@${u}>`}: ${s.score[u] ?? 0}`).join(' — ');
    const waiting = s.p.filter((u) => u !== 'bot' && !s.picks[u]).map((u) => `<@${u}>`).join(', ');
    return { embeds: [embed().title('✊ Taş Kağıt Makas').desc(`${sc}\nİlk ${s.need} galibiyet kazanır.\nBekleniyor: ${waiting || '—'}`).field('Eller', s.log.slice(-5).join('\n') || '—').build()],
      components: [moves.map((m) => btn(m, m, 'primary', MOVES[m].e))] };
  },
  onAction(s, a) {
    if (a.value === '__init') return { state: s, rerender: false };
    if (!s.p.includes(a.userId) || !MOVES[a.value] || s.picks[a.userId]) return { state: s, ignore: true };
    s.picks[a.userId] = a.value;
    if (s.p.includes('bot')) { const opts = Object.keys(MOVES).filter((m) => s.mode === 'spock' || !['kertenkele', 'spock'].includes(m)); s.picks.bot = opts[Math.floor(Math.random() * opts.length)]; }
    if (!s.p.every((u) => s.picks[u])) return { state: s };
    const [x, y] = s.p, px = s.picks[x], py = s.picks[y];
    const w = px === py ? null : MOVES[px].beats.includes(py) ? x : y;
    if (w) s.score[w] = (s.score[w] ?? 0) + 1;
    s.log.push(`${MOVES[px].e} vs ${MOVES[py].e} → ${w ? (w === 'bot' ? 'J.A.R.V.I.S.' : `<@${w}>`) : 'berabere'}`);
    s.picks = {};
    if (w && s.score[w] >= s.need) return { state: s, finished: { winners: [w], losers: s.p.filter((u) => u !== w) } };
    return { state: s };
  },
};
export default engine;
