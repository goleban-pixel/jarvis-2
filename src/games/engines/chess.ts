import { Chess } from 'chess.js';
import { embed } from '../../tebhos/embed.js';
import type { GameEngine } from '../types.js';

interface S { fen: string; p: [string, string]; history: string[] }
const PIECES: Record<string, string> = { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘', P: '♙', k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };

function board(fen: string) {
  const rows = fen.split(' ')[0].split('/');
  const lines = rows.map((r, i) => `${8 - i} ` + [...r].map((c) => (/\d/.test(c) ? '·'.repeat(Number(c)) : PIECES[c])).join('').split('').join(' '));
  return '```\n' + lines.join('\n') + '\n  a b c d e f g h\n```';
}

const engine: GameEngine<S> = {
  type: 'chess', acceptsText: true, idleMs: 60 * 6e4,
  init(ctx) {
    const c = new Chess();
    const hist: string[] = [];
    for (const m of String(ctx.params.moves ?? '').split(' ').filter(Boolean)) { c.move(m); hist.push(m); }
    return { fen: c.fen(), p: [ctx.players[0], ctx.players[1]], history: hist };
  },
  render(s) {
    const c = new Chess(s.fen);
    const turn = c.turn() === 'w' ? 0 : 1;
    return { embeds: [embed().title('♟️ Satranç').desc(`${board(s.fen)}\nSıra: ${turn ? '⚫ Siyah' : '⚪ Beyaz'} <@${s.p[turn]}>${c.inCheck() ? ' — **ŞAH!**' : ''}`)
      .field('Hamleler', s.history.slice(-12).join(' ') || '—').footer('Hamle yazın: e4, Nf3, exd5, O-O, e8=Q').build()] };
  },
  onAction(s, a) {
    if (a.value === '__init') return { state: s, rerender: false };
    if (a.kind !== 'text') return { state: s, ignore: true };
    const c = new Chess(s.fen);
    const turn = c.turn() === 'w' ? 0 : 1;
    if (a.userId !== s.p[turn]) return { state: s, ignore: true };
    if (!/^[a-hKQRBNO0x=+#\-1-8]{2,8}$/.test(a.value)) return { state: s, ignore: true };
    try { const m = c.move(a.value.replace(/0/g, 'O')); s.history.push(m.san); } catch { return { state: s, notice: `Geçersiz hamle: \`${a.value}\``, rerender: false }; }
    s.fen = c.fen();
    if (c.isCheckmate()) return { state: s, finished: { winners: [a.userId], losers: [s.p[1 - turn]], summary: '♚ Şah mat!' } };
    if (c.isDraw() || c.isStalemate()) return { state: s, finished: { winners: [], summary: '🤝 Berabere' } };
    return { state: s };
  },
};
export default engine;
