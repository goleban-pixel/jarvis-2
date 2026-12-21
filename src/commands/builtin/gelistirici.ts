import { q } from '../../core/db.js';
import { redis } from '../../core/redis.js';
import { syncBlacklist } from '../../security/blacklistSync.js';
import { K } from '../../core/redis.js';
import { embed } from '../../tebhos/embed.js';
import { registry } from '../registry.js';
import { CATEGORIES, type Category, type CommandModule } from '../types.js';
import { UserError } from '../types.js';

export const commands: CommandModule[] = [
  {
    meta: { name: 'komut-sayisi', aliases: ['cmdcount'], category: 'gelistirici', description: 'Kategori bazında komut sayıları' },
    async run(ctx) {
      const lines = (Object.keys(CATEGORIES) as Category[]).map((c) => `${CATEGORIES[c]}: ${registry.byCategory(c).length}`);
      return ctx.reply({ embeds: [embed().title(`📦 ${registry.size} komut`).desc(lines.join('\n')).build()] });
    },
  },
  {
    meta: { name: 'kara-liste-guncelle', aliases: ['blsync'], category: 'gelistirici', description: 'Phishing kara listesini şimdi eşitler', ownerOnly: true },
    async run(ctx) {
      await redis.del('jv:lock:blacklist');
      await syncBlacklist();
      return ctx.reply(`🛡️ Kara liste güncellendi: ${await redis.scard(K.blacklist())} alan adı.`);
    },
  },
  {
    meta: { name: 'saglik', aliases: ['health', 'sağlık'], category: 'gelistirici', description: 'Altyapı sağlık kontrolü', ownerOnly: true },
    async run(ctx) {
      const t1 = Date.now(); await q('SELECT 1'); const db = Date.now() - t1;
      const t2 = Date.now(); await redis.ping(); const rd = Date.now() - t2;
      const { rows } = await q(`SELECT (SELECT count(*) FROM memories)::int AS mem, (SELECT count(*) FROM audit_logs WHERE created_at > now() - interval '1 day')::int AS logs`);
      return ctx.reply({ embeds: [embed().title('🩺 Sağlık').field('PostgreSQL', `${db} ms`, true).field('Redis', `${rd} ms`, true)
        .field('Hafıza kaydı', String(rows[0].mem), true).field('24s log', String(rows[0].logs), true).build()] });
    },
  },
  {
    meta: {
      name: 'ozel-komut', aliases: ['customcmd', 'özel-komut'], category: 'araclar', description: 'Sunucuya özel yanıt komutu: ozel-komut ekle <ad> <metin> | sil <ad> | liste. Metinde {kullanici} ve {sunucu} kullanılabilir.',
      args: [{ name: 'islem', type: 'string', required: true, description: 'ekle/sil/liste', choices: ['ekle', 'sil', 'liste'] }, { name: 'ad', type: 'string', description: 'komut adı' }, { name: 'metin', type: 'text', description: 'yanıt' }],
      permissions: ['MANAGE_SERVER'], serverOnly: true,
    },
    async run(ctx) {
      const { islem, ad, metin } = ctx.args;
      if (islem === 'liste') {
        const { rows } = await q(`SELECT name FROM custom_commands WHERE server_id = $1 ORDER BY name`, [ctx.serverId]);
        return ctx.reply(rows.length ? rows.map((r) => `\`${r.name}\``).join(' ') : 'Özel komut yok.');
      }
      if (!ad) throw new UserError('Komut adı gerekli.');
      const name = String(ad).toLowerCase();
      if (registry.resolve(name)) throw new UserError('Bu ad yerleşik bir komutla çakışıyor.');
      if (islem === 'ekle') {
        if (!metin) throw new UserError('Yanıt metni gerekli.');
        await q(`INSERT INTO custom_commands (server_id, name, template, params, created_by) VALUES ($1,$2,'text',$3,$4)
                 ON CONFLICT (server_id, name) DO UPDATE SET params = EXCLUDED.params`, [ctx.serverId, name, JSON.stringify({ text: metin }), ctx.author.id]);
      } else await q(`DELETE FROM custom_commands WHERE server_id = $1 AND name = $2`, [ctx.serverId, name]);
      await redis.del(`jv:cache:cc:${ctx.serverId}`);
      return ctx.reply(`✅ \`${name}\` ${islem === 'ekle' ? 'kaydedildi' : 'silindi'}.`);
    },
  },
];
