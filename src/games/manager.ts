/**
 * OYUN OTURUM YÖNETİCİSİ (durum makinesi)
 *  lobby ──(başlat / dolu)──▶ play ──(finished)──▶ done
 * - Oturum durumu Redis'te JSON (TTL = motorun idle süresi) → süreç yeniden başlasa da oyun sürer, yatay ölçeklenir.
 * - Oturum başına Redis kilidi: aynı anda gelen iki buton tıklaması yarış koşulu üretmez.
 * - Motorlar tembel yüklenir: hiç oynanmayan motorun kodu belleğe girmez.
 * - Buton kimliği: g:<oturum>:<değer>
 */
import { q } from '../core/db.js';
import { child } from '../core/logger.js';
import { K, redis } from '../core/redis.js';
import { sleep, uid } from '../core/util.js';
import { btn, COLORS, embed } from '../tebhos/embed.js';
import { rest } from '../tebhos/rest.js';
import type { Interaction, Message } from '../tebhos/types.js';
import { getGame } from './catalog.js';
import type { Action, GameCtx, GameDef, GameEngine, Render, Session } from './types.js';

const log = child('games');

const ENGINE_FILES: Record<string, string> = {
  trivia: './engines/trivia.js', hangman: './engines/hangman.js', scramble: './engines/scramble.js',
  numberguess: './engines/numberguess.js', mathrace: './engines/mathrace.js', mnk: './engines/mnk.js',
  chess: './engines/chess.js', dama: './engines/dama.js', blackjack: './engines/blackjack.js', rps: './engines/rps.js',
  werewolf: './engines/werewolf.js', dungeon: './engines/dungeon.js', nim: './engines/nim.js',
  bom: './engines/bom.js', zincir: './engines/zincir.js',
};
const engines = new Map<string, GameEngine>();
async function engine(type: string): Promise<GameEngine> {
  const hit = engines.get(type);
  if (hit) return hit;
  const file = ENGINE_FILES[type];
  if (!file) throw new Error(`motor yok: ${type}`);
  const mod = await import(file);
  engines.set(type, mod.default as GameEngine);
  return mod.default;
}

const ctxOf = (s: Session, def: GameDef): GameCtx => ({ def, players: s.players, seed: s.seed, params: def.params, serverId: s.serverId, channelId: s.channelId });

async function save(s: Session, idleMs: number) {
  s.updatedAt = Date.now();
  await redis.set(K.game(s.id), JSON.stringify(s), 'PX', idleMs);
  if (s.phase !== 'done') await redis.set(K.gameChannel(s.channelId), s.id, 'PX', idleMs);
  else await redis.del(K.gameChannel(s.channelId));
}
async function load(id: string): Promise<Session | null> {
  const raw = await redis.get(K.game(id));
  return raw ? JSON.parse(raw) : null;
}
async function withLock<T>(id: string, fn: () => Promise<T>): Promise<T | undefined> {
  for (let i = 0; i < 20; i++) {
    if (await redis.set(K.gameLock(id), '1', 'PX', 5000, 'NX')) {
      try { return await fn(); } finally { await redis.del(K.gameLock(id)); }
    }
    await sleep(100);
  }
  log.warn({ id }, 'oyun kilidi alınamadı');
  return undefined;
}

function lobbyView(s: Session, def: GameDef): Render {
  return {
    embeds: [embed().title(`🎮 ${def.name}`).desc(`${def.description}\n\n**Oyuncular (${s.players.length}/${def.maxPlayers}):** ${s.players.map((p) => `<@${p}>`).join(', ')}`)
      .footer(`En az ${def.minPlayers} oyuncu · Kurucu başlatır · ${def.id}`).build()],
    components: [[btn(`g:${s.id}:__join`, 'Katıl', 'primary', '➕'), btn(`g:${s.id}:__leave`, 'Ayrıl', 'secondary'), btn(`g:${s.id}:__start`, 'Başlat', 'success', '▶️'), btn(`g:${s.id}:__cancel`, 'İptal', 'danger')]],
  };
}

