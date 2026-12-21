import { config } from '../../config.js';
import { q } from '../../core/db.js';
import { GAMES } from '../../games/catalog.js';
import { btn, embed } from '../../tebhos/embed.js';
import { usageLine } from '../dispatcher.js';
import { registry } from '../registry.js';
import { CATEGORIES, type Category, type CommandModule } from '../types.js';

export const commands: CommandModule[] = [
  {
    meta: { name: 'yardim', aliases: ['help', 'komutlar', 'yardım', 'h'], category: 'bilgi', description: 'Komut menüsü ve anlık arama: yardım [kategori | arama]',
      keywords: ['yardım', 'ne yapabilirsin', 'komut listesi'], args: [{ name: 'arama', type: 'text', description: 'Kategori adı veya arama' }] },
    async run(ctx) {
      const p = config.BOT_PREFIXES[0];
      const qy = String(ctx.args.arama ?? '').trim();
      if (!qy) {
        const lines = (Object.keys(CATEGORIES) as Category[]).map((c) => `${CATEGORIES[c]} — **${registry.byCategory(c).length}** komut · \`${p} yardım ${c}\``);
        return ctx.reply({ embeds: [embed().title('🤖 J.A.R.V.I.S. — Komut Merkezi').desc(
          `Toplam **${registry.size}** komut ve **${GAMES.length}** oyun hazır, ${ctx.hitap.toLocaleLowerCase('tr-TR')}.\n\n${lines.join('\n')}\n\n` +
          `💡 Komut ezberlemenize gerek yok: \`${p} şu arkadaşı 10 dakika sustur @kişi\` ya da \`Jarvis, bugün teknoloji dünyasında ne oldu?\` yazmanız yeterli.\n🔎 Arama: \`${p} yardım sıcaklık\``).build()],
          components: [[btn('help:moderasyon', 'Moderasyon', 'secondary', '🛡️'), btn('help:yapay-zeka', 'Yapay Zeka', 'secondary', '🧠'), btn('help:eglence', 'Eğlence', 'secondary', '🎮'), btn('help:guvenlik', 'Güvenlik', 'secondary', '🔒'), btn('help:araclar', 'Araçlar', 'secondary', '🧰')]] });
      }
      const cat = (Object.keys(CATEGORIES) as Category[]).find((c) => c === qy.toLocaleLowerCase('tr-TR'));
      const list = cat ? registry.byCategory(cat).slice(0, 40) : registry.search(qy, 15);
      const exact = !cat && registry.resolve(qy);
      if (exact) {
        return ctx.reply({ embeds: [embed().title(`📘 ${exact.name}`).desc(exact.description)
          .field('Kullanım', '`' + usageLine(exact) + '`').field('Diğer adlar', exact.aliases?.join(', ') || '—', true).field('Kategori', CATEGORIES[exact.category], true)
          .field('Argümanlar', (exact.args ?? []).map((a) => `\`${a.name}\`${a.required ? '*' : ''} — ${a.description}`).join('\n') || '—').build()] });
      }
      return ctx.reply({ embeds: [embed().title(cat ? CATEGORIES[cat] : `🔎 "${qy}"`)
        .desc(list.map((m) => `\`${m.name}\` — ${m.description}`).join('\n').slice(0, 3900) || 'Eşleşen komut yok.')
        .footer(cat && registry.byCategory(cat).length > 40 ? `İlk 40 gösteriliyor · ${registry.byCategory(cat).length} toplam · arama yaparak daraltın` : `Ayrıntı: ${p} yardım <komut>`).build()] });
    },
  },
  {
    meta: { name: 'ping', aliases: ['gecikme'], category: 'bilgi', description: 'Gecikme ölçümü' },
    async run(ctx) {
      const t = Date.now();
      await q('SELECT 1');
      return ctx.reply(`🏓 Pong! Mesaj: ${Date.now() - ctx.message.createdAt} ms · Veritabanı: ${Date.now() - t} ms`);
    },
  },
  {
    meta: { name: 'istatistik', aliases: ['stats', 'durum', 'sistem'], category: 'bilgi', description: 'Sistem durumu' },
    async run(ctx) {
      const m = process.memoryUsage();
      return ctx.reply({ embeds: [embed().title('⚙️ Sistem Teşhisi').field('Çalışma süresi', `${Math.floor(process.uptime() / 3600)} sa ${Math.floor((process.uptime() % 3600) / 60)} dk`, true)
        .field('Bellek', `${(m.rss / 1048576).toFixed(0)} MB`, true).field('Komut', String(registry.size), true).field('Oyun', String(GAMES.length), true)
        .field('Node', process.version, true).field('Shard', `${config.SHARD_ID + 1}/${config.SHARD_COUNT}`, true).footer('Tüm sistemler nominal, efendim.').build()] });
    },
  },
  {
    meta: { name: 'kullanici', aliases: ['profil', 'userinfo', 'kim'], category: 'bilgi', description: 'Üye bilgisi', args: [{ name: 'kullanici', type: 'user', description: 'Üye' }], serverOnly: true },
    async run(ctx) {
      const u = ctx.args.kullanici ?? ctx.author.id;
      const { rows } = await q(`SELECT roles, joined_at, nickname FROM member_profiles WHERE server_id = $1 AND user_id = $2`, [ctx.serverId, u]);
      const { rows: cases } = await q(`SELECT count(*)::int AS n FROM moderation_cases WHERE server_id = $1 AND user_id = $2`, [ctx.serverId, u]);
      const r = rows[0];
      return ctx.reply({ embeds: [embed().title('👤 Profil').desc(`<@${u}>${r?.nickname ? ` (${r.nickname})` : ''}`)
        .field('Katılım', r?.joined_at ? `<t:${Math.floor(new Date(r.joined_at).getTime() / 1000)}:R>` : '—', true).field('Vaka sayısı', String(cases[0].n), true)
        .field('Roller', r?.roles?.length ? r.roles.map((x: string) => `<@&${x}>`).join(' ') : '—').build()] });
    },
  },
];
