/**
 * UÇTAN UCA TEST — sahte TEBHOS sunucusu (HTTP + WebSocket gateway) kurar, botu gerçek
 * PostgreSQL + Redis ile alt süreç olarak başlatır ve senaryoları doğrular.
 * Kullanım: DATABASE_URL=... REDIS_URL=... npx tsx scripts/e2e.ts
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';

const PORT = 4555;
type Req = { method: string; path: string; body: any };
const reqs: Req[] = [];
let msgId = 1000;
let ws: WebSocket | null = null;
const gwOps: any[] = [];
let seq = 0;

const server = createServer((req, res) => {
  let data = '';
  req.on('data', (c) => (data += c));
  req.on('end', () => {
    let body: any = data;
    try { body = JSON.parse(data); } catch { /* multipart */ }
    const path = req.url ?? '';
    reqs.push({ method: req.method!, path, body });
    const j = (o: unknown, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.method === 'POST' && /\/channels\/[^/]+\/messages$/.test(path)) return j({ id: String(++msgId), channel_id: path.split('/')[2], content: body?.content ?? '', author: { id: 'bot', username: 'Jarvis', bot: true } });
    if (req.method === 'GET' && /\/guilds\/[^/]+\/channels$/.test(path)) return j([{ id: 'c1', type: 0, name: 'genel', permission_overwrites: [{ id: 's1', type: 0, allow: '0', deny: '1024' }] }, { id: 'c2', type: 0, name: 'sohbet', permission_overwrites: [] }, { id: 'v1', type: 2, name: 'Ses' }]);
    if (req.method === 'GET' && /\/channels\/[^/]+\/messages/.test(path)) return j([]);
    if (req.method === 'GET' && /^\/channels\/[^/]+$/.test(path)) return j({ id: path.split('/')[2], type: 0, name: 'kanal', permission_overwrites: [] });
    if (req.method === 'GET' && path === '/guilds/s1/roles') return j([{ id: 's1', permissions: '0' }, { id: 'r_mod', permissions: String((1n << 40n) | (1n << 13n) | (1n << 5n) | (1n << 4n) | (1n << 1n) | (1n << 2n) | (1n << 28n)) }]);
    if (req.method === 'GET' && path === '/guilds/s1') return j({ id: 's1', name: 'Test', owner_id: 'sahip' });
    if (req.method === 'GET' && /\/members\//.test(path)) { const u = path.split('/').pop(); return j({ user: { id: u }, roles: u === 'mod' ? ['r_mod'] : [] }); }
    if (req.method === 'POST' && path === '/users/@me/channels') return j({ id: 'dm1' });
    if (req.method === 'GET' && path === '/users/@me') return j({ id: 'bot', username: 'Jarvis', bot: true });
    if (req.method === 'POST' && path === '/guilds/s1/channels') return j({ id: 'kd1', type: 0, name: body?.name, permission_overwrites: body?.permission_overwrites ?? [] });
    res.writeHead(204); res.end();
  });
});
const wss = new WebSocketServer({ server, path: '/gw' });
let ready: () => void;
const readyP = new Promise<void>((r) => (ready = r));
wss.on('connection', (s) => {
  ws = s;
  s.send(JSON.stringify({ op: 10, d: { heartbeat_interval: 30000 } }));
  s.on('message', (raw) => {
    const p = JSON.parse(raw.toString());
    if (p.op === 1) s.send(JSON.stringify({ op: 11 }));
    if (p.op === 4) gwOps.push(p);
    if (p.op === 2) { s.send(JSON.stringify({ op: 0, s: ++seq, t: 'READY', d: { session_id: 'sess', user: { id: 'bot', username: 'Jarvis' }, servers: [{ id: 's1' }] } })); ready(); }
  });
});
const dispatch = (t: string, d: unknown) => ws!.send(JSON.stringify({ op: 0, s: ++seq, t, d }));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let n = 0;
const MOD = ['MODERATE_MEMBERS', 'MANAGE_MESSAGES', 'MANAGE_SERVER', 'MANAGE_CHANNELS', 'KICK_MEMBERS', 'BAN_MEMBERS'];
function say(content: string, o: { user?: string; perms?: string[]; channel?: string; mentions?: string[] } = {}) {
  const id = `m${++n}`;
  dispatch('MESSAGE_CREATE', {
    id, channel_id: o.channel ?? 'c1', server_id: 's1', content, timestamp: new Date().toISOString(),
    author: { id: o.user ?? 'u1', username: o.user ?? 'u1', created_at: '2020-01-01T00:00:00Z' },
    member: { roles: o.perms ? ['r_mod'] : [] }, mentions: (o.mentions ?? []).map((x) => ({ id: x })), attachments: [],
  });
  return id;
}
function click(customId: string, user: string, channel = 'c1') {
  dispatch('INTERACTION_CREATE', { id: `i${++n}`, token: 'tok', type: 3, data: { custom_id: customId }, channel_id: channel, server_id: 's1', member: { user: { id: user, username: user } } });
}
const sent = (from: number) => reqs.slice(from).filter((r) => r.method === 'POST' && /\/messages$/.test(r.path));
const text = (r: Req) => JSON.stringify(r.body);
async function expectReply(label: string, from: number, re: RegExp, ms = 2500) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const hit = sent(from).find((r) => re.test(text(r)));
    if (hit) { console.log(`  ✅ ${label}`); await sleep(400); return hit; }
    await sleep(50);
  }
  console.log(`  ❌ ${label}\n     son cevaplar: ${sent(from).map(text).join(' || ').slice(0, 600)}`);
  failures++;
  return undefined;
}
async function expectReq(label: string, from: number, pred: (r: Req) => boolean, ms = 2500) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (reqs.slice(from).some(pred)) { console.log(`  ✅ ${label}`); return; } await sleep(50); }
  console.log(`  ❌ ${label}`); failures++;
}
let failures = 0;