async function draw(s: Session, view: Render) {
  if (s.messageId) {
    await rest.edit(s.channelId, s.messageId, view).catch(async () => { s.messageId = (await rest.send(s.channelId, view)).id; });
  } else {
    s.messageId = (await rest.send(s.channelId, view)).id;
  }
}

export async function startGame(defId: string, o: { serverId?: string; channelId: string; hostId: string; seed?: number }): Promise<string> {
  const def = getGame(defId);
  if (!def) throw new Error('Bu kimlikte bir oyun bulamadım.');
  const existing = await redis.get(K.gameChannel(o.channelId));
  if (existing && (await load(existing))) throw new Error('Bu kanalda zaten süren bir oyun var. `!jarvis oyun-bitir` ile sonlandırabilirsiniz.');
  const eng = await engine(def.engine);
  const s: Session = {
    id: uid(), defId: def.id, serverId: o.serverId, channelId: o.channelId, hostId: o.hostId, players: [o.hostId],
    phase: def.minPlayers > 1 || def.maxPlayers > 1 ? 'lobby' : 'play', seed: o.seed ?? Math.floor(Math.random() * 2 ** 31), state: null,
    createdAt: Date.now(), updatedAt: Date.now(),
  };
  if (s.phase === 'play') {
    s.state = await eng.init(ctxOf(s, def));
    const r0 = await eng.onAction(s.state, { userId: s.hostId, kind: 'button', value: '__init' }, ctxOf(s, def));
    s.state = r0.state;
    if (r0.tickInMs) scheduleTick(s.id, r0.tickInMs);
  }
  await draw(s, s.phase === 'lobby' ? lobbyView(s, def) : decorate(s, eng.render(s.state, ctxOf(s, def))));
  await save(s, eng.idleMs ?? 30 * 6e4);
  return s.id;
}

/** Her oyun mesajına "Bitir" butonu ekler */
function decorate(s: Session, v: Render): Render {
  const comps = [...(v.components ?? [])];
  if (comps.length < 5 && s.phase === 'play') comps.push([btn(`g:${s.id}:__quit`, 'Oyunu bitir', 'danger', '🏳️')]);
  return { ...v, components: comps };
}

async function applyAction(id: string, a: Action, fromText = false): Promise<boolean> {
  let handled = false;
  await withLock(id, async () => {
    const s = await load(id);
    if (!s) return;
    const def = getGame(s.defId)!;
    const eng = await engine(def.engine);
    const idle = eng.idleMs ?? 30 * 6e4;

    // ---- Lobi (genel, tüm çok oyunculu oyunlar için ortak) ----
    if (s.phase === 'lobby') {
      if (fromText) return;
      handled = true;
      if (a.value === '__join' && !s.players.includes(a.userId) && s.players.length < def.maxPlayers) s.players.push(a.userId);
      else if (a.value === '__leave' && a.userId !== s.hostId) s.players = s.players.filter((p) => p !== a.userId);
      else if (a.value === '__cancel' && a.userId === s.hostId) { s.phase = 'done'; await draw(s, { embeds: [embed().color(COLORS.muted).desc('Oyun iptal edildi.').build()], components: [] }); await save(s, 6e4); return; }
      else if (a.value === '__start' && a.userId === s.hostId) {
        if (s.players.length < def.minPlayers) { await rest.send(s.channelId, `En az ${def.minPlayers} oyuncu gerekli.`); return; }
        s.phase = 'play';
        s.state = await eng.init(ctxOf(s, def));
        // başlangıçta motorun DM/zamanlayıcı ihtiyacı için boş bir "__init" adımı
        const r0 = await eng.onAction(s.state, { userId: s.hostId, kind: 'button', value: '__init' }, ctxOf(s, def));
        s.state = r0.state;
        for (const dm of r0.dms ?? []) await rest.dm(dm.userId, dm.content).catch(() => rest.send(s.channelId, `⚠️ <@${dm.userId}> DM kutunuz kapalı; rolünüzü gönderemedim.`));
        if (r0.tickInMs) scheduleTick(s.id, r0.tickInMs);
        await draw(s, decorate(s, eng.render(s.state, ctxOf(s, def))));
        await save(s, idle);
        return;
      }
      await draw(s, lobbyView(s, def));
      await save(s, idle);
      return;
    }
    if (s.phase !== 'play') return;

    if (a.value === '__quit') {
      if (a.userId !== s.hostId && !s.players.includes(a.userId)) return;
      handled = true;
      s.phase = 'done';
      await draw(s, { embeds: [embed().color(COLORS.muted).desc(`🏳️ Oyun <@${a.userId}> tarafından sonlandırıldı.`).build()], components: [] });
      await save(s, 6e4);
      return;
    }

    const r = await eng.onAction(s.state, a, ctxOf(s, def));
    if (r.ignore) return;
    handled = true;
    s.state = r.state;
    for (const dm of r.dms ?? []) await rest.dm(dm.userId, dm.content).catch(() => {});
    if (r.notice) await rest.send(s.channelId, r.notice).catch(() => {});
    if (r.finished) {
      s.phase = 'done';
      const v = eng.render(s.state, ctxOf(s, def));
      const fin = embed().color(COLORS.success).title('🏁 Oyun bitti')
        .desc(`${r.finished.summary ?? ''}\n${r.finished.winners.length ? `🏆 Kazanan: ${r.finished.winners.map((w) => (w === 'bot' ? 'J.A.R.V.I.S.' : `<@${w}>`)).join(', ')}` : 'Kazanan yok.'}`).build();
      await draw(s, { content: v.content, embeds: [...(v.embeds ?? []), fin], components: [] });
      await recordStats(s, def, r.finished).catch((e) => log.warn({ err: e.message }, 'istatistik yazılamadı'));
      await save(s, 6e4);
      return;
    }
    if (r.tickInMs) scheduleTick(s.id, r.tickInMs);
    if (r.rerender !== false) await draw(s, decorate(s, eng.render(s.state, ctxOf(s, def))));
    await save(s, idle);
  });
  return handled;
}

