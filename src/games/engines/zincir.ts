/** KELİME ZİNCİRİ: her kelime öncekinin son harf(ler)iyle başlar; tekrar yok; can biter elenirsin. */
import { embed } from '../../tebhos/embed.js';
import type { GameEngine } from '../types.js';

interface S { words: string[]; alive: string[]; lives: Record<string, number>; turn: number; minLen: number; tail: number; log: string[] }
const low = (x: string) => x.toLocaleLowerCase('tr-TR');

const engine: GameEngine<S> = {
  type: 'zincir', acceptsText: true, idleMs: 10 * 6e4,
  init: (ctx) => ({ words: [], alive: [...ctx.players], lives: Object.fromEntries(ctx.players.map((p) => [p, ctx.params.lives])), turn: 0, minLen: ctx.params.minLen, tail: ctx.params.tail, log: [] }),
  render(s) {
    const last = s.words.at(-1);
    return { embeds: [embed().title('🔗 Kelime Zinciri').desc(`${last ? `Son kelime: **${last.toLocaleUpperCase('tr-TR')}** → **${last.slice(-s.tail).toLocaleUpperCase('tr-TR')}…** ile başlayın` : 'İlk kelimeyi yazın!'}\nSıra: <@${s.alive[s.turn]}>`)
      .field('Canlar', s.alive.map((u) => `<@${u}> ${'❤️'.repeat(s.lives[u])}`).join('\n')).field('Zincir', s.words.slice(-8).join(' → ') || '—')
      .footer(`En az ${s.minLen} harf · tekrar yok`).build()] };
  },
  onAction(s, a) {
    if (a.value === '__init') return { state: s, rerender: false };
    if (a.kind !== 'text' || a.userId !== s.alive[s.turn]) return { state: s, ignore: true };
    const w = low(a.value.trim());
    if (!/^\p{L}+$/u.test(w)) return { state: s, ignore: true };
    const last = s.words.at(-1);
    const err = w.length < s.minLen ? `en az ${s.minLen} harf` : s.words.includes(w) ? 'tekrar' : last && !w.startsWith(last.slice(-s.tail)) ? `"${last.slice(-s.tail)}" ile başlamalı` : null;
    if (err) {
      s.lives[a.userId]--;
      s.log.push(`❌ <@${a.userId}>: ${w} (${err})`);
      if (s.lives[a.userId] <= 0) {
        s.alive.splice(s.turn, 1);
        if (s.turn >= s.alive.length) s.turn = 0;
        if (s.alive.length <= 1) return { state: s, finished: { winners: s.alive, summary: `Zincir uzunluğu: ${s.words.length}` } };
        return { state: s, notice: `💀 <@${a.userId}> elendi.` };
      }
      return { state: s, notice: `❌ ${err} — kalan can: ${s.lives[a.userId]}`, rerender: true };
    }
    s.words.push(w);
    s.turn = (s.turn + 1) % s.alive.length;
    return { state: s };
  },
};
export default engine;
