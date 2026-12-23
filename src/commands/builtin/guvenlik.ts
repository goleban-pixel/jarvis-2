import { parse } from 'tldts';
import { updateServer } from '../../core/settings.js';
import { lockdown, unlock } from '../../security/antiRaid.js';
import { addManual } from '../../security/blacklistSync.js';
import { addWhitelist, getGuard, patchGuard, removeWhitelist, setExempt, whitelist } from '../../security/guardConfig.js';
import { analyze } from '../../security/linkGuard.js';
import { COLORS, embed } from '../../tebhos/embed.js';
import type { CommandModule } from '../types.js';
import { UserError } from '../types.js';

const dom = (s: string) => { const d = parse(s.includes('://') ? s : 'http://' + s).domain; if (!d) throw new UserError('Geçerli bir alan adı girin (örn. youtube.com)'); return d.toLowerCase(); };
const onOff = (s: string) => ['ac', 'on', 'acik', 'evet', 'aktif'].includes(s);

export const commands: CommandModule[] = [
  {
    meta: {
      name: 'baskin-koruma', aliases: ['antiraid', 'raid'], category: 'guvenlik', description: 'Anti-raid ayarları: durum | ac | kapat | ayarla <anahtar> <değer>',
      keywords: ['baskın', 'raid', 'saldırı koruması'],
      args: [
        { name: 'islem', type: 'string', required: true, description: 'durum/ac/kapat/ayarla', choices: ['durum', 'ac', 'kapat', 'ayarla'] },
        { name: 'anahtar', type: 'string', description: 'joinLimit, joinWindowSec, minAccountAgeDays, msgLimit, msgWindowSec, dupLimit, lockdownMinutes, action' },
        { name: 'deger', type: 'string', description: 'Yeni değer' },
      ],
      permissions: ['MANAGE_SERVER'], serverOnly: true,
    },
    async run(ctx) {
      const { islem, anahtar, deger } = ctx.args;
      if (islem === 'ac' || islem === 'kapat') await patchGuard(ctx.serverId!, 'antiraid', { enabled: islem === 'ac' });
      if (islem === 'ayarla') {
        if (!anahtar || deger === undefined) throw new UserError('Kullanım: baskin-koruma ayarla joinLimit 10');
        const g = (await getGuard(ctx.serverId!)).antiraid as unknown as Record<string, unknown>;
        if (!(anahtar in g)) throw new UserError(`Bilinmeyen ayar: ${anahtar}`);
        const v = typeof g[anahtar] === 'number' ? Number(deger) : typeof g[anahtar] === 'boolean' ? onOff(deger) : deger;
        if (typeof v === 'number' && !Number.isFinite(v)) throw new UserError('Sayı bekleniyordu.');
        await patchGuard(ctx.serverId!, 'antiraid', { [anahtar]: v });
      }
      const g = (await getGuard(ctx.serverId!)).antiraid;
      return ctx.reply({ embeds: [embed().title('🛡️ Baskın Koruma').color(g.enabled ? COLORS.success : COLORS.muted)
        .field('Durum', g.enabled ? '🟢 Aktif' : '⚪ Kapalı', true)
        .field('Katılım eşiği', `${g.joinLimit} / ${g.joinWindowSec} sn`, true)
        .field('Yeni hesap', `< ${g.minAccountAgeDays} gün → x${g.newAccountWeight}`, true)
        .field('Mesaj spam', `${g.msgLimit} / ${g.msgWindowSec} sn`, true)
        .field('Toplu kopya', `${g.dupLimit} kişi / ${g.dupWindowSec} sn`, true)
        .field('Kilit süresi', `${g.lockdownMinutes} dk · işlem: ${g.action}`, true).build()] });
    },
  },
  {
    meta: {
      name: 'kilit-modu', aliases: ['lockdown'], category: 'guvenlik', description: 'Tüm sunucuyu acil kilitler / açar',
      keywords: ['acil durum', 'sunucuyu kilitle', 'lockdown'],
      args: [{ name: 'islem', type: 'string', required: true, description: 'ac/kapat', choices: ['ac', 'kapat'] }, { name: 'dakika', type: 'number', description: 'Süre (varsayılan 30)' }],
      permissions: ['MANAGE_SERVER'], serverOnly: true, confirm: true,
    },
    async run(ctx) {
      if (ctx.args.islem === 'ac') {
        const ok = await lockdown(ctx.serverId!, 'manual', ctx.author.username, { by: ctx.author.id }, ctx.args.dakika ?? 30);
        return ctx.reply(ok ? '🔒 Kilit modu etkin. Tüm metin kanalları kapatıldı.' : 'Kilit modu zaten etkin, efendim.');
      }
      const ok = await unlock(ctx.serverId!, ctx.author.username);
      return ctx.reply(ok ? '🔓 Kilit modu kaldırıldı.' : 'Etkin bir kilit modu yok.');
    },
  },
  {
    meta: {
      name: 'link-engel', aliases: ['linkguard', 'linkengel'], category: 'guvenlik', description: 'Link engeli: durum | ac | kapat | davet <ac/kapat> | kisaltici <ac/kapat> | risk <0-100> | islem <delete/delete_warn/delete_timeout>',
      args: [{ name: 'islem', type: 'string', required: true, description: 'alt komut', choices: ['durum', 'ac', 'kapat', 'davet', 'kisaltici', 'risk', 'islem'] }, { name: 'deger', type: 'string', description: 'değer' }],
      permissions: ['MANAGE_SERVER'], serverOnly: true,
    },
    async run(ctx) {
      const { islem, deger } = ctx.args;
      const map: Record<string, () => Record<string, unknown>> = {
        ac: () => ({ enabled: true }), kapat: () => ({ enabled: false }),
        davet: () => ({ blockInvites: onOff(deger ?? 'ac') }), kisaltici: () => ({ blockShorteners: onOff(deger ?? 'ac') }),
        risk: () => ({ maxRisk: Math.max(10, Math.min(100, Number(deger) || 60)) }),
        islem: () => { if (!['delete', 'delete_warn', 'delete_timeout'].includes(deger)) throw new UserError('delete / delete_warn / delete_timeout'); return { action: deger }; },
      };
      if (map[islem]) await patchGuard(ctx.serverId!, 'linkguard', map[islem]());
      const g = (await getGuard(ctx.serverId!)).linkguard;
      const wl = [...(await whitelist(ctx.serverId!))].filter((d) => d !== '__init__');
      return ctx.reply({ embeds: [embed().title('🔗 Link & Phishing Engeli').color(g.enabled ? COLORS.success : COLORS.muted)
        .field('Durum', g.enabled ? '🟢 Aktif' : '⚪ Kapalı', true).field('Davet linkleri', g.blockInvites ? 'engelli' : 'serbest', true)
        .field('Kısaltıcılar', g.blockShorteners ? 'engelli' : 'analiz edilir', true).field('Risk eşiği', String(g.maxRisk), true)
        .field('İşlem', g.action, true).field('Beyaz liste', wl.length ? wl.slice(0, 30).join(', ') : '—').build()] });
    },
  },
  {
    meta: {
      name: 'beyaz-liste', aliases: ['whitelist', 'izinli-site'], category: 'guvenlik', description: 'Link beyaz listesi: ekle/sil <alan adı>',
      keywords: ['izin ver site', 'link izni'],
      args: [{ name: 'islem', type: 'string', required: true, description: 'ekle/sil', choices: ['ekle', 'sil'] }, { name: 'alan', type: 'string', required: true, description: 'alan adı' }],
      permissions: ['MANAGE_SERVER'], serverOnly: true,
    },
    async run(ctx) {
      const d = dom(ctx.args.alan);
      if (ctx.args.islem === 'ekle') await addWhitelist(ctx.serverId!, d, ctx.author.id); else await removeWhitelist(ctx.serverId!, d);
      return ctx.reply(`✅ \`${d}\` beyaz listeden ${ctx.args.islem === 'ekle' ? 'eklendi' : 'çıkarıldı'}.`);
    },
  },
  {
    meta: {
      name: 'muaf-rol', aliases: ['exempt'], category: 'guvenlik', description: 'Rolü korumalardan muaf tutar: ekle/sil <rol> [link|spam|kufur|all]',
      args: [{ name: 'islem', type: 'string', required: true, description: 'ekle/sil', choices: ['ekle', 'sil'] }, { name: 'rol', type: 'role', required: true, description: 'Rol' }, { name: 'kapsam', type: 'string', description: 'link/spam/kufur/all', choices: ['link', 'spam', 'kufur', 'all'] }],
      permissions: ['MANAGE_SERVER'], serverOnly: true,
    },
    async run(ctx) {
      await setExempt(ctx.serverId!, ctx.args.rol, ctx.args.kapsam ?? 'all', ctx.args.islem === 'ekle');
      return ctx.reply(`✅ <@&${ctx.args.rol}> → muafiyet ${ctx.args.islem === 'ekle' ? 'verildi' : 'kaldırıldı'} (${ctx.args.kapsam ?? 'all'}).`);
    },
  },
  {
    meta: {
      name: 'kara-liste', aliases: ['blacklist'], category: 'guvenlik', description: 'Alan adını küresel kara listeye ekler (bot sahibi)',
      args: [{ name: 'alan', type: 'string', required: true, description: 'alan adı' }], ownerOnly: true,
    },
    async run(ctx) { const d = dom(ctx.args.alan); await addManual(d); return ctx.reply(`⛔ \`${d}\` kara listeye eklendi.`); },
  },
  {
    meta: {
      name: 'link-kontrol', aliases: ['urlcheck', 'linkkontrol'], category: 'guvenlik', description: 'Bir linkin güvenlik analizini gösterir',
      keywords: ['link güvenli mi', 'site güvenli mi', 'phishing'],
      args: [{ name: 'url', type: 'string', required: true, description: 'Link' }], cooldownMs: 5000,
    },
    async run(ctx) {
      const wl = ctx.serverId ? await whitelist(ctx.serverId) : new Set<string>();
      const v = await analyze(ctx.args.url.includes('://') ? ctx.args.url : 'http://' + ctx.args.url, { blockInvites: false, blockShorteners: false, resolveRedirects: true }, wl);
      const c = v.risk >= 60 ? COLORS.danger : v.risk >= 25 ? COLORS.warn : COLORS.success;
      return ctx.reply({ embeds: [embed().color(c).title(`🔎 Link analizi: ${v.domain}`).field('Risk', `${v.risk}/100`, true)
        .field('Son hedef', v.finalUrl ?? 'yönlendirme yok', true).field('Bulgular', v.reasons.join('\n') || 'Şüpheli bir şey görmedim.').build()] });
    },
  },
  {
    meta: {
      name: 'alarm-kanali', aliases: ['alertkanal'], category: 'guvenlik', description: 'Acil durum bildirimlerinin gideceği kanal',
      args: [{ name: 'kanal', type: 'channel', required: true, description: 'Kanal' }], permissions: ['MANAGE_SERVER'], serverOnly: true,
    },
    async run(ctx) { await updateServer(ctx.serverId!, { alert_channel_id: ctx.args.kanal }); return ctx.reply(`🚨 Acil durum kanalı: <#${ctx.args.kanal}>`); },
  },
];