function scheduleTick(id: string, ms: number) {
  setTimeout(() => applyAction(id, { userId: 'system', kind: 'button', value: '__tick' }).catch((e) => log.error({ err: e }, 'tick hatası')), ms).unref();
}

async function recordStats(s: Session, def: GameDef, f: { winners: string[]; losers?: string[]; points?: Record<string, number> }) {
  if (!s.serverId) return;
  const humans = s.players.filter((p) => p !== 'bot');
  for (const u of humans) {
    const win = f.winners.includes(u) ? 1 : 0;
    const loss = f.losers?.includes(u) || (!win && f.winners.length) ? 1 : 0;
    await q(`INSERT INTO game_stats (server_id, user_id, engine, played, wins, losses, points) VALUES ($1,$2,$3,1,$4,$5,$6)
             ON CONFLICT (server_id, user_id, engine) DO UPDATE SET played = game_stats.played + 1, wins = game_stats.wins + $4,
             losses = game_stats.losses + $5, points = game_stats.points + $6`,
      [s.serverId, u, def.engine, win, loss, f.points?.[u] ?? win * 10]);
  }
}

export async function onInteraction(i: Interaction): Promise<boolean> {
  if (!i.customId.startsWith('g:')) return false;
  const [, id, ...rest_] = i.customId.split(':');
  if (i.token) await rest.ackInteraction(i.id, i.token).catch(() => {});
  await applyAction(id, { userId: i.user.id, kind: 'button', value: i.values?.[0] ?? rest_.join(':') });
  return true;
}

/** Kanalda aktif metin tabanlı oyun varsa mesajı ona iletir; işlendiyse true */
export async function onMessage(m: Message): Promise<boolean> {
  if (m.author.bot) return false;
  const id = await redis.get(K.gameChannel(m.channelId));
  if (!id) return false;
  const s = await load(id);
  if (!s || s.phase !== 'play') return false;
  const eng = await engine(getGame(s.defId)!.engine);
  if (!eng.acceptsText) return false;
  return applyAction(id, { userId: m.author.id, kind: 'text', value: m.content.trim() }, true);
}

export async function endInChannel(channelId: string, by: string) {
  const id = await redis.get(K.gameChannel(channelId));
  if (!id) return false;
  await applyAction(id, { userId: by, kind: 'button', value: '__quit' });
  await redis.del(K.gameChannel(channelId));
  return true;
}
