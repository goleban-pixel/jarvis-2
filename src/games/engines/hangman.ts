import { pick, rng } from '../../core/util.js';
import { embed } from '../../tebhos/embed.js';
import { WORDS } from '../data.js';
import type { GameEngine } from '../types.js';

interface S { word: string; guessed: string[]; wrong: string[]; lives: number; max: number; scores: Record<string, number> }
const GALLOWS = ['😀', '😐', '😟', '😨', '😰', '😱', '🥶', '💀', '☠️'];
const lower = (s: string) => s.toLocaleLowerCase('tr-TR');

const engine: GameEngine<S> = {
  type: 'hangman', acceptsText: true,
  init: (ctx) => ({ word: lower(pick(WORDS[ctx.params.theme] ?? WORDS.karisik, rng(ctx.seed))), guessed: [], wrong: [], lives: ctx.params.lives, max: ctx.params.lives, scores: {} }),
  render(s) {
    const masked = [...s.word].map((c) => (s.guessed.includes(c) ? c.toLocaleUpperCase('tr-TR') : '＿')).join(' ');
    const face = GALLOWS[Math.min(GALLOWS.length - 1, Math.round(((s.max - s.lives) / s.max) * (GALLOWS.length - 1)))];
    return { embeds: [embed().title(`${face} Adam Asmaca`).desc(`\`${masked}\`\n\n❤️ ${'■'.repeat(s.lives)}${'□'.repeat(s.max - s.lives)}`)
      .field('Yanlışlar', s.wrong.join(' ') || '—').footer('Bir harf ya da tüm kelimeyi yazın').build()] };
  },
  onAction(s, a) {
    if (a.value === '__init' || a.kind !== 'text') return { state: s, ignore: a.value !== '__init', rerender: false };
    const g = lower(a.value);
    if (!/^\p{L}+$/u.test(g) || (g.length > 1 && g.length !== s.word.length)) return { state: s, ignore: true };
    if (g.length > 1) {
      if (g === s.word) { s.guessed.push(...s.word); s.scores[a.userId] = (s.scores[a.userId] ?? 0) + 20; return { state: s, finished: { winners: [a.userId], summary: `Kelime: **${s.word}**`, points: s.scores } }; }
      s.lives--; s.wrong.push(g);
    } else {
      if (s.guessed.includes(g) || s.wrong.includes(g)) return { state: s, notice: `“${g}” zaten denendi.`, rerender: false };
      if (s.word.includes(g)) { s.guessed.push(g); s.scores[a.userId] = (s.scores[a.userId] ?? 0) + 2; } else { s.wrong.push(g); s.lives--; }
    }
    if ([...s.word].every((c) => s.guessed.includes(c))) {
      const top = Object.entries(s.scores).sort((x, y) => y[1] - x[1])[0];
      return { state: s, finished: { winners: top ? [top[0]] : [], summary: `Kelime: **${s.word}**`, points: s.scores } };
    }
    if (s.lives <= 0) return { state: s, finished: { winners: [], summary: `☠️ Kaybettiniz. Kelime: **${s.word}**` } };
    return { state: s };
  },
};
export default engine;
