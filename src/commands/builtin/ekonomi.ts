import { fmtDuration } from '../../core/util.js';
import { claim, credit, leaderboard, transfer, wallet } from '../../economy/wallet.js';
import { embed } from '../../tebhos/embed.js';
import type { CommandModule } from '../types.js';
import { UserError } from '../types.js';

const fmt = (n: number) => n.toLocaleString('tr-TR') + ' 💎';

export const commands: CommandModule[] = [
  {
    meta: { name: 'bakiye', aliases: ['para', 'cuzdan', 'balance'], category: 'ekonomi', description: 'Bakiyeyi gösterir', args: [{ name: 'kullanici', type: 'user', description: 'Üye' }], serverOnly: true },
    async run(ctx) {
      const u = ctx.args.kullanici ?? ctx.author.id;
      const w = await wallet(ctx.serverId!, u);
      return ctx.reply({ embeds: [embed().title('💳 Stark Bank').desc(`<@${u}>`).field('Cüzdan', fmt(w.balance), true).field('Banka', fmt(w.bank), true).build()] });
    },
  },
  {
    meta: { name: 'gunluk', aliases: ['daily', 'günlük'], category: 'ekonomi', description: 'Günlük ödül (24 saatte bir)', serverOnly: true },
    async run(ctx) {
      const amount = 200 + Math.floor(Math.random() * 101);
      const r = await claim(ctx.serverId!, ctx.author.id, 'daily', 864e5, amount);
      if (!r.ok) throw new UserError(`Günlük ödülünüzü zaten aldınız. Kalan: ${fmtDuration(r.waitMs)}`);
      return ctx.reply(`🎁 +${fmt(amount)} — yeni bakiye: ${fmt(r.balance)}`);
    },
  },
  {
    meta: { name: 'calis', aliases: ['work', 'çalış'], category: 'ekonomi', description: 'Stark Industries\'te mesai yap (1 saatte bir)', serverOnly: true },
    async run(ctx) {
      const jobs = ['zırh parçası cilaladınız', 'ark reaktörünü kalibre ettiniz', 'DUM-E\'yi yangın tüpünden uzak tuttunuz', 'Happy Hogan\'a şoförlük yaptınız', 'kuantum tüneli hesaplarını kontrol ettiniz'];
      const amount = 40 + Math.floor(Math.random() * 80);
      const r = await claim(ctx.serverId!, ctx.author.id, 'work', 36e5, amount);
      if (!r.ok) throw new UserError(`Mola bitmedi. Kalan: ${fmtDuration(r.waitMs)}`);
      return ctx.reply(`🛠️ ${jobs[Math.floor(Math.random() * jobs.length)]}: +${fmt(amount)}`);
    },
  },
  {
    meta: {
      name: 'transfer', aliases: ['gonder', 'öde', 'pay'], category: 'ekonomi', description: 'Başka üyeye para gönderir',
      args: [{ name: 'kullanici', type: 'user', required: true, description: 'Alıcı' }, { name: 'miktar', type: 'number', required: true, description: 'Miktar' }], serverOnly: true, cooldownMs: 3000,
    },
    async run(ctx) {
      const left = await transfer(ctx.serverId!, ctx.author.id, ctx.args.kullanici, Math.floor(ctx.args.miktar));
      return ctx.reply(`💸 <@${ctx.args.kullanici}> kişisine ${fmt(Math.floor(ctx.args.miktar))} gönderildi. Kalan: ${fmt(left)}`);
    },
  },
  {
    meta: {
      name: 'yazitura-bahis', aliases: ['coinflip', 'bahis'], category: 'ekonomi', description: 'Yazı-tura bahsi (%50)',
      args: [{ name: 'miktar', type: 'number', required: true, description: 'Bahis' }, { name: 'secim', type: 'string', required: true, description: 'yazi/tura', choices: ['yazi', 'tura'] }], serverOnly: true, cooldownMs: 2000,
    },
    async run(ctx) {
      const bet = Math.floor(ctx.args.miktar);
      if (bet < 1 || bet > 100_000) throw new UserError('Bahis 1 ile 100.000 arası olmalı.');
      const res = Math.random() < 0.5 ? 'yazi' : 'tura';
      const won = res === ctx.args.secim;
      const bal = await credit(ctx.serverId!, ctx.author.id, won ? bet : -bet, 'coinflip');
      return ctx.reply(`🪙 ${res === 'yazi' ? 'Yazı' : 'Tura'}! ${won ? `Kazandınız +${fmt(bet)}` : `Kaybettiniz −${fmt(bet)}`} · Bakiye: ${fmt(bal)}`);
    },
  },
  {
    meta: { name: 'zenginler', aliases: ['leaderboard', 'liderlik'], category: 'ekonomi', description: 'Sunucunun en zenginleri', serverOnly: true },
    async run(ctx) {
      const top = await leaderboard(ctx.serverId!);
      return ctx.reply({ embeds: [embed().title('🏆 Liderlik Tablosu').desc(top.map((t, i) => `**${i + 1}.** <@${t.userId}> — ${fmt(t.total)}`).join('\n') || 'Henüz kimse yok.').build()] });
    },
  },
];
