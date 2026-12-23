import { updateServer, getServer } from '../../core/settings.js';
import { rest } from '../../tebhos/rest.js';
import { BIT, toBig } from '../../tebhos/perms.js';
import { truncate } from '../../core/util.js';
import { audit } from '../../logging/audit.js';
import { embed } from '../../tebhos/embed.js';
import type { CommandModule } from '../types.js';

const TYPES = ['message_delete', 'message_edit', 'member_join', 'member_leave', 'member_update', 'role_create', 'role_update', 'role_delete',
  'channel_create', 'channel_update', 'channel_delete', 'ban_add', 'ban_remove', 'timeout', 'voice_join', 'voice_leave', 'voice_move', 'command_use'];

export const commands: CommandModule[] = [
  {
    meta: {
      name: 'kayit-defteri', aliases: ['kayitdefteri', 'kayıt-defteri', 'kayıt', 'kayit', 'logkur', 'log-kur', 'kayit-kur'], category: 'kayit',
      description: 'Yalnızca yetkililerin görebildiği #kayıt-defteri kanalını kurar ve tüm kayıtları oraya yönlendirir',
      keywords: ['kayıt defteri', 'log kanalı oluştur', 'kayıt kanalı kur', 'denetim kaydı'],
      args: [{ name: 'islem', type: 'string', description: 'yeniden (mevcut olsa da yeni kanal kur)', choices: ['yeniden', 'kur', 'olustur'] }],
      permissions: ['MANAGE_SERVER'], serverOnly: true, cooldownMs: 10_000,
    },
    async run(ctx) {
      const s = await getServer(ctx.serverId!);
      if (s.logChannelId && ctx.args.islem !== 'yeniden') {
        const exists = await rest.getChannel(s.logChannelId).then(() => true, () => false);
        if (exists) return ctx.reply(`📜 Kayıt defteri zaten kurulu: <#${s.logChannelId}>. Yeni bir kanal kurmak için: \`!jarvis kayit-defteri yeniden\``);
      }
      const [me, roles] = await Promise.all([rest.me(), rest.roles(ctx.serverId!)]);
      const STAFF = BIT.ADMINISTRATOR | BIT.MANAGE_SERVER | BIT.MANAGE_MESSAGES | BIT.MODERATE_MEMBERS;
      const staffRoles = roles.filter((r) => String(r.id) !== ctx.serverId && (toBig(r.permissions) & STAFF) !== 0n);
      const ch = await rest.createChannel(ctx.serverId!, {
        name: 'kayıt-defteri',
        topic: 'J.A.R.V.I.S. kayıt defteri: silinen/düzenlenen/engellenen mesajlar, giriş-çıkış, roller, yasaklar, ses hareketleri.',
        permission_overwrites: [
          { id: ctx.serverId!, type: 0, deny: String(BIT.VIEW_CHANNEL) }, // herkese gizli
          { id: me.id, type: 1, allow: String(BIT.VIEW_CHANNEL | BIT.SEND_MESSAGES) }, // Jarvis yazar
          ...staffRoles.map((r) => ({ id: String(r.id), type: 0, allow: String(BIT.VIEW_CHANNEL), deny: String(BIT.SEND_MESSAGES) })), // yetkililer okur
        ],
      });
      await updateServer(ctx.serverId!, { log_channel_id: ch.id });
      await rest.send(ch.id, { embeds: [embed().title('📜 Kayıt Defteri Kuruldu').desc(
        'Bu kanala otomatik olarak şunlar düşecek:\n' +
        '🗑️ Silinen mesajlar — kim yazdı, ne yazdı, kim sildi\n✏️ Düzenlenen mesajlar — önceki ve sonraki hâli\n🛡️ Engellenen mesajlar — zararlı link, spam (kim, ne, neden)\n' +
        '📥📤 Giriş-çıkışlar (hesap yaşıyla)\n🏷️ Rol ve kanal değişiklikleri\n⛔ Yasaklama, 🔇 susturma ve moderasyon vakaları\n🎙️ Sesli kanal hareketleri\n\n' +
        `Bu kanalı yalnızca yetkililer (${staffRoles.length ? staffRoles.map((r) => `<@&${r.id}>`).join(', ') : 'yönetici rolleri'}) görebilir. Arama için: \`!jarvis loglar @kişi\``).now().build()] }).catch(() => {});
      return ctx.reply(`✅ <#${ch.id}> kanalını kurdum, efendim. Bütün kayıtlar artık orada; yalnızca yetkililer görebiliyor.`);
    },
  },
  {
    meta: {
      name: 'log-kanali', aliases: ['logkanal', 'logkanali'], category: 'kayit', description: 'Kayıtların gönderileceği kanalı ayarlar (kapat: "kapat")',
      keywords: ['log kanalı', 'kayıt kanalı'],
      args: [{ name: 'kanal', type: 'channel', description: 'Kanal' }, { name: 'kapat', type: 'string', description: 'kapat', choices: ['kapat'] }],
      permissions: ['MANAGE_SERVER'], serverOnly: true,
    },
    async run(ctx) {
      if (ctx.args.kapat) { await updateServer(ctx.serverId!, { log_channel_id: null }); return ctx.reply('📴 Log kanalı kapatıldı (veritabanı arşivi sürer).'); }
      const ch = ctx.args.kanal ?? ctx.channelId;
      await updateServer(ctx.serverId!, { log_channel_id: ch });
      return ctx.reply(`📜 Kayıtlar artık <#${ch}> kanalına düşecek, efendim.`);
    },
  },
  {
    meta: {
      name: 'log-olay', aliases: ['logolay'], category: 'kayit', description: 'Belirli bir olay türünün log kanalı bildirimini açar/kapatır',
      args: [{ name: 'olay', type: 'string', required: true, description: TYPES.join(', '), choices: TYPES }, { name: 'durum', type: 'string', required: true, description: 'ac/kapat', choices: ['ac', 'kapat'] }],
      permissions: ['MANAGE_SERVER'], serverOnly: true,
    },
    async run(ctx) {
      const s = await getServer(ctx.serverId!);
      const set = new Set(s.settings.log?.disabled ?? []);
      ctx.args.durum === 'kapat' ? set.add(ctx.args.olay) : set.delete(ctx.args.olay);
      await updateServer(ctx.serverId!, { settings: { log: { disabled: [...set] } } });
      return ctx.reply(`✅ \`${ctx.args.olay}\` bildirimi ${ctx.args.durum === 'kapat' ? 'kapatıldı' : 'açıldı'}.`);
    },
  },
  {
    meta: {
      name: 'loglar', aliases: ['kayitlar', 'audit'], category: 'kayit', description: 'Arşivde arar: loglar [@kullanıcı] [olay] [metin]',
      keywords: ['kim sildi', 'kayıt ara', 'geçmiş'],
      args: [{ name: 'kullanici', type: 'user', description: 'Kullanıcı' }, { name: 'olay', type: 'string', description: 'olay türü', choices: TYPES }, { name: 'metin', type: 'text', description: 'Aranacak metin' }],
      permissions: ['MANAGE_MESSAGES'], serverOnly: true, cooldownMs: 3000,
    },
    async run(ctx) {
      const rows = await audit.search(ctx.serverId!, { userId: ctx.args.kullanici, type: ctx.args.olay, text: ctx.args.metin, limit: 15 });
      const lines = rows.map((r) => {
        const t = Math.floor(new Date(r.created_at).getTime() / 1000);
        const extra = r.data?.content ?? r.data?.after ?? r.data?.command ?? r.data?.reason ?? '';
        return `<t:${t}:R> \`${r.event_type}\` ${r.actor_id ? `<@${r.actor_id}>` : ''}${r.target_id ? ` → <@${r.target_id}>` : ''} ${truncate(String(extra), 80)}`;
      });
      return ctx.reply({ embeds: [embed().title('📜 Kayıt arşivi').desc(lines.join('\n') || 'Kriterlere uyan kayıt yok.').footer(`${rows.length} sonuç`).build()] });
    },
  },
];
