/**
 * J.A.R.V.I.S. — giriş noktası
 * ROLE=all          → hepsi tek süreçte (Render / küçük sunucu)
 * ROLE=gateway      → TEBHOS bağlantısı, komutlar, oyunlar, güvenlik, log
 * ROLE=image-worker → görsel kuyruğu işçisi (yatay ölçeklenir)
 * ROLE=voice-worker → LiveKit ses oturumları (yatay ölçeklenir)
 */
import { createServer } from 'node:http';
import { config } from './config.js';
import { pool } from './core/db.js';
import { logger } from './core/logger.js';
import { redis } from './core/redis.js';
import { updateServer } from './core/settings.js';

const role = config.ROLE;
const state = { gatewayLatency: -1, startedAt: Date.now() };

async function startGateway() {
  const [{ Gateway }, { registry }, dispatcher, { routeNaturalLanguage }, { chatReply }, antiRaid, linkGuard, games, { audit }, { startBlacklistSync }, , { rest }, { embed }, { CATEGORIES }] = await Promise.all([
    import('./tebhos/gateway.js'), import('./commands/registry.js'), import('./commands/dispatcher.js'), import('./commands/nlRouter.js'),
    import('./ai/agent.js'), import('./security/antiRaid.js'), import('./security/linkGuard.js'), import('./games/manager.js'),
    import('./logging/audit.js'), import('./security/blacklistSync.js'), Promise.resolve(null), import('./tebhos/rest.js'),
    import('./tebhos/embed.js'), import('./commands/types.js'),
  ]);

  const kufur = await import('./security/profanityGuard.js');
  await registry.load();
  dispatcher.hooks.usage = (u) => audit.commandUsed(u);
  dispatcher.hooks.chat = chatReply;
  dispatcher.hooks.nl = routeNaturalLanguage;

  const gw = new Gateway();
  audit.attach(gw);
  setInterval(() => (state.gatewayLatency = gw.latency), 5000).unref();

  gw.on('ready', (r) => logger.info({ servers: r.servers.length }, '🤖 J.A.R.V.I.S. çevrimiçi'));
  gw.on('serverCreate', (s) => updateServer(s.id, { name: s.name, ...(s.ownerId ? { owner_id: s.ownerId } : {}) }));

  gw.on('messageCreate', async (m) => {
    if (m.author.bot || m.author.id === gw.userId) return;
    // 1) güvenlik katmanı (spam/raid → link) — engellenirse dur
    const toBot = !!dispatcher.addressed(m, gw.userId);
    if (m.serverId) {
      if (await antiRaid.onMessage(m, { toBot })) return;
      if (await linkGuard.onMessage(m)) return;
      if (await kufur.onMessage(m)) return;
    }
    // 2) Jarvis'e hitap ediliyorsa komut/sohbet; değilse aktif oyuna metin cevabı
    if (toBot) return dispatcher.handleMessage(m, gw.userId);
    await games.onMessage(m);
  });

  const welcome = await import('./features/welcome.js');
  gw.on('messageUpdate', ({ after }) => kufur.onEdit(after));
  gw.on('memberJoin', async (m) => {
    await antiRaid.onMemberJoin(m); // önce baskın kontrolü (kilit açılırsa karşılama atlanır)
    await welcome.onMemberJoin(m);
  });

  gw.on('interactionCreate', async (i) => {
    if (await dispatcher.handleConfirm(i)) return;
    if (await games.onInteraction(i)) return;
    if (i.customId.startsWith('help:')) {
      if (i.token) await rest.ackInteraction(i.id, i.token).catch(() => {});
      const cat = i.customId.slice(5) as keyof typeof CATEGORIES;
      const list = registry.byCategory(cat).slice(0, 40).map((c) => `\`${c.name}\` — ${c.description}`).join('\n');
      await rest.send(i.channelId, { embeds: [embed().title(CATEGORIES[cat] ?? cat).desc(list || '—').build()] });
    }
  });

  // Ses: TEBHOS op 4 / VOICE_SERVER_UPDATE akışı gateway ile aynı süreçte
  const { voiceManager } = await import('./voice/control.js');
  voiceManager.attach(gw);

  startBlacklistSync();
  gw.connect();
  return async () => { await voiceManager.shutdown().catch(() => {}); gw.close(); };
}

async function main() {
  logger.info({ role, node: process.version }, '⚡ J.A.R.V.I.S. önyükleme');
  await pool.query('SELECT 1');
  await redis.ping();
  const stops: (() => unknown)[] = [];

  if (role === 'all' || role === 'gateway') stops.push(await startGateway());
  if (role === 'all' || role === 'image-worker') {
    const { startImageWorker } = await import('./image/worker.js');
    const w = startImageWorker();
    stops.push(() => w.close());
  }
  if (role === 'voice-worker') logger.warn('Ses artık gateway süreciyle birlikte çalışıyor (TEBHOS op 4); ayrı voice-worker gerekmez.');
  if (!config.DEEPGRAM_API_KEY) logger.warn('DEEPGRAM_API_KEY yok → sesli sohbet kapalı');

  // Sağlık ucu (Render/Docker/K8s için)
  createServer(async (req, res) => {
    if (req.url?.startsWith('/health')) {
      const ok = await Promise.all([pool.query('SELECT 1').then(() => true, () => false), redis.ping().then(() => true, () => false)]);
      res.writeHead(ok.every(Boolean) ? 200 : 503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: ok.every(Boolean), role, db: ok[0], redis: ok[1], gatewayLatency: state.gatewayLatency, uptime: process.uptime() }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('J.A.R.V.I.S. çevrimiçi.');
  }).listen(config.PORT, () => logger.info({ port: config.PORT }, 'sağlık ucu dinlemede'));

  // Kendini uyanık tutma: Render ücretsiz planı 15 dk dışarıdan istek gelmeyen servisi uyutur.
  // Render, servisin herkese açık adresini RENDER_EXTERNAL_URL olarak verir; 10 dakikada bir kendimize istek atarız.
  const selfUrl = process.env.RENDER_EXTERNAL_URL ?? process.env.KEEPALIVE_URL;
  if (selfUrl && (role === 'all' || role === 'gateway')) {
    const ping = () => fetch(`${selfUrl.replace(/\/$/, '')}/health`, { signal: AbortSignal.timeout(20_000) })
      .then((r) => logger.debug({ status: r.status }, 'uyanık tutma'))
      .catch((e) => logger.warn({ err: (e as Error).message }, 'uyanık tutma isteği başarısız'));
    setTimeout(ping, 60_000);
    setInterval(ping, 10 * 60_000);
    logger.info({ url: selfUrl }, '⏰ kendini uyanık tutma açık (10 dk)');
  }

  const shutdown = async (sig: string) => {
    logger.info({ sig }, 'kapatılıyor…');
    for (const s of stops) await Promise.resolve(s()).catch(() => {});
    await Promise.allSettled([pool.end(), redis.quit()]);
    process.exit(0);
  };
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.on('unhandledRejection', (e) => logger.error({ err: e }, 'yakalanmamış söz (promise)'));
  // Beklenmeyen tek bir hata tüm botu düşürmesin: kaydet ve çalışmaya devam et
  process.on('uncaughtException', (e) => logger.error({ err: e }, 'yakalanmamış hata — bot çalışmaya devam ediyor'));
}

main().catch((e) => { logger.fatal({ err: e }, 'önyükleme başarısız'); process.exit(1); });
