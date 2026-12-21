/** Prosedürel metin RPG: tohumdan oda dizisi üretilir → aynı varyant sonsuz farklı macera */
import { pick, rng } from '../../core/util.js';
import { btn, COLORS, embed } from '../../tebhos/embed.js';
import type { GameEngine } from '../types.js';

type RoomKind = 'canavar' | 'hazine' | 'tuzak' | 'dinlenme' | 'tuccar' | 'boss';
interface Foe { name: string; hp: number; atk: number }
interface S { rooms: RoomKind[]; i: number; hp: number; maxHp: number; atk: number; gold: number; potions: number; foe?: Foe; log: string[]; theme: string; seed: number; mult: number; resolved: boolean }

const FOES: Record<string, string[]> = {
  zindan: ['İskelet', 'Goblin', 'Dev Fare', 'Ork', 'Hayalet'], 'uzay-istasyonu': ['Sapık Droid', 'Chitauri Askeri', 'Uzaylı Böcek', 'Güvenlik Taretı'],
  'stark-kulesi': ['Bozuk Iron Legion', 'Hydra Ajanı', 'AIM Robotu', 'Ultron Prototipi'], 'buyulu-orman': ['Kurt', 'Orman Cini', 'Zehirli Sarmaşık', 'Troll'],
  sokovia: ['Ultron Dronu', 'Paralı Asker', 'Hydra Teknisyeni'], wakanda: ['Sınır Muhafızı', 'Gergedan Süvarisi', 'Killmonger Yandaşı'],
  'kiyamet-sehri': ['Mutant', 'Yağmacı', 'Radyoaktif Köpek'], 'korsan-adasi': ['Korsan', 'Dev Yengeç', 'Lanetli Tayfa'],
};
const BOSS: Record<string, string> = { zindan: 'Ejderha', 'uzay-istasyonu': 'Ebony Maw', 'stark-kulesi': 'Ultron', 'buyulu-orman': 'Kadim Ent', sokovia: 'Ultron Prime', wakanda: 'Killmonger', 'kiyamet-sehri': 'Kıyamet Lordu', 'korsan-adasi': 'Kaptan Kara Sakal' };
const MULT: Record<string, number> = { acemi: 0.7, kahraman: 1, efsane: 1.4, kabus: 1.9 };

function enter(s: S, r: () => number) {
  const k = s.rooms[s.i];
  s.resolved = false; s.foe = undefined;
  if (k === 'canavar' || k === 'boss') {
    const lvl = 1 + s.i * 0.35;
    s.foe = k === 'boss' ? { name: `👑 ${BOSS[s.theme]}`, hp: Math.round(60 * lvl * s.mult), atk: Math.round(9 * lvl * s.mult) }
      : { name: pick(FOES[s.theme] ?? FOES.zindan, r), hp: Math.round((14 + r() * 12) * lvl * s.mult), atk: Math.round((3 + r() * 4) * lvl * s.mult) };
    s.log.push(`⚔️ Bir **${s.foe.name}** belirdi! (❤️ ${s.foe.hp})`);
  } else if (k === 'hazine') { const g = Math.round(10 + r() * 30 * (1 + s.i / 4)); s.gold += g; s.log.push(`💰 ${g} altın buldunuz.`); if (r() < 0.35) { s.potions++; s.log.push('🧪 Bir iksir de vardı!'); } s.resolved = true; }
  else if (k === 'tuzak') { const d = Math.round((5 + r() * 10) * s.mult); s.hp -= d; s.log.push(`🪤 Tuzak! ${d} hasar.`); s.resolved = true; }
  else if (k === 'dinlenme') { const h = Math.round(s.maxHp * 0.3); s.hp = Math.min(s.maxHp, s.hp + h); s.log.push(`🔥 Kamp ateşi: +${h} can.`); s.resolved = true; }
  else { s.log.push('🧙 Bir tüccar: 25 altına iksir, 60 altına +3 saldırı.'); s.resolved = true; }
}

