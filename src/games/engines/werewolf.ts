/**
 * VAMPİR-KÖYLÜ (sosyal çıkarım) — durum makinesi:
 *   __init(rol dağıt, DM) → GECE → GÜNDÜZ(oylama) → GECE … → bitiş
 * Gizlilik: Gece HERKES bir hedef butonuna basar (köylünün tıklaması etkisizdir) → kimin rolü ne, tıklamalardan anlaşılmaz.
 * Buton tıklamaları kanalda görünmez; sonuçlar yalnızca anlatıcı (bot) tarafından duyurulur.
 * Zaman aşımı: faz süresi dolunca "__tick" ile faz kendiliğinden ilerler.
 */
import { shuffle, rng } from '../../core/util.js';
import { btn, COLORS, embed } from '../../tebhos/embed.js';
import type { ActionRow } from '../../tebhos/types.js';
import type { GameEngine, StepResult } from '../types.js';

type Role = 'vampir' | 'doktor' | 'gozcu' | 'koylu';
interface S {
  roles: Record<string, Role>; alive: string[]; phase: 'gece' | 'gunduz'; day: number;
  acts: Record<string, string>; votes: Record<string, string>; deadline: number; story: string[]; speed: string;
}
const ROLE_TR: Record<Role, string> = { vampir: '🧛 Vampir', doktor: '🩺 Doktor', gozcu: '🔮 Gözcü', koylu: '🧑‍🌾 Köylü' };
const DESC: Record<Role, string> = {
  vampir: 'Her gece diğer vampirlerle bir kurban seçersiniz. Gündüz köylü gibi davranın.',
  doktor: 'Her gece birini (kendiniz dahil) vampir saldırısından korursunuz.',
  gozcu: 'Her gece birinin vampir olup olmadığını öğrenirsiniz (DM ile).',
  koylu: 'Gece bir butona basın (etkisiz, sadece rolünüzü gizler). Gündüz vampirleri bulun ve oylayın.',
};
const dur = (s: S) => (s.phase === 'gece' ? (s.speed === 'hizli' ? 30 : 60) : s.speed === 'hizli' ? 60 : 120) * 1000;

function check(s: S): StepResult<S>['finished'] | undefined {
  const v = s.alive.filter((u) => s.roles[u] === 'vampir');
  const others = s.alive.length - v.length;
  const reveal = Object.entries(s.roles).map(([u, r]) => `<@${u}>: ${ROLE_TR[r]}`).join('\n');
  if (!v.length) return { winners: Object.keys(s.roles).filter((u) => s.roles[u] !== 'vampir'), summary: `🌅 Köy kazandı!\n${reveal}` };
  if (v.length >= others) return { winners: Object.keys(s.roles).filter((u) => s.roles[u] === 'vampir'), summary: `🩸 Vampirler kazandı!\n${reveal}` };
  return undefined;
}

function resolveNight(s: S): StepResult<S> {
  const dms: { userId: string; content: string }[] = [];
  const tally: Record<string, number> = {};
  let saved: string | undefined;
  for (const [u, t] of Object.entries(s.acts)) {
    if (!s.alive.includes(u)) continue;
    if (s.roles[u] === 'vampir') tally[t] = (tally[t] ?? 0) + 1;
    if (s.roles[u] === 'doktor') saved = t;
    if (s.roles[u] === 'gozcu') dms.push({ userId: u, content: `🔮 Vizyonunuz: <@${t}> **${s.roles[t] === 'vampir' ? 'bir VAMPİR' : 'vampir değil'}**.` });
  }
  const victim = Object.entries(tally).sort((a, b) => b[1] - a[1])[0]?.[0];
  if (victim && victim !== saved) { s.alive = s.alive.filter((u) => u !== victim); s.story.push(`🌙 ${s.day}. gece: <@${victim}> kanı çekilmiş halde bulundu.`); }
  else s.story.push(`🌙 ${s.day}. gece: ${victim ? 'Doktor bir hayat kurtardı!' : 'Sessiz bir gece geçti.'}`);
  s.phase = 'gunduz'; s.acts = {}; s.votes = {}; s.deadline = Date.now() + dur(s);
  const fin = check(s);
  return fin ? { state: s, finished: fin, dms } : { state: s, dms, tickInMs: dur(s) };
}

