import { config } from '../config.js';
import { q } from '../core/db.js';
import { child } from '../core/logger.js';
import { hasPerms, isOwner, PERM_TR } from '../core/permissions.js';
import { K, redis } from '../core/redis.js';
import { allow } from '../core/slidingWindow.js';
import { getHitap } from '../core/settings.js';
import { fmtDuration, norm, parseChannelId, parseDuration, parseRoleId, parseUserId, uid } from '../core/util.js';
import { btn, COLORS, embed } from '../tebhos/embed.js';
import { rest } from '../tebhos/rest.js';
import type { Interaction, Message, MessagePayload } from '../tebhos/types.js';
import { registry } from './registry.js';
import { HANDLERS } from './templates/handlers.js';
import type { ArgSpec, CommandContext, CommandMeta } from './types.js';
import { UserError } from './types.js';

const log = child('dispatch');

/** Komut kullanımını dışarıya (log sistemi) bildirmek için kanca */
type UsageHook = (u: { serverId?: string; channelId: string; userId: string; command: string; args: unknown; ok: boolean; ms: number; via: string; error?: string }) => void;
type FallbackHook = (msg: Message, text: string) => Promise<void>;
type NLHook = (msg: Message, text: string) => Promise<{ meta: CommandMeta; args: Record<string, unknown> } | null>;

export const hooks: { usage?: UsageHook; chat?: FallbackHook; nl?: NLHook } = {};

