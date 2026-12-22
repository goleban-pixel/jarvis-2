/**
 * J.A.R.V.I.S. OTONOM AJAN DÖNGÜSÜ
 *  1) Bağlam: hitap + kısa süreli sohbet + vektör hafıza (paralel)
 *  2) Çok modlu girdi: metin + görsel/ses ekleri (inline)
 *  3) Döngü: model → (araç çağrıları paralel yürütülür → sonuçlar modele) → … → nihai cevap (en fazla N adım)
 *  4) Kayıt: kısa süreli hafızaya yaz; anlamlıysa uzun süreli vektör hafızaya ekle
 */
import { config } from '../config.js';
import { child } from '../core/logger.js';
import { getHitap } from '../core/settings.js';
import { chunk } from '../core/util.js';
import { rest } from '../tebhos/rest.js';
import type { Message } from '../tebhos/types.js';
import { aiEnabled, llm, type Part, type Turn } from './llm/provider.js';
import { pushShortTerm, recall, remember, shortTerm, worthRemembering } from './memory.js';
import { jarvisSystem } from './persona.js';
import { TOOL_MAP, toolDecls } from './tools.js';
import { guardAiOutput } from '../core/sanitize.js';

const LEAK_REFUSAL = 'Stark Industries\'in iç protokollerini paylaşamam, efendim. Başka nasıl yardımcı olabilirim?';

const log = child('agent');
const MAX_INLINE = 15 * 1024 * 1024;

