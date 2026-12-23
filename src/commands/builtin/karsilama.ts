import { updateServer, getServer } from '../../core/settings.js';
import { buildWelcome, TOTAL_COMBOS } from '../../features/welcome.js';
import { COLORS, embed } from '../../tebhos/embed.js';
import type { CommandModule } from '../types.js';

export const commands: CommandModule[] = [
  {
    meta: {
      name: 'hosgeldin-kanali', aliases: ['karsilama', 'hoşgeldin', 'hosgeldin', 'karşılama', 'welcome'], category: 'araclar',
      description: 'Yeni gelenlere her seferinde farklı hoş geldin mesajı: hosgeldin-kanali #kanal | kapat | durum',
      keywords: ['hoş geldin', 'karşılama mesajı', 'yeni gelen', 'welcome'],
      args: [{ name: 'kanal', type: 'channel', description: 'Karşılama kanalı' }, { name: 'islem', type: 'string', description: 'kapat/durum', choices: ['kapat', 'durum'] }],
      permissions: ['MANAGE_SERVER'], serverOnly: true,
    },
    async run(ctx) {
      if (ctx.args.islem === 'kapat') {
        await updateServer(ctx.serverId!, { settings: { greet: { enabled: false } } });
        return ctx.reply('📴 Karşılama mesajları kapatıldı.');
      }
      if (ctx.args.islem === 'durum' || (!ctx.args.kanal && !ctx.args.islem && (await getServer(ctx.serverId!)).settings.greet?.enabled)) {
        const g = (await getServer(ctx.serverId!)).settings.greet;
        return ctx.reply(g?.enabled && g.channelId ? `🟢 Karşılama açık: <#${g.channelId}>` : '⚪ Karşılama kapalı. Açmak için: `!jarvis hosgeldin-kanali #kanal`');
      }
      const ch = ctx.args.kanal ?? ctx.channelId;
      await updateServer(ctx.serverId!, { settings: { greet: { enabled: true, channelId: ch } } });
      const w = await buildWelcome(ctx.serverId!, ctx.author.id);
      return ctx.reply({ content: `✅ Yeni gelenleri artık <#${ch}> kanalında karşılayacağım; ${TOTAL_COMBOS.toLocaleString('tr-TR')} farklı mesajım var, efendim. Örnek:`,
        embeds: [embed().color(COLORS.jarvis).title(w.title).desc(w.text).build()] });
    },
  },
  {
    meta: { name: 'hosgeldin-test', aliases: ['karsilama-test'], category: 'araclar', description: 'Rastgele bir karşılama mesajı örneği gösterir', permissions: ['MANAGE_SERVER'], serverOnly: true },
    async run(ctx) {
      const w = await buildWelcome(ctx.serverId!, ctx.author.id);
      return ctx.reply({ embeds: [embed().color(COLORS.jarvis).title(w.title).desc(w.text).footer('Önizleme').build()] });
    },
  },
];
