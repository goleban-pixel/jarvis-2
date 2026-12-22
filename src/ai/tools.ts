/**
 * AJAN ARAÇLARI (Function Calling / Tool Use)
 * Her araç: JSON Schema tanımı + işleyici. Model aracı seçer, ajan döngüsü çalıştırır, sonucu modele geri verir.
 * GÜVENLİK: komut_calistir, isteyen kullanıcının KİMLİĞİ ve İZİNLERİYLE çalışır → model yetki yükseltemez.
 */
import { config } from '../config.js';
import { K, redis } from '../core/redis.js';
import { sha1, truncate } from '../core/util.js';
import { execute, parseArgs } from '../commands/dispatcher.js';
import { registry } from '../commands/registry.js';
import { enqueueImage } from '../image/queue.js';
import { getNews, NEWS_CATEGORIES } from '../news/news.js';
import { rest } from '../tebhos/rest.js';
import type { Message, MessagePayload } from '../tebhos/types.js';
import { llm, type ToolDecl } from './llm/provider.js';
import { recall, remember } from './memory.js';

export interface ToolCtx { msg: Message; voice?: boolean }
type ToolFn = (args: any, ctx: ToolCtx) => Promise<unknown>;

const payloadText = (p: MessagePayload | string) =>
  typeof p === 'string' ? p : [p.content, ...(p.embeds ?? []).map((e) => [e.title, e.description, ...(e.fields ?? []).map((f) => `${f.name}: ${f.value}`)].filter(Boolean).join(' | '))].filter(Boolean).join('\n');