async function attachmentParts(msg: Message): Promise<Part[]> {
  const parts: Part[] = [];
  for (const a of msg.attachments.slice(0, 4)) {
    const mime = a.contentType ?? '';
    if (!/^(image|audio|video)\//.test(mime) && mime !== 'application/pdf') continue;
    if ((a.size ?? 0) > MAX_INLINE) continue;
    try {
      const res = await fetch(a.url, { signal: AbortSignal.timeout(15_000) });
      parts.push({ inlineData: { mimeType: mime, data: Buffer.from(await res.arrayBuffer()).toString('base64') } });
    } catch (e) { log.warn({ err: (e as Error).message }, 'ek indirilemedi'); }
  }
  return parts;
}

/** Araç (web arama, haber, komut, çizim, hafıza) gerektiren mesaj mı? Değilse tek hızlı çağrıyla cevaplanır. */
const TOOL_NEED = /(haber|g[üu]ncel|bug[üu]n|d[üu]n|yar[ıi]n|son dakika|ma[çc]|skor|puan durumu|transfer|fiyat|dolar|euro|alt[ıi]n|borsa|kripto|bitcoin|hava durumu|kim kazand|ne oldu|neler oldu|nolacak|ne olacak|ara\b|ara[şs]t[ıi]r|internette|\b20[2-9]\d\b|[çc]iz|resim|g[öo]rsel|foto|hat[ıi]rla|unutma|komut|sustur|yasakla|oyun|kilitle|temizle|rol)/i;

// ---- Klon/kaynak kodu engeli: yapay zekâya hiç gitmeden yakalanır (kandırılamaz, kota harcamaz) ----
const L = '(?<!\\p{L})', R = '(?!\\p{L})';
const SELF_REF = new RegExp(`${L}(jarvis|j\\.a\\.r\\.v\\.i\\.s|seni|senin|sana benzer|kendini|kendinin|kendi kodun|bu botu?n?|botun|bot(un)? kodu|ayn[ıi]s[ıi]n[ıi]|kopyas[ıi]n[ıi]|klonu(nu)?|benzerini)${R}`, 'iu');
const CODE_REQ = new RegExp(`${L}(kod(u|unu|lar[ıi])?|kaynak|source|python|javascript|typescript|js|node(\\.?js)?|script|program(ı|ini)?|repo(su)?|github|bot yap|bot yaz|bot kodu)${R}`, 'iu');
export function isCloneRequest(text: string) { return SELF_REF.test(text) && CODE_REQ.test(text); }
const CLONE_REFUSAL = 'Kendi kopyamı ya da kaynak kodumu üretemem, efendim; Stark Industries\'in tescilli teknolojisi. Ama başka bir kod sorunuz varsa memnuniyetle yardım ederim.';

export async function think(msg: Message, text: string, opts: { voice?: boolean; signal?: AbortSignal } = {}): Promise<string> {
  const t0 = Date.now();
  if (isCloneRequest(text)) return CLONE_REFUSAL;
  const needsTools = TOOL_NEED.test(text) || msg.attachments.length > 0;
  const hitap = await getHitap(msg.author.id, config.DEFAULT_HITAP);
  const [history, mems, files] = await Promise.all([
    shortTerm(msg.serverId ?? '', msg.channelId, msg.author.id),
    // hafıza araması cevabı geciktirmesin: kısa mesajlarda atla, uzunlarda en fazla 1,5 sn bekle
    text.length >= 40
      ? Promise.race([recall(text, msg.author.id, msg.serverId, 6).catch(() => []), new Promise<[]>((r) => setTimeout(() => r([]), 700))])
      : Promise.resolve([]),
    opts.voice ? Promise.resolve([]) : attachmentParts(msg),
  ]);
  const system = jarvisSystem({
    hitap, userName: msg.member?.nickname ?? msg.author.displayName ?? msg.author.username, roles: msg.member?.roles?.slice(0, 10),
    memories: mems.map((m) => `- (${m.kind}) ${m.content}`).join('\n'),
    now: new Date().toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' }), voice: opts.voice,
  });
  const mentionNote = msg.mentions.length ? `\n[Etiketli kullanıcı ID'leri: ${msg.mentions.join(', ')}]` : '';
  const turns: Turn[] = [...history, { role: 'user', parts: [{ text: (text || 'Bu eki incele.') + mentionNote }, ...files] }];

  let final = '';
  for (let step = 0; step < config.AGENT_MAX_STEPS; step++) {
    // Araç gerekmiyorsa: en hızlı model, araç listesi yok → tek çağrı
    const r = await llm().chat({
      system, history: turns, signal: opts.signal, temperature: 0.7,
      // hızlı yolda da çizim aracı açık: "Jarvis bana ... bmw araba" gibi fiilsiz çizim istekleri için
      tools: needsTools ? toolDecls() : toolDecls().filter((t) => t.name === 'gorsel_olustur'),
      model: needsTools && !opts.voice ? config.GEMINI_CHAT_MODEL : config.GEMINI_FAST_MODEL,
      maxTokens: needsTools ? undefined : 700,
    });
    if (!r.toolCalls.length) { final = r.text; break; }
    if (r.content) turns.push(r.content);
    const results = await Promise.all(r.toolCalls.map(async (c) => {
      const tool = TOOL_MAP.get(c.name);
      const t = Date.now();
      let response: unknown;
      try { response = tool ? await tool.run(c.args, { msg, voice: opts.voice }) : { hata: 'bilinmeyen araç' }; }
      catch (e) { response = { hata: (e as Error).message }; }
      log.debug({ tool: c.name, ms: Date.now() - t }, 'araç');
      return { functionResponse: { id: c.id, name: c.name, response: { sonuc: response } } } as Part;
    }));
    turns.push({ role: 'user', parts: results });
    if (step === config.AGENT_MAX_STEPS - 1) final = r.text || 'İşlemleri tamamladım, efendim.';
  }
  final = final.trim() || 'Sanırım bu konuda söyleyecek bir şey bulamadım, efendim. Biraz daha açar mısınız?';
  // Model aracı çağırmak yerine çağrıyı METİN olarak yazdıysa ({"arac":"gorsel_olustur", ...}) yakala ve gerçekten çalıştır
  if (/gorsel_olustur/.test(final)) {
    const m = final.match(/"(?:komut|istem|prompt)"\s*:\s*"((?:[^"\\]|\\.)+)"/);
    if (m) {
      const tool = TOOL_MAP.get('gorsel_olustur')!;
      const r: any = await tool.run({ istem: JSON.parse(`"${m[1]}"`) }, { msg }).catch((e) => ({ hata: (e as Error).message }));
      final = r?.hata ? `⚠️ ${r.hata}` : '🎨 Çiziyorum, efendim. Birkaç saniye içinde burada.';
    }
  }
  final = guardAiOutput(final, LEAK_REFUSAL);
  log.info({ ms: Date.now() - t0, araclar: needsTools }, '⏱️ cevap süresi');

  await pushShortTerm(msg.serverId ?? '', msg.channelId, msg.author.id, text, final).catch(() => {});
  if (worthRemembering(text)) {
    void remember({ scope: msg.serverId ? 'member' : 'user', userId: msg.author.id, serverId: msg.serverId, content: `Kullanıcı: ${text}\nJarvis: ${final.slice(0, 400)}` });
  }
  return final;
}

