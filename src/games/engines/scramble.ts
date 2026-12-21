import { rng, shuffle } from '../../core/util.js';
import { embed } from '../../tebhos/embed.js';
import { WORDS } from '../data.js';
import type { GameEngine } from '../types.js';

interface S { words: string[]; shown: string[]; i: number; scores: Record<string, number>; last?: string }
const up = (s: string) => s.toLocaleUpperCase('tr-TR');

const engine: GameEngine<S> = {
  type: 'scramble', acceptsText: true, idleMs: 10 * 6e4,
  init(ctx) {
    const r = rng(ctx.seed);
    const words = shuffle(WORDS[ctx.params.theme] ?? WORDS.karisik, r).slice(0, ctx.params.rounds);
    const shown = words.map((w) => { let s = w; for (let k = 0; k < 10 && s === w; k++) s = shuffle([...w], r).join(''); return s; });
    return { words, shown, i: 0, scores: {} };
  },
  render(s) {
    const cur = s.shown[s.i];
    const board = Object.entries(s.scores).sort((a, b) => b[1] - a[1]).map(([u, p]) => `<@${u}>: ${p}`).join(' · ');
    return { embeds: [embed().title(`🔤 Karışık Kelime ${Math.min(s.i + 1, s.words.length)}/${s.words.length}`)
      .desc(cur ? `# ${up(cur).split('').join(' ')}\n${s.words[s.i].length} harf` : 'Bitti!').field('Skor', board || '—').footer(s.last ?? 'Cevabı yazın').build()] };
  },
  onAction(s, a) {
    if (a.value === '__init') return { state: s, rerender: false };
    if (a.kind !== 'text') return { state: s, ignore: true };
    if (a.value.toLocaleLowerCase('tr-TR') !== s.words[s.i]) return { state: s, ignore: true };
    s.scores[a.userId] = (s.scores[a.userId] ?? 0) + 10;
    s.last = `✅ <@${a.userId}> buldu: ${up(s.words[s.i])}`;
    s.i++;
    if (s.i >= s.words.length) {
      const top = Math.max(...Object.values(s.scores));
      return { state: s, finished: { winners: Object.keys(s.scores).filter((u) => s.scores[u] === top), points: s.scores } };
    }
    return { state: s };
  },
};
export default engine;
