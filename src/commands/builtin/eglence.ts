import { q } from '../../core/db.js';
import { GAMES, getGame, searchGames } from '../../games/catalog.js';
import { endInChannel, startGame } from '../../games/manager.js';
import { embed } from '../../tebhos/embed.js';
import type { CommandModule } from '../types.js';
import { UserError } from '../types.js';

const CAT_TR: Record<string, string> = { bilgi: '🧠 Bilgi', kelime: '🔤 Kelime', rpg: '🗺️ RPG', masa: '♟️ Masa', kart: '🃏 Kart', strateji: '🧮 Strateji', sosyal: '🧛 Sosyal', refleks: '⚡ Refleks' };

export const commands: CommandModule[] = [
  {
    meta: {
      name: 'oyun', aliases: ['oyna', 'game', 'play'], category: 'eglence', description: 'Oyun başlatır: oyun <kimlik veya arama> (örn. "oyun marvel trivia", "oyun xox", "oyun vampir")',
      keywords: ['oyun başlat', 'oynayalım', 'trivia', 'satranç', 'adam asmaca', 'vampir köylü', 'blackjack', 'xox'],
      args: [{ name: 'oyun', type: 'text', required: true, description: 'Oyun kimliği veya arama' }], serverOnly: true, cooldownMs: 3000,
    },
    async run(ctx) {
      const query = String(ctx.args.oyun);
      const aliases: Record<string, string> = { xox: 'mnk-3x3-3', 'dort bagla': 'mnk-7x6-4-g', 'dört bağla': 'mnk-7x6-4-g', gomoku: 'mnk-8x8-5', satranc: 'satranc-standart', satranç: 'satranc-standart', blackjack: 'blackjack-6', dama: 'dama', vampir: 'vampirkoylu-klasik-normal', 'vampir köylü': 'vampirkoylu-klasik-normal', 'adam asmaca': 'adamasmaca-karisik-6', tkm: 'tkm-klasik-3', bom: 'bom-7-50', zincir: 'zincir-2-2', 'kelime zinciri': 'zincir-2-2' };
      const def = getGame(aliases[query.toLocaleLowerCase('tr-TR')] ?? query) ?? searchGames(query, 1)[0];
      if (!def) throw new UserError('Böyle bir oyun bulamadım. `!jarvis oyunlar <arama>` ile göz atın.');
      try { await startGame(def.id, { serverId: ctx.serverId, channelId: ctx.channelId, hostId: ctx.author.id }); }
      catch (e) { throw new UserError((e as Error).message); }
    },
  },
  {
    meta: {
      name: 'oyunlar', aliases: ['oyun-listesi', 'games'], category: 'eglence', description: 'Oyun kataloğunda arar / kategorileri listeler',
      args: [{ name: 'arama', type: 'text', description: 'Arama (boş = özet)' }],
    },
    async run(ctx) {
      if (!ctx.args.arama) {
        const counts: Record<string, number> = {};
        for (const g of GAMES) counts[g.category] = (counts[g.category] ?? 0) + 1;
        return ctx.reply({ embeds: [embed().title(`🎮 Oyun Kataloğu — ${GAMES.length} oyun`).desc(Object.entries(counts).map(([c, n]) => `${CAT_TR[c]}: **${n}**`).join('\n') + '\n\nAra: `!jarvis oyunlar marvel` · Başlat: `!jarvis oyun <kimlik>`').build()] });
      }
      const res = searchGames(ctx.args.arama, 15);
      return ctx.reply({ embeds: [embed().title(`🔎 "${ctx.args.arama}"`).desc(res.map((g) => `\`${g.id}\` — ${g.name} (${g.minPlayers}-${g.maxPlayers} kişi)`).join('\n') || 'Sonuç yok.').build()] });
    },
  },
  {
    meta: { name: 'oyun-bitir', aliases: ['oyunbitir', 'stopgame'], category: 'eglence', description: 'Kanaldaki oyunu sonlandırır', serverOnly: true },
    async run(ctx) { return ctx.reply((await endInChannel(ctx.channelId, ctx.author.id)) ? '🏳️ Oyun sonlandırıldı.' : 'Bu kanalda aktif oyun yok.'); },
  },
  {
    meta: {
      name: 'oyun-istatistik', aliases: ['oyunstat', 'skorlar'], category: 'eglence', description: 'Oyun istatistikleriniz',
      args: [{ name: 'kullanici', type: 'user', description: 'Üye' }], serverOnly: true,
    },
    async run(ctx) {
      const u = ctx.args.kullanici ?? ctx.author.id;
      const { rows } = await q(`SELECT engine, played, wins, losses, points FROM game_stats WHERE server_id = $1 AND user_id = $2 ORDER BY points DESC`, [ctx.serverId, u]);
      return ctx.reply({ embeds: [embed().title('📊 Oyun istatistikleri').desc(`<@${u}>\n` + (rows.map((r) => `**${r.engine}** — ${r.played} oyun · ${r.wins}G/${r.losses}M · ${r.points} puan`).join('\n') || 'Henüz oyun yok.')).build()] });
    },
  },
];