function resolveDay(s: S): StepResult<S> {
  const tally: Record<string, number> = {};
  for (const [u, t] of Object.entries(s.votes)) if (s.alive.includes(u) && t !== 'pas') tally[t] = (tally[t] ?? 0) + 1;
  const sorted = Object.entries(tally).sort((a, b) => b[1] - a[1]);
  if (sorted.length && (sorted.length === 1 || sorted[0][1] > sorted[1][1]) && sorted[0][1] > s.alive.length / 2 - 0.5) {
    const out = sorted[0][0];
    s.alive = s.alive.filter((u) => u !== out);
    s.story.push(`☀️ ${s.day}. gün: Köy <@${out}> kişisini sürgün etti. O bir **${ROLE_TR[s.roles[out]]}** idi.`);
  } else s.story.push(`☀️ ${s.day}. gün: Köy karar veremedi.`);
  s.phase = 'gece'; s.day++; s.acts = {}; s.votes = {}; s.deadline = Date.now() + dur(s);
  const fin = check(s);
  return fin ? { state: s, finished: fin } : { state: s, tickInMs: dur(s) };
}

const engine: GameEngine<S> = {
  type: 'werewolf', idleMs: 45 * 6e4,
  init(ctx) {
    const r = rng(ctx.seed);
    const ps = shuffle(ctx.players, r);
    const cfg = ctx.params.roles as Record<string, number>;
    const roles: Record<string, Role> = {};
    let i = 0;
    for (const [role, n] of Object.entries(cfg)) for (let k = 0; k < n && i < ps.length; k++) roles[ps[i++]] = role as Role;
    for (; i < ps.length; i++) roles[ps[i]] = 'koylu';
    return { roles, alive: [...ctx.players], phase: 'gece', day: 1, acts: {}, votes: {}, deadline: 0, story: [], speed: ctx.params.speed };
  },
  render(s) {
    const left = Math.max(0, Math.round((s.deadline - Date.now()) / 1000));
    const pending = s.alive.filter((u) => !(s.phase === 'gece' ? s.acts[u] : s.votes[u])).length;
    const rows: ActionRow[] = [];
    const targets = s.alive.map((u, i) => btn(u, `${i + 1}`, s.phase === 'gece' ? 'secondary' : 'danger'));
    for (let i = 0; i < targets.length && rows.length < 4; i += 5) rows.push(targets.slice(i, i + 5));
    if (s.phase === 'gunduz' && rows.length < 4) rows.push([btn('pas', 'Oy kullanma', 'secondary')]);
    const list = s.alive.map((u, i) => `**${i + 1}.** <@${u}>`).join('\n');
    return {
      embeds: [embed().color(s.phase === 'gece' ? COLORS.purple : COLORS.warn).title(s.phase === 'gece' ? `🌙 ${s.day}. Gece` : `☀️ ${s.day}. Gün — Oylama`)
        .desc((s.phase === 'gece' ? 'Herkes gizlice bir numaraya bassın. (Köylülerin seçimi etkisizdir.)' : 'Tartışın ve sürgün edilecek kişiye oy verin.') + `\n\n${list}`)
        .field('Hikâye', s.story.slice(-4).join('\n') || 'Köyde huzursuz bir sessizlik var…').footer(`⏳ ${left} sn · Bekleyen: ${pending}`).build()],
      components: rows,
    };
  },
  onAction(s, a) {
    if (a.value === '__init') {
      s.deadline = Date.now() + dur(s);
      const vamps = Object.keys(s.roles).filter((u) => s.roles[u] === 'vampir');
      const dms = Object.entries(s.roles).map(([u, r]) => ({ userId: u, content: `🎭 Rolünüz: **${ROLE_TR[r]}**\n${DESC[r]}${r === 'vampir' && vamps.length > 1 ? `\nDiğer vampirler: ${vamps.filter((x) => x !== u).map((x) => `<@${x}>`).join(', ')}` : ''}` }));
      return { state: s, dms, tickInMs: dur(s) };
    }
    if (a.value === '__tick') {
      if (Date.now() < s.deadline - 1000) return { state: s, ignore: true }; // eski zamanlayıcı
      return s.phase === 'gece' ? resolveNight(s) : resolveDay(s);
    }
    if (!s.alive.includes(a.userId)) return { state: s, ignore: true };
    if (s.phase === 'gece') {
      if (!s.alive.includes(a.value)) return { state: s, ignore: true };
      s.acts[a.userId] = a.value;
      return s.alive.every((u) => s.acts[u]) ? resolveNight(s) : { state: s };
    }
    if (!s.alive.includes(a.value) && a.value !== 'pas') return { state: s, ignore: true };
    s.votes[a.userId] = a.value;
    return s.alive.every((u) => s.votes[u]) ? resolveDay(s) : { state: s };
  },
};
export default engine;
