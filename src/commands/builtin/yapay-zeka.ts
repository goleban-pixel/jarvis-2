import { think } from '../../ai/agent.js';
import { config } from '../../config.js';
import { aiEnabled } from '../../ai/llm/provider.js';
import { forget, remember } from '../../ai/memory.js';
import { setHitap } from '../../core/settings.js';
import { truncate } from '../../core/util.js';
import { enqueueImage } from '../../image/queue.js';
import { getNews, NEWS_CATEGORIES } from '../../news/news.js';
import { embed } from '../../tebhos/embed.js';
import { rest } from '../../tebhos/rest.js';
import type { CommandModule } from '../types.js';
import { UserError } from '../types.js';

const needAI = () => { if (!aiEnabled()) throw new UserError('Yapay zeka çekirdeği kapalı (GEMINI_API_KEY yok).'); };

export const commands: CommandModule[] = [
  {
    meta: { name: 'sor', aliases: ['ask', 'soru'], category: 'yapay-zeka', description: 'J.A.R.V.I.S.\'e soru sorar (web araması, hafıza ve araçlarla)', keywords: ['soru', 'düşün', 'açıkla'],
      args: [{ name: 'soru', type: 'text', required: true, description: 'Soru' }], cooldownMs: 2000 },
    async run(ctx) { needAI(); return ctx.reply(truncate(await think(ctx.message, ctx.args.soru), 1950)); },
  },
  {
    meta: { name: 'ciz', aliases: ['gorsel', 'resim', 'imagine', 'çiz'], category: 'yapay-zeka', description: 'Metinden görsel üretir (kuyrukta işlenir)', keywords: ['görsel oluştur', 'resim yap', 'çiz'],
      args: [{ name: 'istem', type: 'text', required: true, description: 'Ne çizilsin?' }], cooldownMs: 8000 },
    async run(ctx) {
      if (config.IMAGE_PROVIDER === 'imagen') needAI(); // Cloudflare/Flux için Gemini gerekmez
      const m = String(ctx.args.istem).match(/--(16:9|9:16|1:1|4:3|3:4)\b/);
      const prompt = String(ctx.args.istem).replace(/--\S+/g, '').trim();
      const status = await rest.send(ctx.channelId, { replyTo: ctx.message.id, embeds: [embed().desc('⏳ Görsel kuyruğa alındı…').build()] });
      const r = await enqueueImage({ kind: 'generate', prompt, aspect: (m?.[1] as any) ?? '1:1', userId: ctx.author.id, serverId: ctx.serverId, channelId: ctx.channelId, replyTo: ctx.message.id, statusMessageId: status.id });
      if (!r.ok) { await rest.edit(ctx.channelId, status.id, { embeds: [embed().desc(`⚠️ ${r.reason}`).build()] }); return; }
      if (r.position > 1) await rest.edit(ctx.channelId, status.id, { embeds: [embed().desc(`⏳ Sıradasınız: ${r.position}`).build()] });
    },
  },
  {
    meta: { name: 'duzenle', aliases: ['edit', 'düzenle'], category: 'yapay-zeka', description: 'Eklediğiniz (veya yanıtladığınız) görseli talimatla düzenler',
      args: [{ name: 'talimat', type: 'text', required: true, description: 'Ne değişsin?' }], cooldownMs: 8000 },
    async run(ctx) {
      needAI();
      let img = ctx.message.attachments.find((a) => a.contentType?.startsWith('image/'));
      if (!img && ctx.message.replyToId) img = (await rest.fetchMessages(ctx.channelId, 50)).find((m) => m.id === ctx.message.replyToId)?.attachments.find((a) => a.contentType?.startsWith('image/'));
      if (!img) throw new UserError('Bir görsel ekleyin veya görselli bir mesajı yanıtlayın.');
      const r = await enqueueImage({ kind: 'edit', prompt: ctx.args.talimat, sourceUrl: img.url, userId: ctx.author.id, serverId: ctx.serverId, channelId: ctx.channelId, replyTo: ctx.message.id });
      return ctx.reply(r.ok ? '🖌️ Düzenleme kuyruğa alındı.' : `⚠️ ${r.reason}`);
    },
  },
  {
    meta: { name: 'haber', aliases: ['haberler', 'news', 'gundem'], category: 'yapay-zeka', description: `Son dakika haberleri: haber [${Object.keys(NEWS_CATEGORIES).join('|')}] veya haber <konu>`,
      keywords: ['son dakika', 'gündem', 'teknoloji haberleri', 'spor haberleri', 'borsa'],
      args: [{ name: 'konu', type: 'text', description: 'Kategori veya konu' }], cooldownMs: 3000 },
    async run(ctx) {
      const k = String(ctx.args.konu ?? 'gundem').toLocaleLowerCase('tr-TR').replace('ü', 'u');
      const items = await getNews(NEWS_CATEGORIES[k] ? { category: k, limit: 8 } : { query: ctx.args.konu, limit: 8 });
      return ctx.reply({ embeds: [embed().title(`📰 ${NEWS_CATEGORIES[k] ? k.toUpperCase() : ctx.args.konu}`)
        .desc(items.map((i) => `• [${truncate(i.title, 110)}](${i.link})${i.source ? ` — *${i.source}*` : ''}`).join('\n') || 'Haber bulunamadı.')
        .footer('Kaynak: Google News RSS · 10 dk önbellek').now().build()] });
    },
  },
  {
    meta: { name: 'hitap', aliases: ['bana-hitap', 'lakap'], category: 'yapay-zeka', description: 'Jarvis\'in size nasıl hitap edeceğini ayarlar (ör. "Efendim", "Patron", "Kaptan")',
      args: [{ name: 'hitap', type: 'text', required: true, description: 'Hitap' }] },
    async run(ctx) { const h = truncate(String(ctx.args.hitap), 32); await setHitap(ctx.author.id, h); return ctx.reply(`Anlaşıldı, ${h}. Bundan sonra size böyle hitap edeceğim.`); },
  },
  {
    meta: { name: 'hatirla', aliases: ['remember', 'hatırla', 'not-al'], category: 'yapay-zeka', description: 'Kalıcı hafızaya bilgi ekler', keywords: ['bunu hatırla', 'unutma'],
      args: [{ name: 'bilgi', type: 'text', required: true, description: 'Hatırlanacak bilgi' }] },
    async run(ctx) { needAI(); await remember({ scope: 'user', userId: ctx.author.id, serverId: ctx.serverId, content: ctx.args.bilgi, kind: 'fact', importance: 4 }); return ctx.reply('🧠 Kaydettim.'); },
  },
  {
    meta: { name: 'unut', aliases: ['forget', 'hafizayi-sil'], category: 'yapay-zeka', description: 'Hakkınızdaki tüm hafıza kayıtlarını siler', confirm: true },
    async run(ctx) { const n = await forget(ctx.author.id, ctx.serverId); return ctx.reply(`🧹 ${n} hafıza kaydı silindi. Sıfırdan başlıyoruz.`); },
  },
];