export const TOOLS: (ToolDecl & { run: ToolFn })[] = [
  {
    name: 'web_ara',
    description: 'İnternette GÜNCEL bilgi arar (haber, sonuç, fiyat, kişi, olay). Kaynaklı özet döner.',
    parameters: { type: 'object', properties: { sorgu: { type: 'string' } }, required: ['sorgu'] },
    async run({ sorgu }) {
      const key = K.webCache(sha1(String(sorgu).toLowerCase()));
      const c = await redis.get(key);
      if (c) return JSON.parse(c);
      const r = await llm().groundedSearch(String(sorgu));
      await redis.set(key, JSON.stringify(r), 'EX', 600);
      return r;
    },
  },
  {
    name: 'haber_getir',
    description: `Son dakika haber başlıkları. Kategori: ${Object.keys(NEWS_CATEGORIES).join(', ')}. Veya serbest "konu".`,
    parameters: { type: 'object', properties: { kategori: { type: 'string', enum: Object.keys(NEWS_CATEGORIES) }, konu: { type: 'string' }, adet: { type: 'integer' } } },
    async run({ kategori, konu, adet }) { return getNews({ category: kategori, query: konu, limit: adet ?? 6 }); },
  },
  {
    name: 'hafiza_ara',
    description: 'Bu kullanıcı veya sunucu hakkında geçmişte konuşulanları/tercihleri getirir.',
    parameters: { type: 'object', properties: { sorgu: { type: 'string' } }, required: ['sorgu'] },
    async run({ sorgu }, ctx) { return recall(String(sorgu), ctx.msg.author.id, ctx.msg.serverId, 8); },
  },
  {
    name: 'hafiza_kaydet',
    description: 'Kullanıcının AÇIKÇA hatırlanmasını istediği bir bilgi/tercihi kalıcı kaydeder. kapsam: kisi (her yerde) | sunucu (bu sunucuya dair).',
    parameters: { type: 'object', properties: { bilgi: { type: 'string' }, kapsam: { type: 'string', enum: ['kisi', 'sunucu'] } }, required: ['bilgi'] },
    async run({ bilgi, kapsam }, ctx) {
      await remember({ scope: kapsam === 'sunucu' ? 'server' : 'user', userId: ctx.msg.author.id, serverId: ctx.msg.serverId, content: String(bilgi), kind: 'fact', importance: 4 });
      return { kaydedildi: true };
    },
  },
  {
    name: 'komut_ara',
    description: 'Botun 1000+ komutu arasında arama yapar (isim, açıklama, argümanlar).',
    parameters: { type: 'object', properties: { sorgu: { type: 'string' } }, required: ['sorgu'] },
    async run({ sorgu }) {
      return registry.search(String(sorgu), 8).map((m) => ({ ad: m.name, kategori: m.category, aciklama: m.description, argumanlar: (m.args ?? []).map((a) => `${a.name}${a.required ? '*' : ''}:${a.type}`) }));
    },
  },
  {
    name: 'komut_calistir',
    description: 'Bir bot komutunu kullanıcı adına çalıştırır. "argumanlar" komutun argüman adlarıyla doldurulmuş nesnedir (komut_ara ile öğren). Kullanıcı kimlikleri için etiket ID\'lerini kullan.',
    parameters: { type: 'object', properties: { komut: { type: 'string' }, argumanlar: { type: 'object' } }, required: ['komut'] },
    async run({ komut, argumanlar }, ctx) {
      const meta = registry.resolve(String(komut));
      if (!meta) return { hata: 'Böyle bir komut yok. Önce komut_ara kullan.' };
      if (meta.confirm) return { hata: 'Bu komut yıkıcı; kullanıcıdan doğrudan komutla çalıştırmasını iste.', ornek: `${config.BOT_PREFIXES[0]} ${meta.name} ...` };
      let parsed;
      try { parsed = parseArgs(meta.args, argumanlar ?? {}); } catch (e) { return { hata: (e as Error).message }; }
      const out: string[] = [];
      const reply = async (p: MessagePayload | string) => { out.push(payloadText(p)); return rest.send(ctx.msg.channelId, typeof p === 'string' ? { content: p } : p); };
      const ok = await execute(meta, { message: ctx.msg, serverId: ctx.msg.serverId, channelId: ctx.msg.channelId, author: ctx.msg.author, member: ctx.msg.member, via: 'agent', reply }, parsed);
      return { basarili: ok, cikti: truncate(out.join('\n'), 1500), not: 'Çıktı kanala zaten gönderildi; tekrar etme, kısaca yorumla.' };
    },
  },
  {
    name: 'gorsel_olustur',
    description: 'Kullanıcı bir resim/görsel/fotoğraf istediğinde (çiz demese bile, ör. "bana gece çekilmiş bir bmw") HEMEN bu aracı çağır; isteği asla JSON/metin olarak yazma. "istem": kullanıcının TÜM ayrıntılarını (konu, sayı, renk, marka, açı, mekân, hava, ışık, tarz) koruyan tek bir İngilizce tarif; kullanıcının istemediği nesne/kişi/yazı ekleme; ana konu en başta.',
    parameters: { type: 'object', properties: { istem: { type: 'string' }, oran: { type: 'string', enum: ['1:1', '16:9', '9:16', '4:3', '3:4'] } }, required: ['istem'] },
    async run({ istem, oran }, ctx) {
      const r = await enqueueImage({ kind: 'generate', prompt: String(istem), aspect: oran, userId: ctx.msg.author.id, serverId: ctx.msg.serverId, channelId: ctx.msg.channelId, replyTo: ctx.msg.id });
      return r.ok
        ? { kuyrukta: true, sira: r.position, not: 'Görsel birkaç saniye içinde kanala ayrıca gelecek. Kısaca "çiziyorum" de.' }
        : { hata: r.reason, not: 'Bu sebebi kullanıcıya AYNEN söyle; aracın devre dışı olduğunu ya da yetkin olmadığını uydurma.' };
    },
  },
];

export const TOOL_MAP = new Map(TOOLS.map((t) => [t.name, t]));
export const toolDecls = (): ToolDecl[] => TOOLS.map(({ name, description, parameters }) => ({ name, description, parameters }));
