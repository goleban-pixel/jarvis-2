import { rng, shuffle } from '../../core/util.js';
import { btn, embed } from '../../tebhos/embed.js';
import type { GameEngine } from '../types.js';

interface S { deck: string[]; player: string[]; dealer: string[]; done: boolean; soft17: boolean }
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUITS = ['♠', '♥', '♦', '♣'];

function value(h: string[]) {
  let v = 0, aces = 0;
  for (const c of h) { const r = c.slice(0, -1); if (r === 'A') { aces++; v += 11; } else v += ['J', 'Q', 'K'].includes(r) ? 10 : Number(r); }
  while (v > 21 && aces) { v -= 10; aces--; }
  return { v, soft: aces > 0 };
}

function dealerPlay(s: S) {
  for (;;) { const { v, soft } = value(s.dealer); if (v < 17 || (v === 17 && soft && s.soft17)) s.dealer.push(s.deck.pop()!); else break; }
}

function result(s: S, uid: string) {
  const p = value(s.player).v, d = value(s.dealer).v;
  if (p > 21) return { winners: ['bot'], losers: [uid], summary: `💥 Battınız (${p}).` };
  if (d > 21 || p > d) return { winners: [uid], summary: `Siz ${p} · Kurpiyer ${d}` };
  if (p === d) return { winners: [], summary: `🤝 Berabere (${p})` };
  return { winners: ['bot'], losers: [uid], summary: `Siz ${p} · Kurpiyer ${d}` };
}

const engine: GameEngine<S> = {
  type: 'blackjack',
  init(ctx) {
    const deck = shuffle(Array.from({ length: ctx.params.decks }, () => SUITS.flatMap((su) => RANKS.map((r) => r + su))).flat(), rng(ctx.seed));
    return { deck, player: [deck.pop()!, deck.pop()!], dealer: [deck.pop()!, deck.pop()!], done: false, soft17: ctx.params.soft17 };
  },
  render(s) {
    const d = s.done ? s.dealer.join(' ') + ` (${value(s.dealer).v})` : `${s.dealer[0]} 🂠`;
    return { embeds: [embed().title('🃏 Blackjack').field('Kurpiyer', d).field('Siz', `${s.player.join(' ')} (${value(s.player).v})`).build()],
      components: s.done ? [] : [[btn('hit', 'Kart çek', 'primary', '➕'), btn('stand', 'Dur', 'success', '✋'), ...(s.player.length === 2 ? [btn('double', 'İkiye katla', 'secondary', '✖️2')] : [])]] };
  },
  onAction(s, a, ctx) {
    if (a.value === '__init') {
      if (value(s.player).v === 21) { s.done = true; return { state: s, rerender: false }; }
      return { state: s, rerender: false };
    }
    if (a.userId !== ctx.players[0] || s.done) return { state: s, ignore: true };
    if (a.value === 'hit' || a.value === 'double') {
      s.player.push(s.deck.pop()!);
      if (value(s.player).v > 21) { s.done = true; return { state: s, finished: result(s, a.userId) }; }
      if (a.value === 'hit') return { state: s };
    }
    if (a.value === 'stand' || a.value === 'double') { dealerPlay(s); s.done = true; return { state: s, finished: result(s, a.userId) }; }
    return { state: s, ignore: true };
  },
};
export default engine;