const engine: GameEngine<S> = {
  type: 'dungeon', idleMs: 30 * 6e4,
  init(ctx) {
    const r = rng(ctx.seed);
    const len = ctx.params.length as number;
    const kinds: RoomKind[] = ['canavar', 'canavar', 'hazine', 'tuzak', 'dinlenme', 'tuccar', 'canavar'];
    const rooms = Array.from({ length: len - 1 }, () => pick(kinds, r));
    rooms[0] = 'canavar'; rooms.push('boss');
    const party = Math.max(1, ctx.players.length);
    const s: S = { rooms, i: 0, hp: 60 + party * 20, maxHp: 60 + party * 20, atk: 8 + party * 2, gold: 0, potions: 2, log: [], theme: ctx.params.theme, seed: ctx.seed, mult: MULT[ctx.params.diff] ?? 1, resolved: false };
    enter(s, r);
    return s;
  },
  render(s) {
    const bar = (v: number, m: number) => '█'.repeat(Math.max(0, Math.round((v / m) * 10))) + '░'.repeat(10 - Math.max(0, Math.round((v / m) * 10)));
    const btns = s.foe && !s.resolved
      ? [btn('saldir', 'Saldır', 'danger', '⚔️'), btn('savun', 'Savun', 'secondary', '🛡️'), btn('iksir', `İksir (${s.potions})`, 'success', '🧪'), btn('kac', 'Kaç', 'secondary', '🏃')]
      : [btn('ilerle', 'İlerle', 'primary', '➡️'), btn('iksir', `İksir (${s.potions})`, 'success', '🧪'), ...(s.rooms[s.i] === 'tuccar' ? [btn('al-iksir', 'İksir al (25)', 'secondary', '🧪'), btn('al-silah', 'Silah (+3, 60)', 'secondary', '🗡️')] : [])];
    return {
      embeds: [embed().color(s.foe && !s.resolved ? COLORS.danger : COLORS.jarvis).title(`🗺️ ${s.theme} — Oda ${s.i + 1}/${s.rooms.length}`)
        .desc(`❤️ ${bar(s.hp, s.maxHp)} ${s.hp}/${s.maxHp}   ⚔️ ${s.atk}   💰 ${s.gold}${s.foe && !s.resolved ? `\n\n**${s.foe.name}** ❤️ ${s.foe.hp}  ⚔️ ${s.foe.atk}` : ''}`)
        .field('Günlük', s.log.slice(-6).join('\n') || '—').footer(`Tohum #${s.seed}`).build()],
      components: [btns],
    };
  },
  onAction(s, a, ctx) {
    if (a.value === '__init') return { state: s, rerender: false };
    if (!ctx.players.includes(a.userId)) return { state: s, ignore: true };
    const r = rng(s.seed + s.i * 7919 + s.log.length);
    const lose = () => ({ state: s, finished: { winners: [] as string[], summary: `💀 Ekip ${s.i + 1}. odada düştü. Toplanan altın: ${s.gold}` } });
    switch (a.value) {
      case 'iksir':
        if (s.potions <= 0) return { state: s, notice: 'İksir kalmadı.', rerender: false };
        s.potions--; s.hp = Math.min(s.maxHp, s.hp + 35); s.log.push('🧪 +35 can.');
        break;
      case 'al-iksir': if (s.rooms[s.i] !== 'tuccar' || s.gold < 25) return { state: s, ignore: true }; s.gold -= 25; s.potions++; s.log.push('🧪 İksir alındı.'); break;
      case 'al-silah': if (s.rooms[s.i] !== 'tuccar' || s.gold < 60) return { state: s, ignore: true }; s.gold -= 60; s.atk += 3; s.log.push('🗡️ Saldırı +3.'); break;
      case 'saldir': case 'savun': case 'kac': {
        if (!s.foe || s.resolved) return { state: s, ignore: true };
        if (a.value === 'kac') {
          if (s.rooms[s.i] === 'boss') return { state: s, notice: 'Boss\'tan kaçılmaz!', rerender: false };
          if (r() < 0.5) { s.log.push('🏃 Kaçtınız.'); s.resolved = true; break; }
          s.log.push('🏃 Kaçamadınız!');
        }
        if (a.value === 'saldir') {
          const crit = r() < 0.15;
          const dmg = Math.round(s.atk * (0.8 + r() * 0.5) * (crit ? 2 : 1));
          s.foe.hp -= dmg; s.log.push(`⚔️ <@${a.userId}> ${dmg} hasar verdi${crit ? ' (KRİTİK!)' : ''}.`);
          if (s.foe.hp <= 0) {
            const g = Math.round(8 + r() * 15 * (1 + s.i / 3));
            s.gold += g; s.log.push(`☠️ ${s.foe.name} yenildi! +${g} altın`); s.resolved = true;
            if (s.rooms[s.i] === 'boss') return { state: s, finished: { winners: ctx.players, summary: `🏆 ${s.foe.name} devrildi! Toplam altın: ${s.gold}`, points: Object.fromEntries(ctx.players.map((p) => [p, s.gold])) } };
            break;
          }
        }
        const fd = Math.round(s.foe.atk * (0.7 + r() * 0.6) * (a.value === 'savun' ? 0.35 : 1));
        s.hp -= fd; s.log.push(`💥 ${s.foe.name} ${fd} hasar verdi.`);
        if (s.hp <= 0) return lose();
        break;
      }
      case 'ilerle':
        if (s.foe && !s.resolved) return { state: s, ignore: true };
        s.i++;
        enter(s, r);
        if (s.hp <= 0) return lose();
        break;
      default: return { state: s, ignore: true };
    }
    return { state: s };
  },
};
export default engine;