server.listen(PORT, async () => {
  const bot = spawn('npx', ['tsx', 'src/index.ts'], {
    env: { ...process.env, TEBHOS_API_URL: `http://localhost:${PORT}`, TEBHOS_GATEWAY_URL: `ws://localhost:${PORT}/gw`, TEBHOS_TOKEN: 'test', ROLE: 'gateway', PORT: '4556', GEMINI_API_KEY: '', PHISHING_FEEDS: 'http://localhost:4555/feed', DEEPGRAM_API_KEY: 'test', TTS_PROVIDER: 'elevenlabs', LOG_LEVEL: 'warn', NODE_ENV: 'production' },
    stdio: ['ignore', 'inherit', 'inherit'], detached: true,
  });
  const killBot = () => { try { process.kill(-bot.pid!, 'SIGTERM'); } catch { /* zaten kapalı */ } };
  const timeout = setTimeout(() => { console.log('⏱️ zaman aşımı'); killBot(); process.exit(1); }, 140_000);
  await readyP;
  await sleep(800);
  console.log('\n🧪 Senaryolar');
  // temiz başlangıç
  const { pool } = await import('../src/core/db.js');
  await pool.query(`TRUNCATE moderation_cases, wallets, ledger, game_stats, raid_incidents, servers CASCADE`);
  await pool.end();
  let m: number;

  m = reqs.length; say('jarvis'); await expectReply('isim ile seslenince "Dinliyorum"', m, /Dinliyorum/);
  m = reqs.length; say('!jarvis ping'); await expectReply('ping', m, /Pong/);
  m = reqs.length; say('!jarvis c-f 100'); await expectReply('şablon komut: 100°C = 212°F', m, /212/);
  m = reqs.length; say('!j hesapla 2*(3+4)^2'); await expectReply('güvenli hesap makinesi = 98', m, /98/);
  m = reqs.length; say('!jarvis km-mil 42.195'); await expectReply('birim çevirici km→mil', m, /26,2/);
  m = reqs.length; say('!jarvis onluk-onaltilik 255'); await expectReply('taban çevirici 255 → ff', m, /`ff`/);
  m = reqs.length; say('!jarvis yardım'); await expectReply('yardım menüsü (komut sayısı)', m, /Toplam \*\*\d{3,}\*\* komut/);
  m = reqs.length; say('!jarvis yardım sicaklik'); await expectReply('anlık komut araması', m, /c-f|f-c|Sıcaklık/);
  m = reqs.length; say('!jarvis sustur <@u2> 10dk spam', { user: 'u8' }); await expectReply('yetkisiz susturma reddedilir', m, /Yetki/);
  m = reqs.length; say('!jarvis sustur <@u2> 10dk spam yapıyor', { perms: MOD, user: 'mod' }); await expectReq('yetkili susturma → PATCH timeout', m, (r) => r.method === 'PATCH' && r.path === '/guilds/s1/members/u2' && !!r.body?.communication_disabled_until);
  await expectReply('susturma vaka embed\'i', m, /Vaka #\d+ — Susturuldu/);
  m = reqs.length; say('!jarvis log-kanali <#logs>', { perms: MOD, user: 'mod' }); await expectReply('log kanalı ayarlandı', m, /logs/);
  m = reqs.length; say('free discord nitro gift: https://disc0rd-gift.xyz/claim', { user: 'u3' }); await expectReq('phishing link silindi', m, (r) => r.method === 'DELETE' && /\/channels\/c1\/messages\//.test(r.path));
  m = reqs.length; say('bak bu video güzel https://youtube.com/watch?v=abc', { user: 'u4' }); await sleep(700);
  console.log(reqs.slice(m).some((r) => r.method === 'DELETE') ? '  ❌ güvenli link silinmemeli' : '  ✅ güvenli link serbest'); if (reqs.slice(m).some((r) => r.method === 'DELETE')) failures++;

  // Mesaj silme logu
  const mid = say('bu mesaj silinecek', { user: 'u5' }); await sleep(300);
  m = reqs.length; dispatch('MESSAGE_DELETE', { id: mid, channel_id: 'c1', server_id: 's1' });
  await expectReq('silinen mesaj log kanalına (içerikle)', m, (r) => r.path === '/channels/logs/messages' && /bu mesaj silinecek/.test(text(r)), 4000);

  // Ekonomi
  m = reqs.length; say('!jarvis gunluk', { user: 'u6' }); await expectReply('günlük ödül', m, /yeni bakiye/);
  m = reqs.length; say('!jarvis gunluk', { user: 'u6' }); await expectReply('günlük cooldown', m, /zaten aldınız/);
  m = reqs.length; say('!jarvis transfer <@u7> 50', { user: 'u6' }); await expectReply('transfer', m, /gönderildi/);

  // Oyun: XOX (lobi → katıl → başlat → oyna → kazan)
  m = reqs.length; say('!jarvis oyun xox', { channel: 'g1', user: 'u9' }); const lobby = await expectReply('XOX lobisi açıldı', m, /Katıl/);
  const sid = lobby ? (text(lobby).match(/g:([a-f0-9]+):__join/) ?? [])[1] : '';
  click(`g:${sid}:__join`, 'u2', 'g1'); await sleep(300);
  m = reqs.length; click(`g:${sid}:__start`, 'u9', 'g1'); await expectReq('oyun başladı (mesaj düzenlendi)', m, (r) => r.method === 'PATCH' && /\/channels\/g1\/messages\//.test(r.path));
  for (const [u, cell] of [['u9', 0], ['u2', 3], ['u9', 1], ['u2', 4], ['u9', 2]] as const) { click(`g:${sid}:${cell}`, u, 'g1'); await sleep(250); }
  await expectReq('XOX: u9 üç yan yana ile kazandı', m, (r) => r.method === 'PATCH' && /Oyun bitti/.test(text(r)) && /<@u9>/.test(text(r)), 3000);

  // Oyun: Adam asmaca (metin tabanlı) — sadece motor tepkisini doğrula
  await sleep(3000); // oyun komutu cooldown'u
  m = reqs.length; say('!jarvis oyun adamasmaca-meyveler-6', { channel: 'g2' }); const hm = await expectReply('adam asmaca lobisi', m, /Adam Asmaca/);
  const hsid = hm ? (text(hm).match(/g:([a-f0-9]+):__join/) ?? [])[1] : '';
  click(`g:${hsid}:__start`, 'u1', 'g2'); await sleep(300);
  m = reqs.length; say('a', { channel: 'g2', user: 'u1' }); await expectReq('harf tahmini işlendi', m, (r) => r.method === 'PATCH' && /\/channels\/g2\//.test(r.path));

  // Karşılama: kanal ayarlanır, her gelene farklı mesaj
  m = reqs.length; say('!jarvis hosgeldin-kanali <#welcome>', { perms: MOD, user: 'mod' }); await expectReply('karşılama kanalı ayarlandı (örnekle)', m, /farklı mesajım var/);
  m = reqs.length;
  dispatch('MEMBER_JOIN', { guild_id: 's1', user: { id: 'yeni1', username: 'yeni1', created_at: '2020-01-01T00:00:00Z' }, roles: [] });
  await sleep(700);
  dispatch('MEMBER_JOIN', { guild_id: 's1', user: { id: 'yeni2', username: 'yeni2', created_at: '2020-01-01T00:00:00Z' }, roles: [] });
  await sleep(1200);
  const welcomes = reqs.slice(m).filter((r) => r.path === '/channels/welcome/messages');
  const ok = welcomes.length === 2 && /<@yeni1>/.test(text(welcomes[0])) && /<@yeni2>/.test(text(welcomes[1])) && welcomes[0].body.embeds[0].description.replace('yeni1', '') !== welcomes[1].body.embeds[0].description.replace('yeni2', '');
  console.log(ok ? '  ✅ iki yeni üyeye iki farklı karşılama gönderildi' : `  ❌ karşılama (${welcomes.length})`); if (!ok) failures++;
  await sleep(10_500); // katılım penceresi temizlensin (baskın testini etkilemesin)

  // Anti-raid: 10 hızlı katılım → kilit modu
  m = reqs.length;
  for (let i = 0; i < 10; i++) dispatch('MEMBER_JOIN', { server_id: 's1', user: { id: `raider${i}`, username: `r${i}`, created_at: new Date().toISOString() }, roles: [] });
  await expectReq('baskın → kanallar kilitlendi (PUT permissions)', m, (r) => r.method === 'PUT' && /\/channels\/c1\/permissions\/s1/.test(r.path) && (BigInt(r.body.deny) & 2048n) === 2048n && (BigInt(r.body.deny) & 1024n) === 1024n, 5000);
  await expectReq('baskın → acil durum bildirimi', m, (r) => r.path === '/channels/logs/messages' && /BASKIN/.test(text(r)), 5000);
  m = reqs.length; say('!jarvis kilit-modu kapat', { perms: MOD, user: 'mod' }); await expectReply('NL değil, doğrudan komut: kilit-modu kapat', m, /kaldırıldı|Etkin bir kilit/);

  // Spam
  m = reqs.length;
  for (let i = 0; i < 9; i++) say(`spam ${i} ${Math.random()}`, { user: 'spammer' });
  await expectReq('mesaj spam → susturma', m, (r) => r.method === 'PATCH' && r.path === '/guilds/s1/members/spammer', 4000);

  // Ses: yetkisiz reddedilir; yetkili → gateway op 4 gönderilir → VOICE_SERVER_UPDATE ile LiveKit'e bağlanma denenir
  dispatch('VOICE_STATE_UPDATE', { guild_id: 's1', user_id: 'mod', channel_id: 'v1', connection_id: 'cx1' });
  dispatch('VOICE_STATE_UPDATE', { guild_id: 's1', user_id: 'u12', channel_id: 'v1', connection_id: 'cx2' });
  await sleep(200);
  m = reqs.length; say('!jarvis katil', { user: 'u12' }); await expectReply('sese yetkisiz çağrı reddedilir', m, /Yetki/);
  m = reqs.length; say('!jarvis katil', { user: 'mod', perms: MOD });
  const until = Date.now() + 3000; while (Date.now() < until && !gwOps.some((o) => o.d?.channel_id === 'v1')) await sleep(50);
  const op4 = gwOps.find((o) => o.d?.channel_id === 'v1' && o.d?.guild_id === 's1');
  console.log(op4 ? '  ✅ yetkili çağırınca gateway op 4 (sese gir) gönderildi' : '  ❌ op 4 gönderilmedi'); if (!op4) failures++;
  dispatch('VOICE_SERVER_UPDATE', { guild_id: 's1', channel_id: 'v1', connection_id: 'botcx', endpoint: 'wss://127.0.0.1:9', token: 'x' });
  await expectReply('LiveKit bağlantısı denenip hata düzgün bildirildi', m, /bağlanırken sorun|Ses odasına/, 15000);
  await expectReq('başarısız bağlantıda op 4 ile odadan çıkış', 0, () => gwOps.some((o) => o.d?.channel_id === null && o.d?.connection_id === 'botcx'), 3000);

  // Kayıt defteri kanalı: yetkililere görünür, herkese gizli; engellenen mesaj kaydı
  m = reqs.length; say('!jarvis kayit-defteri yeniden', { perms: MOD, user: 'mod' });
  await expectReq('kayıt defteri kanalı oluşturuldu (herkese gizli, yetkili rolüne açık)', m, (r) => r.method === 'POST' && r.path === '/guilds/s1/channels'
    && r.body.permission_overwrites.some((o: any) => o.id === 's1' && (BigInt(o.deny) & 1024n) === 1024n)
    && r.body.permission_overwrites.some((o: any) => o.id === 'r_mod' && (BigInt(o.allow) & 1024n) === 1024n), 4000);
  await expectReply('kurulum onayı', m, /kayıt|kurdum/i);
  m = reqs.length; say('hediye nitro: https://st3am-gift.xyz/claim', { user: 'u13' });
  await expectReq('engellenen mesaj kayıt defterine (kim, ne, neden)', m, (r) => r.path === '/channels/kd1/messages' && /Mesaj engellendi/.test(text(r)) && /u13/.test(text(r)) && /st3am-gift/.test(text(r)), 5000);

  // Küfür engeli: hileli yazım yakalanır, masum kelime geçer, 3. seferde susturma, düzenlemeyle küfür de yakalanır
  m = reqs.length; say('an-anani', { user: 'u15', channel: 'c2' });
  await expectReq('hileli küfür (an-anani) silindi', m, (r) => r.method === 'DELETE' && /\/channels\/c2\/messages\//.test(r.path), 4000);
  await expectReq('küfür kayıt defterine düştü', m, (r) => r.path === '/channels/kd1/messages' && /Küfür engeli/.test(text(r)), 4000);
  m = reqs.length; say('sıkıntı yok amca, ama sık sık gel', { user: 'u16', channel: 'c2' }); await sleep(800);
  const fp = reqs.slice(m).some((r) => r.method === 'DELETE');
  console.log(fp ? '  ❌ masum cümle silindi' : '  ✅ masum cümle (sıkıntı, amca, ama, sık) geçti'); if (fp) failures++;
  m = reqs.length;
  for (const w of ['s.i.k', 'a m k']) { say(w, { user: 'u15', channel: 'c2' }); await sleep(600); }
  await expectReq('3. küfürde 10 dk susturma', m, (r) => r.method === 'PATCH' && r.path === '/guilds/s1/members/u15', 4000);
  const eid = say('selam millet', { user: 'u17', channel: 'c2' }); await sleep(400);
  m = reqs.length; dispatch('MESSAGE_UPDATE', { id: eid, channel_id: 'c2', guild_id: 's1', content: 'selam o.r.o.s.p.u' });
  await expectReq('düzenlenip küfre çevrilen mesaj silindi', m, (r) => r.method === 'DELETE' && r.path === `/channels/c2/messages/${eid}`, 4000);

  // Yetkili küfür ederse susturulmaz / silinmez
  m = reqs.length; say('amk ya', { user: 'mod', perms: MOD, channel: 'c2' }); await sleep(900);
  const modHit = reqs.slice(m).some((r) => (r.method === 'DELETE' && /\/channels\/c2\//.test(r.path)) || (r.method === 'PATCH' && r.path === '/guilds/s1/members/mod'));
  console.log(modHit ? '  ❌ yetkili cezalandırıldı' : '  ✅ yetkili küfür engelinden muaf'); if (modHit) failures++;

  // AI kapalıyken sohbet
  m = reqs.length; say('Jarvis, bugün nasılsın?'); await expectReply('AI anahtarı yokken zarif cevap', m, /çevrimdışı/);

  await sleep(1500); // log tamponu boşalsın
  console.log(`\n${failures ? `❌ ${failures} senaryo başarısız` : '✅ Tüm senaryolar geçti'}`);
  clearTimeout(timeout);
  killBot();
  setTimeout(() => process.exit(failures ? 1 : 0), 800);
});
