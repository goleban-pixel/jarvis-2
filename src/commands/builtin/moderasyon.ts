import { createCase } from '../../core/cases.js';
import { audit } from '../../logging/audit.js';
import { fmtDuration } from '../../core/util.js';
import { COLORS, embed } from '../../tebhos/embed.js';
import { rest } from '../../tebhos/rest.js';
import { BIT, mergeOverwrite } from '../../tebhos/perms.js';
import type { CommandContext, CommandModule } from '../types.js';
import { UserError } from '../types.js';

const MAX_TIMEOUT = 28 * 864e5;

function guardSelf(ctx: CommandContext, target: string) {
  if (target === ctx.author.id) throw new UserError('Kendinize bunu yapmanızı önermem, efendim.');
}

async function done(ctx: CommandContext, title: string, lines: string[], color: number = COLORS.success) {
  return ctx.reply({ embeds: [embed().color(color).title(title).desc(lines.join('\n')).now().build()] });
}

export const commands: CommandModule[] = [
  {
    meta: {
      name: 'sustur', aliases: ['mute', 'timeout', 'zaman-asimi'], category: 'moderasyon',
      description: 'Bir üyeyi belirli bir süre susturur', keywords: ['sustur', 'sessize al', 'konuşmasın', 'mute'],
      args: [
        { name: 'kullanici', type: 'user', required: true, description: 'Susturulacak üye' },
        { name: 'sure', type: 'duration', required: true, description: 'Süre (örn. 10dk, 1s, 1g)' },
        { name: 'sebep', type: 'text', description: 'Sebep' },
      ],
      permissions: ['MODERATE_MEMBERS'], serverOnly: true,
      examples: ['sustur @ali 10dk spam', 'şu arkadaşı 10 dakika sustur'],
    },
    async run(ctx) {
      const { kullanici, sure, sebep } = ctx.args;
      guardSelf(ctx, kullanici);
      const ms = Math.min(sure, MAX_TIMEOUT);
      await rest.timeout(ctx.serverId!, kullanici, ms, sebep ?? `Jarvis: ${ctx.author.username}`);
      const no = await createCase({ serverId: ctx.serverId!, action: 'timeout', userId: kullanici, moderatorId: ctx.author.id, reason: sebep, durationMs: ms, via: ctx.via });
      return done(ctx, `🔇 Vaka #${no} — Susturuldu`, [`**Üye:** <@${kullanici}>`, `**Süre:** ${fmtDuration(ms)}`, `**Sebep:** ${sebep ?? '—'}`]);
    },
  },
  {
    meta: {
      name: 'sustur-kaldir', aliases: ['unmute', 'konustur'], category: 'moderasyon', description: 'Susturmayı kaldırır',
      keywords: ['susturmayı kaldır', 'konuşabilsin'],
      args: [{ name: 'kullanici', type: 'user', required: true, description: 'Üye' }],
      permissions: ['MODERATE_MEMBERS'], serverOnly: true,
    },
    async run(ctx) {
      await rest.timeout(ctx.serverId!, ctx.args.kullanici, 0);
      await createCase({ serverId: ctx.serverId!, action: 'untimeout', userId: ctx.args.kullanici, moderatorId: ctx.author.id, via: ctx.via });
      return done(ctx, '🔊 Susturma kaldırıldı', [`<@${ctx.args.kullanici}> tekrar konuşabilir.`]);
    },
  },
  {
    meta: {
      name: 'at', aliases: ['kick'], category: 'moderasyon', description: 'Üyeyi sunucudan atar', keywords: ['at', 'kov', 'çıkar', 'kick'],
      args: [{ name: 'kullanici', type: 'user', required: true, description: 'Üye' }, { name: 'sebep', type: 'text', description: 'Sebep' }],
      permissions: ['KICK_MEMBERS'], serverOnly: true, confirm: true,
    },
    async run(ctx) {
      guardSelf(ctx, ctx.args.kullanici);
      await rest.kick(ctx.serverId!, ctx.args.kullanici, ctx.args.sebep);
      const no = await createCase({ serverId: ctx.serverId!, action: 'kick', userId: ctx.args.kullanici, moderatorId: ctx.author.id, reason: ctx.args.sebep, via: ctx.via });
      return done(ctx, `👢 Vaka #${no} — Atıldı`, [`**Üye:** <@${ctx.args.kullanici}>`, `**Sebep:** ${ctx.args.sebep ?? '—'}`], COLORS.orange);
    },
  },
  {
    meta: {
      name: 'yasakla', aliases: ['ban'], category: 'moderasyon', description: 'Üyeyi yasaklar', keywords: ['yasakla', 'banla', 'ban'],
      args: [
        { name: 'kullanici', type: 'user', required: true, description: 'Üye' },
        { name: 'sebep', type: 'text', description: 'Sebep' },
      ],
      permissions: ['BAN_MEMBERS'], serverOnly: true, confirm: true,
    },
    async run(ctx) {
      guardSelf(ctx, ctx.args.kullanici);
      await rest.ban(ctx.serverId!, ctx.args.kullanici, ctx.args.sebep, 86400);
      const no = await createCase({ serverId: ctx.serverId!, action: 'ban', userId: ctx.args.kullanici, moderatorId: ctx.author.id, reason: ctx.args.sebep, via: ctx.via });
      return done(ctx, `⛔ Vaka #${no} — Yasaklandı`, [`**Üye:** <@${ctx.args.kullanici}>`, `**Sebep:** ${ctx.args.sebep ?? '—'}`, 'Son 24 saatlik mesajları da temizlendi.'], COLORS.danger);
    },
  },
  {
    meta: {
      name: 'yasak-kaldir', aliases: ['unban'], category: 'moderasyon', description: 'Yasağı kaldırır',
      args: [{ name: 'kullanici', type: 'user', required: true, description: 'Kullanıcı ID' }], permissions: ['BAN_MEMBERS'], serverOnly: true,
    },
    async run(ctx) {
      await rest.unban(ctx.serverId!, ctx.args.kullanici);
      await createCase({ serverId: ctx.serverId!, action: 'unban', userId: ctx.args.kullanici, moderatorId: ctx.author.id, via: ctx.via });
      return done(ctx, '✅ Yasak kaldırıldı', [`<@${ctx.args.kullanici}>`]);
    },
  },
  {
    meta: {
      name: 'temizle', aliases: ['sil', 'purge', 'clear'], category: 'moderasyon', description: 'Son N mesajı siler (isteğe bağlı: belirli üyenin)',
      keywords: ['mesaj sil', 'temizle', 'kanalı temizle'],
      args: [{ name: 'adet', type: 'number', required: true, description: '1-100' }, { name: 'kullanici', type: 'user', description: 'Sadece bu üyenin' }],
      permissions: ['MANAGE_MESSAGES'], serverOnly: true, cooldownMs: 5000, confirm: true,
    },
    async run(ctx) {
      const n = Math.max(1, Math.min(100, Math.floor(ctx.args.adet)));
      let msgs = await rest.fetchMessages(ctx.channelId, 100);
      msgs = msgs.filter((m) => m.id !== ctx.message.id && (!ctx.args.kullanici || m.author.id === ctx.args.kullanici)).slice(0, n);
      // çoğu platform 14 günden eski mesajları toplu silmeye izin vermez
      const fresh = msgs.filter((m) => Date.now() - m.createdAt < 13.9 * 864e5).map((m) => m.id);
      if (fresh.length) {
        await audit.markDeletion(fresh, `${ctx.author.username} (<@${ctx.author.id}>)`, '!jarvis temizle komutuyla');
        await rest.bulkDelete(ctx.channelId, fresh);
      }
      await createCase({ serverId: ctx.serverId!, action: 'purge', userId: ctx.args.kullanici, moderatorId: ctx.author.id, reason: `${fresh.length} mesaj`, via: ctx.via });
      return ctx.reply(`🧹 ${fresh.length} mesaj temizlendi${msgs.length > fresh.length ? ` (${msgs.length - fresh.length} tanesi 14 günden eski olduğu için atlandı)` : ''}.`);
    },
  },
  {
    meta: {
      name: 'kilitle', aliases: ['lock'], category: 'moderasyon', description: 'Kanalı herkese yazmaya kapatır',
      keywords: ['kanalı kilitle', 'yazmayı kapat'], args: [{ name: 'kanal', type: 'channel', description: 'Kanal (varsayılan: bu kanal)' }],
      permissions: ['MANAGE_CHANNELS'], serverOnly: true,
    },
    async run(ctx) {
      const ch = ctx.args.kanal ?? ctx.channelId;
      const prev = (await rest.getChannel(ch)).overwrites?.find((o) => o.id === ctx.serverId);
      await rest.setOverwrite(ch, { id: ctx.serverId!, type: 'role', ...mergeOverwrite(prev, { deny: BIT.SEND_MESSAGES }) }, `Kilitleyen: ${ctx.author.username}`);
      await createCase({ serverId: ctx.serverId!, action: 'lock', moderatorId: ctx.author.id, reason: `kanal ${ch}`, via: ctx.via });
      return ctx.reply(`🔒 <#${ch}> kilitlendi, ${ctx.hitap.toLocaleLowerCase('tr-TR')}.`);
    },
  },
  {
    meta: {
      name: 'kilit-ac', aliases: ['unlock', 'kilidi-ac'], category: 'moderasyon', description: 'Kanal kilidini açar',
      keywords: ['kilidi aç', 'yazmayı aç'], args: [{ name: 'kanal', type: 'channel', description: 'Kanal' }],
      permissions: ['MANAGE_CHANNELS'], serverOnly: true,
    },
    async run(ctx) {
      const ch = ctx.args.kanal ?? ctx.channelId;
      const prev = (await rest.getChannel(ch)).overwrites?.find((o) => o.id === ctx.serverId);
      await rest.setOverwrite(ch, { id: ctx.serverId!, type: 'role', ...mergeOverwrite(prev, { clear: BIT.SEND_MESSAGES }) }, `Kilidi açan: ${ctx.author.username}`);
      return ctx.reply(`🔓 <#${ch}> tekrar yazışmaya açık.`);
    },
  },
  {
    meta: {
      name: 'yavas-mod', aliases: ['slowmode'], category: 'moderasyon', description: 'Yavaş modu ayarlar (0 = kapalı)',
      args: [{ name: 'saniye', type: 'number', required: true, description: '0-21600' }], permissions: ['MANAGE_CHANNELS'], serverOnly: true,
    },
    async run(ctx) {
      const s = Math.max(0, Math.min(21600, Math.floor(ctx.args.saniye)));
      await rest.setSlowmode(ctx.channelId, s);
      return ctx.reply(s ? `🐢 Yavaş mod: ${s} saniye.` : '🐇 Yavaş mod kapatıldı.');
    },
  },
  {
    meta: {
      name: 'rol-ver', aliases: ['rolver'], category: 'moderasyon', description: 'Üyeye rol verir',
      args: [{ name: 'kullanici', type: 'user', required: true, description: 'Üye' }, { name: 'rol', type: 'role', required: true, description: 'Rol' }],
      permissions: ['MANAGE_ROLES'], serverOnly: true,
    },
    async run(ctx) {
      await rest.addRole(ctx.serverId!, ctx.args.kullanici, ctx.args.rol, `Jarvis: ${ctx.author.username}`);
      return ctx.reply(`✅ <@${ctx.args.kullanici}> kişisine <@&${ctx.args.rol}> verildi.`);
    },
  },
  {
    meta: {
      name: 'rol-al', aliases: ['rolal'], category: 'moderasyon', description: 'Üyeden rol alır',
      args: [{ name: 'kullanici', type: 'user', required: true, description: 'Üye' }, { name: 'rol', type: 'role', required: true, description: 'Rol' }],
      permissions: ['MANAGE_ROLES'], serverOnly: true,
    },
    async run(ctx) {
      await rest.removeRole(ctx.serverId!, ctx.args.kullanici, ctx.args.rol, `Jarvis: ${ctx.author.username}`);
      return ctx.reply(`✅ <@${ctx.args.kullanici}> kişisinden <@&${ctx.args.rol}> alındı.`);
    },
  },
];