/** "a b 'c d'" → ['a','b','c d'] */
export function splitArgs(s: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  for (const m of s.matchAll(re)) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

/** Argümanları ArgSpec'e göre ayrıştırır. Hem metin hem LLM'den gelen nesne için çalışır. */
export function parseArgs(specs: ArgSpec[] = [], raw: string[] | Record<string, unknown>): { args: Record<string, any>; rest: string } {
  const args: Record<string, any> = {};
  if (!Array.isArray(raw)) {
    for (const s of specs) {
      const v = raw[s.name];
      if (v === undefined || v === null || v === '') continue;
      args[s.name] = coerce(s, String(v));
      if (args[s.name] === null) throw new UserError(`\`${s.name}\` değeri anlaşılamadı: ${v}`);
    }
    checkRequired(specs, args);
    return { args, rest: '' };
  }
  const toks = [...raw];
  for (const s of specs) {
    if (s.type === 'text') { if (toks.length) args[s.name] = toks.splice(0).join(' '); continue; }
    if (!toks.length) break;
    const v = coerce(s, toks[0]);
    if (v === null) {
      if (s.required) throw new UserError(`\`${s.name}\` için geçersiz değer: \`${toks[0]}\` (${s.description})`);
      continue; // isteğe bağlı → atla, token'ı sonraki arg'a bırak
    }
    args[s.name] = v;
    toks.shift();
  }
  checkRequired(specs, args);
  return { args, rest: toks.join(' ') };
}

function coerce(s: ArgSpec, v: string): any {
  switch (s.type) {
    case 'user': return parseUserId(v);
    case 'channel': return parseChannelId(v);
    case 'role': return parseRoleId(v);
    case 'duration': return parseDuration(v);
    case 'number': { const n = Number(v.replace(',', '.')); return Number.isFinite(n) ? n : null; }
    case 'string': {
      if (s.choices && !s.choices.map(norm).includes(norm(v))) return null;
      return s.choices ? norm(v) : v;
    }
    case 'text': return v;
  }
}

function checkRequired(specs: ArgSpec[], args: Record<string, any>) {
  const missing = specs.filter((s) => s.required && args[s.name] === undefined);
  if (missing.length) throw new UserError(`Eksik bilgi: ${missing.map((m) => `\`${m.name}\` (${m.description})`).join(', ')}`);
}

export function usageLine(m: CommandMeta) {
  const p = config.BOT_PREFIXES[0];
  if (m.usage) return `${p} ${m.usage}`;
  const a = (m.args ?? []).map((x) => (x.required ? `<${x.name}>` : `[${x.name}]`)).join(' ');
  return `${p} ${m.name} ${a}`.trim();
}

/** Ortak yürütücü: izin, cooldown, çalıştırma, ölçüm, hata yönetimi */
export async function execute(meta: CommandMeta, base: Omit<CommandContext, 'args' | 'rest' | 'reply' | 'hitap'> & { reply?: CommandContext['reply'] }, parsed: { args: Record<string, any>; rest: string }) {
  const t = Date.now();
  const hitap = await getHitap(base.author.id, config.DEFAULT_HITAP);
  const reply = base.reply ?? ((p: MessagePayload | string) =>
    rest.send(base.channelId, typeof p === 'string' ? { content: p, replyTo: base.message.id } : { replyTo: base.message.id, ...p }));
  const ctx: CommandContext = { ...base, ...parsed, hitap, reply };

  let ok = false;
  let error: string | undefined;
  try {
    if (meta.ownerOnly && !isOwner(base.author.id)) throw new UserError('Bu protokol yalnızca bot sahibine açık, efendim.');
    if (meta.serverOnly && !base.serverId) throw new UserError('Bu komut yalnızca sunucularda çalışır.');
    if (!(await hasPerms(base.serverId, base.author.id, meta.permissions, base.member))) {
      throw new UserError(`Yetki seviyeniz yetersiz ${hitap.toLowerCase()}. Gerekli: ${(meta.permissions ?? []).map((p) => PERM_TR[p]).join(', ')}`);
    }
    if (meta.cooldownMs && !isOwner(base.author.id)) {
      const set = await redis.set(K.cooldown(meta.name, base.author.id), '1', 'PX', meta.cooldownMs, 'NX').catch(() => 'OK');
      if (!set) {
        const ttl = await redis.pttl(K.cooldown(meta.name, base.author.id));
        throw new UserError(`Sistemleri soğutuyorum, ${fmtDuration(Math.max(ttl, 1000))} sonra tekrar deneyin.`);
      }
    }
    if (meta.source?.kind === 'template') {
      const h = HANDLERS[meta.source.template];
      if (!h) throw new Error(`Şablon işleyicisi yok: ${meta.source.template}`);
      await h(meta.source.params, ctx);
    } else {
      const mod = await registry.module(meta);
      if (!mod) throw new Error(`Modül bulunamadı: ${meta.name}`);
      await mod.run(ctx);
    }
    ok = true;
  } catch (e) {
    if (e instanceof UserError) {
      error = e.message;
      await reply({ embeds: [embed().color(COLORS.warn).desc(`⚠️ ${e.message}`).footer(usageLine(meta)).build()] }).catch(() => {});
    } else {
      error = (e as Error).message;
      log.error({ err: e, cmd: meta.name }, 'komut hatası');
      await reply({ embeds: [embed().color(COLORS.danger).desc('🔧 Beklenmeyen bir arıza oluştu efendim; günlüklere kaydettim.').build()] }).catch(() => {});
    }
  } finally {
    hooks.usage?.({ serverId: base.serverId, channelId: base.channelId, userId: base.author.id, command: meta.name, args: parsed.args, ok, ms: Date.now() - t, via: base.via, error });
  }
  return ok;
}

/** Mesaj botu çağırıyor mu? → { text } (önek/mention/isim temizlenmiş) */
export function addressed(msg: Message, botUserId: string): { text: string; prefixed: boolean } | null {
  const c = msg.content.trim();
  const low = c.toLocaleLowerCase('tr-TR');
  for (const p of config.BOT_PREFIXES) {
    if (low.startsWith(p.toLocaleLowerCase('tr-TR') + ' ') || low === p.toLocaleLowerCase('tr-TR')) {
      return { text: c.slice(p.length).trim(), prefixed: true };
    }
  }
  const mentionRe = new RegExp(`^<@!?${botUserId}>\\s*`);
  if (botUserId && mentionRe.test(c)) return { text: c.replace(mentionRe, ''), prefixed: false };
  const name = config.BOT_NAME.toLocaleLowerCase('tr-TR');
  const m = low.match(new RegExp(`^(hey\\s+|hey,\\s*)?${name}[,!:\\s]+`));
  if (m) return { text: c.slice(m[0].length).trim(), prefixed: false };
  if (low === name || low === `hey ${name}`) return { text: '', prefixed: false };
  return null;
}

export async function handleMessage(msg: Message, botUserId: string) {
  if (msg.author.bot) return;
  const a = addressed(msg, botUserId);
  if (!a) return;
  // Kullanıcı başı genel hız sınırı: 10 sn'de 8 istek (sel/flood koruması); aşan sessizce yok sayılır
  if (!isOwner(msg.author.id) && !(await allow(redis, K.rate('cmd', msg.author.id), 8, 10_000))) return;
  const base = { message: msg, serverId: msg.serverId, channelId: msg.channelId, author: msg.author, member: msg.member };

  if (!a.text) {
    const h = await getHitap(msg.author.id, config.DEFAULT_HITAP);
    await rest.send(msg.channelId, { content: `Dinliyorum, ${h.toLocaleLowerCase('tr-TR')}.`, replyTo: msg.id });
    return;
  }

  // 1) Doğrudan komut: "!jarvis sustur @ali 10dk"
  const [first, ...restToks] = splitArgs(a.text);
  const meta = registry.resolve(first);
  if (meta) {
    let parsed;
    try {
      parsed = parseArgs(meta.args, restToks);
    } catch (e) {
      // Yapılandırılmış ayrıştırma başarısızsa doğal dil yorumlayıcıya düş
      if (hooks.nl) {
        const r = await hooks.nl(msg, a.text).catch(() => null);
        if (r && r.meta.name === meta.name) return runNL(r.meta, r.args, base);
      }
      await rest.send(msg.channelId, { replyTo: msg.id, embeds: [embed().color(COLORS.warn).desc(`⚠️ ${(e as Error).message}`).footer(usageLine(meta)).build()] });
      return;
    }
    await execute(meta, { ...base, via: 'prefix' }, parsed);
    return;
  }

  // 1a) Çizim isteği → yapay zekâya sormadan doğrudan çizim komutuna (hızlı ve hatada gerçek sebebi yazar)
  const draw = drawPrompt(a.text);
  if (draw !== null) {
    const ciz = registry.resolve('ciz');
    if (ciz) {
      if (!draw) { await rest.send(msg.channelId, { replyTo: msg.id, content: 'Ne çizmemi istersiniz? Örnek: `Jarvis gün batımında uçan bir kartal çiz`' }); return; }
      await execute(ciz, { ...base, via: 'nl' }, { args: { istem: draw }, rest: '' });
      return;
    }
  }

  // 1b) Sunucuya özel (veri güdümlü) komut
  if (msg.serverId && (await customCommand(msg, first.toLowerCase()))) return;

  // 2) Doğal dil → komut ("şu arkadaşı 10 dakika sustur")
  if (hooks.nl) {
    const r = await hooks.nl(msg, a.text).catch((e) => { log.warn({ err: e.message }, 'NL yönlendirme hatası'); return null; });
    if (r) return runNL(r.meta, r.args, base);
  }
  // 3) Sohbet / J.A.R.V.I.S. ajanı
  if (hooks.chat) await hooks.chat(msg, a.text);
}

/** "bana bir kuş çiz", "kedi resmi yap", "uzayda at görseli oluştur" → istem metni; çizim isteği değilse null */
export function drawPrompt(text: string): string | null {
  const t = text.trim();
  // \b Türkçe harflerde (ç, ş, ı...) çalışmaz → Unicode harf sınırları kullanılır
  const B = '(?<!\\p{L})', E = '(?!\\p{L})';
  const re = new RegExp(`${B}([çc]iz(er misin|ebilir misin|sene|iver)?|resm[ıi](n[ıi])? yap|resim yap|resim [çc]iz|g[öo]rsel(i|ini)? (olu[şs]tur|yap|[üu]ret)|foto[ğg]raf(ını)? (yap|olu[şs]tur))${E}`, 'iu');
  if (!re.test(t)) return null;
  const drop = new RegExp(`${B}(bana|bize|bi|bir|l[üu]tfen|hadi|acaba|m[ıi]s[ıi]n|tane|resmi|g[öo]rseli)${E}`, 'giu');
  return t.replace(re, ' ').replace(drop, ' ').replace(/[?!.]+/g, ' ').replace(/\s+/g, ' ').trim();
}

async function customCommand(msg: Message, name: string): Promise<boolean> {
  const key = `jv:cache:cc:${msg.serverId}`;
  let raw = await redis.hget(key, name);
  if (raw === null && !(await redis.exists(key))) {
    const { rows } = await q(`SELECT name, params FROM custom_commands WHERE server_id = $1`, [msg.serverId]);
    const m = redis.multi().hset(key, '__init__', '1');
    for (const r of rows) m.hset(key, r.name, JSON.stringify(r.params));
    await m.expire(key, 600).exec();
    raw = rows.find((r) => r.name === name) ? JSON.stringify(rows.find((r) => r.name === name)!.params) : null;
  }
  if (!raw || name === '__init__') return false;
  const p = JSON.parse(raw) as { text: string };
  await rest.send(msg.channelId, { replyTo: msg.id, content: p.text.replaceAll('{kullanici}', `<@${msg.author.id}>`).replaceAll('{sunucu}', msg.serverId ?? '') });
  return true;
}

async function runNL(meta: CommandMeta, rawArgs: Record<string, unknown>, base: { message: Message; serverId?: string; channelId: string; author: Message['author']; member?: Message['member'] }) {
  let parsed;
  try { parsed = parseArgs(meta.args, rawArgs); } catch (e) {
    await rest.send(base.channelId, { replyTo: base.message.id, content: `⚠️ ${(e as Error).message}\nÖrnek: \`${usageLine(meta)}\`` });
    return;
  }
  if (meta.confirm) {
    const id = uid();
    await redis.set(K.pending(id), JSON.stringify({ name: meta.name, args: parsed.args, base: { ...base, message: { id: base.message.id, channelId: base.channelId, serverId: base.serverId, author: base.author } } }), 'EX', 60);
    const fmtArg = (k: string, v: unknown) => {
      const t = (meta.args ?? []).find((s) => s.name === k)?.type;
      return t === 'user' ? `<@${v}>` : t === 'channel' ? `<#${v}>` : t === 'duration' ? fmtDuration(Number(v)) : String(v);
    };
    const summary = Object.entries(parsed.args).map(([k, v]) => `**${k}:** ${fmtArg(k, v)}`).join('\n');
    await rest.send(base.channelId, {
      replyTo: base.message.id,
      embeds: [embed().color(COLORS.warn).title(`Onay gerekli: ${meta.name}`).desc(`Anladığım kadarıyla şunu yapmamı istiyorsunuz:\n${summary || '—'}`).footer('60 saniye içinde onaylayın').build()],
      components: [[btn(`cf:${id}:y`, 'Onayla', 'danger', '✅'), btn(`cf:${id}:n`, 'İptal', 'secondary', '✖️')]],
    });
    return;
  }
  await execute(meta, { ...base, via: 'nl' }, parsed);
}

/** Onay butonları: cf:<id>:y|n */
export async function handleConfirm(i: Interaction): Promise<boolean> {
  if (!i.customId.startsWith('cf:')) return false;
  const [, id, ans] = i.customId.split(':');
  const raw = await redis.get(K.pending(id));
  if (i.token) await rest.ackInteraction(i.id, i.token).catch(() => {});
  if (!raw) { await rest.send(i.channelId, 'Bu onayın süresi dolmuş efendim.'); return true; }
  const p = JSON.parse(raw);
  if (p.base.author.id !== i.user.id) return true; // yalnızca isteyen onaylayabilir
  await redis.del(K.pending(id));
  if (ans !== 'y') { await rest.send(i.channelId, 'İşlem iptal edildi.'); return true; }
  const meta = registry.resolve(p.name);
  if (meta) await execute(meta, { ...p.base, via: 'nl' }, { args: p.args, rest: '' });
  return true;
}
