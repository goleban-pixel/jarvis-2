/**
 * DOĞAL DİL → KOMUT ÇEVİRİCİ
 * 1) Ucuz ön eleme: ters dizinle en olası ~12 komut (1000 komutun hepsini LLM'e göndermeyiz).
 * 2) Hızlı LLM'e yalnızca bu adaylar "araç" olarak verilir; model birini seçer + argümanları doldurur.
 * 3) Model "sohbet" aracını seçerse → null (J.A.R.V.I.S. sohbetine düşer).
 * Güvenlik: Seçilen komut yine dispatcher'daki izin kontrolünden geçer; NL yetki YÜKSELTMEZ.
 */
import { aiEnabled, llm, type ToolDecl } from '../ai/llm/provider.js';
import { config } from '../config.js';
import { child } from '../core/logger.js';
import { norm } from '../core/util.js';
import type { Message } from '../tebhos/types.js';
import { registry } from './registry.js';
import type { ArgSpec, CommandMeta } from './types.js';

const log = child('nl');

// Yalnızca açık komut niyeti varsa ekstra LLM çağrısı yapılır; diğer her şey doğrudan sohbete gider (daha hızlı)
const ACTION_HINT = /(sustur|susturmay[ıi] kald[ıi]r|yasakla|banla|\bban\b|\bat\b|\bkov|kick|temizle|mesaj(lar[ıi])? sil|kilitle|kilidi a[çc]|yava[şs] ?mod|rol ver|rol al|log kanal|kay[ıi]t defteri|kay[ıi]t kanal|oyun (ba[şs]lat|a[çc])|oynayal[ıi]m|transfer|para g[öo]nder|baskın koruma|link engel|beyaz liste|k[üu]f[üu]r engel|sese gel|sesli (kanala|sohbete|odaya) gel|sesten [çc][ıi]k|sesli kanaldan [çc][ıi]k)/i;

const jsonType = (a: ArgSpec) =>
  a.type === 'number' ? { type: 'number' }
    : a.type === 'duration' ? { type: 'string', description: `${a.description}. Biçim: "10dk", "2s", "1g"` }
      : a.type === 'user' ? { type: 'string', description: `${a.description}. Kullanıcı ID'si (mesajdaki etiketlerden)` }
        : a.choices ? { type: 'string', enum: a.choices } : { type: 'string', description: a.description };

export function toTool(m: CommandMeta): ToolDecl {
  const props: Record<string, unknown> = {};
  for (const a of m.args ?? []) props[a.name] = { ...jsonType(a), description: (jsonType(a) as any).description ?? a.description };
  return {
    name: 'cmd_' + norm(m.name).replace(/[^a-z0-9_]/g, '_'),
    description: `[${m.category}] ${m.description}`,
    parameters: { type: 'object', properties: props, required: (m.args ?? []).filter((a) => a.required).map((a) => a.name) },
  };
}

export async function routeNaturalLanguage(msg: Message, text: string): Promise<{ meta: CommandMeta; args: Record<string, unknown> } | null> {
  if (!aiEnabled() || !ACTION_HINT.test(text)) return null;
  const candidates = registry.search(text, 12).filter((m) => m.source?.kind === 'module' || (m.args?.length ?? 0) > 0);
  if (!candidates.length) return null;

  const tools = candidates.map(toTool);
  const byTool = new Map(tools.map((t, i) => [t.name, candidates[i]]));
  tools.push({ name: 'sohbet', description: 'Kullanıcı bir komut istemiyor; soru soruyor veya sohbet ediyor.', parameters: { type: 'object', properties: {} } });

  const mentions = msg.mentions.length ? `Mesajdaki etiketli kullanıcı ID'leri (sırayla): ${msg.mentions.join(', ')}.` : 'Mesajda etiket yok.';
  const reply = msg.replyToId ? ' Mesaj başka bir mesaja yanıt; "bu/şu kişi" o mesajın yazarı olabilir.' : '';
  const t = Date.now();
  const r = await llm().chat({
    model: config.GEMINI_FAST_MODEL,
    system: `Sen bir TEBHOS sunucu botunun komut yönlendiricisisin. Kullanıcının isteğine en uygun aracı seç ve argümanları doldur. ` +
      `"şu arkadaş", "bu kişi" gibi ifadeler etiketli kullanıcıyı gösterir. Emin değilsen veya sohbetse "sohbet" aracını seç. ${mentions}${reply}`,
    history: [{ role: 'user', parts: [{ text }] }],
    tools,
    forceTool: true,
    temperature: 0,
  });
  const call = r.toolCalls[0];
  log.debug({ ms: Date.now() - t, call: call?.name }, 'NL karar');
  if (!call || call.name === 'sohbet') return null;
  const meta = byTool.get(call.name);
  if (!meta) return null;
  return { meta, args: call.args };
}
