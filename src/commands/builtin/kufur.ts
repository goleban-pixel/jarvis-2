import { updateServer } from '../../core/settings.js';
import { detectProfanity } from '../../security/profanity.js';
import { kufurCfg } from '../../security/profanityGuard.js';
import { COLORS, embed } from '../../tebhos/embed.js';
import type { CommandModule } from '../types.js';
import { UserError } from '../types.js';

export const commands: CommandModule[] = [
  {
    meta: {
      name: 'kufur-engel', aliases: ['kufurengel', 'küfür-engel', 'kufur', 'küfür', 'kufur-filtresi'], category: 'guvenlik',
      description: 'Küfür engeli: durum | ac | kapat | hafif ac/kapat | yetkili ac/kapat | ekle <kelime> | sil <kelime> | test <metin>',
      keywords: ['küfür engeli', 'argo', 'hakaret', 'küfür filtresi'],
      args: [
        { name: 'islem', type: 'string', required: true, description: 'durum/ac/kapat/hafif/ekle/sil/test', choices: ['durum', 'ac', 'kapat', 'hafif', 'yetkili', 'ekle', 'sil', 'test'] },
        { name: 'deger', type: 'text', description: 'kelime / metin / ac-kapat' },
      ],
      permissions: ['MANAGE_SERVER'], serverOnly: true,
    },
    async run(ctx) {
      const { islem } = ctx.args;
      const deger = String(ctx.args.deger ?? '').trim();
      const cur = await kufurCfg(ctx.serverId!);
      const save = (patch: Partial<typeof cur>) => updateServer(ctx.serverId!, { settings: { kufur: { ...cur, ...patch } } });
      if (islem === 'test') {
        if (!deger) throw new UserError('Kullanım: `!jarvis kufur-engel test <metin>`');
        const h = detectProfanity(deger, { extra: cur.words, allowMild: !cur.mild });
        return ctx.reply(h ? `🚫 Engellenirdi (yakalanan: \`${h.match}\`)` : '✅ Temiz, engellenmezdi.');
      }
      if (islem === 'ac' || islem === 'kapat') await save({ enabled: islem === 'ac' });
      if (islem === 'yetkili') await save({ staff: ['ac', 'aç', 'evet', 'on'].includes(deger.toLocaleLowerCase('tr-TR')) });
      if (islem === 'hafif') await save({ mild: !['kapat', 'hayir', 'hayır', 'off'].includes(deger.toLocaleLowerCase('tr-TR')) });
      if (islem === 'ekle' || islem === 'sil') {
        const w = deger.toLocaleLowerCase('tr-TR');
        if (!w || w.length < 2) throw new UserError('En az 2 harfli bir kelime yazın.');
        const words = islem === 'ekle' ? [...new Set([...cur.words, w])].slice(0, 300) : cur.words.filter((x) => x !== w);
        await save({ words });
        return ctx.reply(islem === 'ekle' ? `✅ \`${w}\` küfür listesine eklendi (harf oyunlarıyla yazılsa da yakalanır).` : `✅ \`${w}\` listeden çıkarıldı.`);
      }
      const c = await kufurCfg(ctx.serverId!);
      return ctx.reply({ embeds: [embed().color(c.enabled ? COLORS.success : COLORS.muted).title('🤬 Küfür Engeli')
        .field('Durum', c.enabled ? '🟢 Açık' : '⚪ Kapalı', true)
        .field('Hafif hakaretler (mal, gerizekalı)', c.mild ? 'engelleniyor' : 'serbest', true)
        .field('Yetkililer', c.staff ? 'denetleniyor' : 'muaf (yetkili ac ile dahil edilir)', true)
        .field('Sunucuya özel kelimeler', c.words.length ? String(c.words.length) : 'yok', true)
        .field('Ceza', '1-2: uyarı · 3: 10 dk susturma · 5+: 1 saat (1 saat içinde)')
        .field('Yakaladığı hileler', 'a-n-a-n-ı · s.i.k · a m k · s1kt1r · siiiik · ＡＭＫ · amq · görünmez karakter · düzenleyerek küfür ekleme')
        .footer('Muaf rol: !jarvis muaf-rol ekle @rol kufur').build()] });
    },
  },
];
