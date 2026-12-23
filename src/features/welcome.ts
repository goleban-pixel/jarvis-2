/**
 * KARŞILAMA: her yeni üyeye farklı bir hoş geldin mesajı.
 * 3 parçalı şablon (giriş × gövde × kapanış) → binlerce farklı kombinasyon; son 20 kombinasyon tekrarlanmaz.
 * Yapay zekâ kullanmaz (kota harcamaz, anında gider). Kilit modunda (baskın) ve botlara karşılama yapılmaz.
 */
import { child } from '../core/logger.js';
import { K, redis } from '../core/redis.js';
import { getServer } from '../core/settings.js';
import { COLORS, embed } from '../tebhos/embed.js';
import { rest } from '../tebhos/rest.js';
import type { Member } from '../tebhos/types.js';

const log = child('welcome');

const INTRO = [
  '🛰️ Radarlarım yeni bir sinyal algıladı: {u}!',
  '⚡ Arc reaktörü parladı, çünkü {u} aramıza katıldı!',
  '🦾 Iron Legion dikkat! {u} üsse giriş yaptı.',
  '🛡️ Kaptan\'ın kalkanı selam veriyor, {u}!',
  '🔨 Mjölnir bile kımıldadı: {u} geldi!',
  '🕸️ Örümcek hislerim karıncalandı; {u} burada!',
  '🌀 Doctor Strange bir portal açtı ve içinden {u} çıktı!',
  '🟢 HULK MUTLU! {u} sunucuya geldi!',
  '💎 Altı Sonsuzluk Taşı\'na bir yedinci eklendi: {u}!',
  '🚀 Stark Kulesi\'ne yeni bir misafir indi: {u}!',
  '👑 Wakanda sonsuza dek! Ve hoş geldin, {u}!',
  '🧠 Sistem kayıtlarına yeni bir kahraman eklendi: {u}.',
  '🎯 Hawkeye ıskalamaz; {u} da doğru adrese geldi!',
  '🌌 Galaksinin Koruyucuları\'ndan haber var: {u} yolda değil, burada!',
  '📡 S.H.I.E.L.D. dosyası açıldı: Ajan {u}, aramıza hoş geldin!',
  '⏳ Zaman Taşı\'yla baktım; {u}, bu sunucuda harika vakit geçireceksin!',
  '🔋 Enerji seviyeleri %3000\'e çıktı, çünkü {u} geldi!',
  '🤖 Merhaba {u}, ben J.A.R.V.I.S. Sistemler sizin için hazır.',
];
const BODY = [
  'Avengers kadrosu bir kişi daha güçlendi.',
  'Ceketini çıkar, zırhını as, rahatına bak.',
  'Burada herkes bir kahraman; senin süper gücünü merak ediyoruz.',
  'Shawarma sırası sende, şaka şaka… ya da değil.',
  'Thanos parmak şıklatsa bile seni kaybetmeyiz.',
  'Sohbetler, oyunlar ve bolca Marvel muhabbeti seni bekliyor.',
  'Bay Stark olsaydı şimdiye bir zırh hediye ederdi.',
  'Sunucunun enerji çekirdeği seninle daha parlak.',
  'Bu ekipte kimse yalnız savaşmaz.',
  'Multiverse\'ün en iyi sunucusunu seçtin, tebrikler.',
  'Kalkanını kuşan; eğlence buradan başlıyor.',
  'Yeni maceralar için tüm sistemler hazır.',
  'Kahramanlar toplanıyor ve sen tam zamanında geldin.',
  'Burada tek kural var: iyi vakit geçirmek (ve kurallara uymak 😉).',
  'Galaksi büyük ama en güzel köşesi burası.',
];
const CLOSER = [
  'Komutlarım için `!jarvis yardım` yazman yeterli.',
  'Oyun oynamak istersen `!jarvis oyunlar` yaz.',
  'Bana bir şey sormak için mesajına "Jarvis" diye başla.',
  'Günlük ödülünü almayı unutma: `!jarvis günlük` 💎',
  'Kuralları okumayı unutma, sonra kendini evinde hisset.',
  'Bir şey çizmemi istersen: `Jarvis bana ... çiz` 🎨',
  'Sana nasıl hitap etmemi istersin? `!jarvis hitap Kaptan` gibi.',
  'Hizmetinizdeyim. — J.A.R.V.I.S.',
  'Kendini tanıtmak istersen sohbet kanalı seni bekliyor!',
  'Hoş geldin; bu sunucu artık senin de evin.',
];
const TITLES = ['🎉 Yeni Kahraman!', '🛰️ Yeni Sinyal Algılandı', '⚡ Aramıza Hoş Geldin!', '🦾 Kayıt Tamamlandı', '🛡️ Avengers\'a Katıldın', '🌌 Multiverse\'ten Bir Misafir'];

export const TOTAL_COMBOS = INTRO.length * BODY.length * CLOSER.length;

/** Son 20 kombinasyondan farklı yeni bir karşılama üretir */
export async function buildWelcome(serverId: string, userId: string): Promise<{ title: string; text: string }> {
  const key = `jv:welcome:recent:${serverId}`;
  const recent = new Set(await redis.lrange(key, 0, -1).catch(() => [] as string[]));
  let combo = '';
  for (let i = 0; i < 30; i++) {
    combo = `${Math.floor(Math.random() * INTRO.length)}.${Math.floor(Math.random() * BODY.length)}.${Math.floor(Math.random() * CLOSER.length)}`;
    if (!recent.has(combo)) break;
  }
  await redis.multi().lpush(key, combo).ltrim(key, 0, 19).expire(key, 30 * 864e2).exec().catch(() => {});
  const [a, b, c] = combo.split('.').map(Number);
  const u = `<@${userId}>`;
  return { title: TITLES[Math.floor(Math.random() * TITLES.length)], text: `${INTRO[a].replace('{u}', u)}\n${BODY[b]}\n\n${CLOSER[c]}` };
}

export async function onMemberJoin(m: Member) {
  if (m.user.bot) return;
  const s = await getServer(m.serverId);
  const g = s.settings.greet;
  if (!g?.enabled || !g.channelId) return;
  if (await redis.exists(K.lockdown(m.serverId)).catch(() => 0)) return; // baskın sırasında karşılama yok
  const w = await buildWelcome(m.serverId, m.user.id);
  await rest.send(g.channelId, {
    content: `<@${m.user.id}>`,
    embeds: [embed().color(COLORS.jarvis).title(w.title).desc(w.text).thumb(m.user.avatarUrl ?? '').now().build()],
    allowedMentions: { users: [m.user.id] }, // sadece gelen kişi etiketlenir
  }).catch((e) => log.warn({ err: e.message, ch: g.channelId }, 'karşılama gönderilemedi'));
}
