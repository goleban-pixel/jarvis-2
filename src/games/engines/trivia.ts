import { aiEnabled, llm } from '../../ai/llm/provider.js';
import { config } from '../../config.js';
import { rng, shuffle } from '../../core/util.js';
import { btn, embed } from '../../tebhos/embed.js';
import { TRIVIA, type TQ } from '../data.js';
import type { GameEngine } from '../types.js';

interface S { qs: TQ[]; i: number; scores: Record<string, number>; answered: string[]; last?: string }
const L = ['A', 'B', 'C', 'D'];

async function aiQuestions(cat: string, diff: string, n: number): Promise<TQ[]> {
  const r = await llm().raw().models.generateContent({
    model: config.GEMINI_FAST_MODEL,
    contents: [{ role: 'user', parts: [{ text: `"${cat}" kategorisinde, "${diff}" zorlukta, ${n} adet ÖZGÜN, doğruluğu kesin Türkçe çoktan seçmeli soru üret. Her soruda 4 şık, tek doğru.` }] }],
    config: {
      temperature: 1,
      responseMimeType: 'application/json',
      responseJsonSchema: { type: 'array', items: { type: 'object', properties: { q: { type: 'string' }, a: { type: 'array', items: { type: 'string' } }, c: { type: 'integer' } }, required: ['q', 'a', 'c'] } },
    },
  });
  const arr = JSON.parse(r.text ?? '[]') as { q: string; a: string[]; c: number }[];
  return arr.filter((x) => x.a?.length === 4 && x.c >= 0 && x.c < 4).map((x) => ({ ...x, cat, d: diff as TQ['d'] }));
}

const engine: GameEngine<S> = {
  type: 'trivia',
  idleMs: 10 * 6e4,
  async init(ctx) {
    const { cat, diff, rounds, src } = ctx.params;
    const r = rng(ctx.seed);
    let pool = TRIVIA.filter((q) => (cat === 'genel' || q.cat === cat) && q.d === diff);
    if (pool.length < rounds) pool = [...pool, ...TRIVIA.filter((q) => q.cat === cat || cat === 'genel')];
    let qs: TQ[] = shuffle([...new Set(pool)], r).slice(0, rounds);
    if ((src === 'ai' || qs.length < rounds) && aiEnabled()) {
      const extra = await aiQuestions(cat, diff, rounds - (src === 'ai' ? 0 : qs.length)).catch(() => []);
      qs = src === 'ai' && extra.length ? extra : [...qs, ...extra];
    }
    // şıkları karıştır (doğru indeksi koruyarak)
    qs = qs.slice(0, rounds).map((q) => { const order = shuffle([0, 1, 2, 3], r); return { ...q, a: order.map((o) => q.a[o]), c: order.indexOf(q.c) }; });
    return { qs, i: 0, scores: {}, answered: [] };
  },
  render(s) {
    const q = s.qs[s.i];
    const board = Object.entries(s.scores).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([u, p], i) => `${['🥇', '🥈', '🥉', '4.', '5.'][i]} <@${u}> — ${p}`).join('\n');
    if (!q) return { embeds: [embed().title('📊 Sonuçlar').desc(board || 'Kimse puan alamadı.').build()] };
    return {
      embeds: [embed().title(`❓ Soru ${s.i + 1}/${s.qs.length}`).desc(`**${q.q}**\n\n${q.a.map((x, i) => `**${L[i]})** ${x}`).join('\n')}`)
        .field('Skor', board || '—').footer(s.last ?? 'İlk doğru cevap 10 puan · Yanlış cevaplayan bu soruda tekrar deneyemez').build()],
      components: [q.a.map((_, i) => btn(String(i), L[i], 'primary'))],
    };
  },
  onAction(s, a) {
    if (a.value === '__init') return { state: s, rerender: false };
    if (!s.qs.length) return { state: s, finished: { winners: [], summary: 'Soru bulunamadı.' } };
    const q = s.qs[s.i];
    const pickIdx = a.kind === 'text' ? L.indexOf(a.value.toUpperCase()) : Number(a.value);
    if (pickIdx < 0 || pickIdx > 3) return { state: s, ignore: true };
    if (s.answered.includes(a.userId)) return { state: s, ignore: true };
    if (pickIdx !== q.c) { s.answered.push(a.userId); s.last = `❌ <@${a.userId}> yanlış.`; return { state: s }; }
    s.scores[a.userId] = (s.scores[a.userId] ?? 0) + 10;
    s.last = `✅ <@${a.userId}> bildi! Doğru: ${L[q.c]}) ${q.a[q.c]}`;
    s.i++; s.answered = [];
    if (s.i >= s.qs.length) {
      const top = Math.max(...Object.values(s.scores));
      return { state: s, finished: { winners: Object.keys(s.scores).filter((u) => s.scores[u] === top), points: s.scores } };
    }
    return { state: s };
  },
  acceptsText: true,
};
export default engine;
