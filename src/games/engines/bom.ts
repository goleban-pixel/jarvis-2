/** BOM: sırayla sayılır; N'in katı (veya N rakamını içeren) sayıda "bom" denir. Hata yapan elenir. */
import { embed } from '../../tebhos/embed.js';
import type { GameEngine } from '../types.js';

interface S { n: number; cur: number; target: number; strict: boolean; alive: string[]; turn: number; log: string[] }
const isBom = (s: S, x: number) => x % s.n === 0 || (s.strict && String(x).includes(String(s.n)));

const engine: GameEngine<S> = {
  type: 'bom', acceptsText: true, idleMs: 10 * 6e4,
  init: (ctx) => ({ n: ctx.params.n, cur: 1, target: ctx.params.target, strict: ctx.params.strict, alive: [...ctx.players], turn: 0, log: [] }),
  render: (s) => ({ embeds: [embed().title(`💣 BOM (${s.n}${s.strict ? ` · içinde ${s.n} geçen de` : ''})`)
    .desc(`Sıradaki sayı: **?** · Hedef: ${s.target}\nSıra: <@${s.alive[s.turn]}>\nKalan: ${s.alive.map((u) => `<@${u}>`).join(', ')}`)
    .field('Son', s.log.slice(-5).join('\n') || '—').footer('Sayıyı ya da "bom" yazın').build()] }),
  onAction(s, a) {
    if (a.value === '__init') return { state: s, rerender: false };
    if (a.kind !== 'text' || a.userId !== s.alive[s.turn]) return { state: s, ignore: true };
    const v = a.value.trim().toLocaleLowerCase('tr-TR');
    if (v !== 'bom' && !/^\d+$/.test(v)) return { state: s, ignore: true };
    const right = isBom(s, s.cur) ? 'bom' : String(s.cur);
    if (v !== right) {
      s.log.push(`❌ <@${a.userId}> "${v}" dedi, doğrusu "${right}" → elendi`);
      s.alive.splice(s.turn, 1);
      if (s.turn >= s.alive.length) s.turn = 0;
      if (s.alive.length <= 1) return { state: s, finished: { winners: s.alive, summary: `${s.cur}. sayıda bitti.` } };
    } else {
      s.log.push(`✅ <@${a.userId}>: ${v}`);
      s.turn = (s.turn + 1) % s.alive.length;
    }
    s.cur++;
    if (s.cur > s.target) return { state: s, finished: { winners: s.alive, summary: `🎯 ${s.target}'e hatasız ulaşıldı!` } };
    return { state: s };
  },
};
export default engine;