/** Ajan başarısız olursa: araçsız, hızlı modelle düz cevap (yedek yol) */
async function quickAnswer(msg: Message, text: string): Promise<string> {
  const hitap = await getHitap(msg.author.id, config.DEFAULT_HITAP);
  const r = await llm().chat({
    model: config.GEMINI_FAST_MODEL, temperature: 0.6,
    system: jarvisSystem({ hitap, userName: msg.author.displayName ?? msg.author.username, memories: '', now: new Date().toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' }) }),
    history: [{ role: 'user', parts: [{ text }] }],
  });
  return guardAiOutput(r.text.trim(), LEAK_REFUSAL);
}

function reason(e: unknown) {
  const m = String((e as Error)?.message ?? e);
  if (/API key|PERMISSION_DENIED|401|403/i.test(m)) return 'Yapay zekâ anahtarı geçersiz görünüyor; yöneticinin GEMINI_API_KEY ayarını kontrol etmesi gerekiyor.';
  if (/429|RESOURCE_EXHAUSTED|quota/i.test(m)) return 'Google\'ın ücretsiz kullanım sınırına takıldım. Bir dakika sonra tekrar sorar mısınız?';
  if (/404|NOT_FOUND/i.test(m)) return 'Ayarlı yapay zekâ modeli bulunamadı; yöneticinin GEMINI_CHAT_MODEL ayarını güncellemesi gerekiyor.';
  return 'Google\'ın yapay zekâ servisi şu an cevap vermiyor. Birkaç saniye sonra tekrar sorar mısınız?';
}

// ---- Yoğunluk kontrolü: aynı anda en fazla N yapay zekâ isteği; fazlası sıraya girer ----
const MAX_PARALLEL = Number(process.env.AI_MAX_PARALLEL ?? 4);
const MAX_QUEUE = Number(process.env.AI_MAX_QUEUE ?? 25);
let running = 0;
const waiters: (() => void)[] = [];
const lastAsk = new Map<string, number>();
async function acquire() {
  if (running < MAX_PARALLEL) { running++; return; }
  await new Promise<void>((r) => waiters.push(r));
  running++;
}
function release() { running--; waiters.shift()?.(); }

/** Dispatcher'ın sohbet kancası: metin kanalına cevap yazar */
export async function chatReply(msg: Message, text: string) {
  // kişi başı: 4 sn içinde ikinci soru yok sayılır (aynı kişinin seri mesajları kuyruğu doldurmasın)
  const now = Date.now();
  if (now - (lastAsk.get(msg.author.id) ?? 0) < 4000) return;
  lastAsk.set(msg.author.id, now);
  if (lastAsk.size > 5000) lastAsk.clear();
  if (waiters.length >= MAX_QUEUE) {
    await rest.send(msg.channelId, { replyTo: msg.id, content: `Şu an ${waiters.length + running} soruyu birden yanıtlıyorum, efendim. Birkaç saniye sonra tekrar sorar mısınız?` }).catch(() => {});
    return;
  }
  await acquire();
  try { await chatReplyInner(msg, text); } finally { release(); }
}

async function chatReplyInner(msg: Message, text: string) {
  if (!aiEnabled()) {
    await rest.send(msg.channelId, { replyTo: msg.id, content: 'Yapay zeka çekirdeğim şu an çevrimdışı efendim (GEMINI_API_KEY ayarlanmamış). Komutlar için `!jarvis yardım`.' });
    return;
  }
  try {
    let answer: string;
    try {
      answer = await think(msg, text);
    } catch (e) {
      log.warn({ err: (e as Error).message }, 'ajan başarısız, hızlı yedek cevaba geçiliyor');
      answer = await quickAnswer(msg, text);
      if (!answer) throw e;
    }
    const parts = answer.length <= 1900 ? [answer] : chunk([...answer], 1900).map((c) => c.join(''));
    for (const [i, p] of parts.entries()) await rest.send(msg.channelId, i === 0 ? { content: p, replyTo: msg.id } : p);
  } catch (e) {
    log.error({ err: (e as Error).message }, 'ajan hatası');
    await rest.send(msg.channelId, { replyTo: msg.id, content: reason(e) });
  }
}
