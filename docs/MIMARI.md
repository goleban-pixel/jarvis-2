# J.A.R.V.I.S. — Sistem Mimarisi

## 1. Genel bakış

```mermaid
flowchart LR
  subgraph TEBHOS
    GW[(WebSocket Gateway)]
    API[(HTTP Bot API)]
    LK[(LiveKit ses odaları)]
  end

  subgraph "gateway süreci (shard başına 1)"
    G[Gateway istemcisi<br/>heartbeat · resume · shard]
    SEC[Güvenlik katmanı<br/>Anti-Raid · Link Engeli]
    D[Dispatcher<br/>önek · izin · cooldown]
    NL[Doğal Dil → Komut]
    AG[J.A.R.V.I.S. Ajanı<br/>tool-use döngüsü]
    GM[Oyun durum makinesi]
    LOG[Kayıt defteri<br/>toplu yazım]
  end

  subgraph "işçiler (yatay ölçeklenir)"
    IW[Görsel işçisi<br/>BullMQ]
    VW[Ses işçisi<br/>STT → LLM → TTS]
  end

  PG[(PostgreSQL + pgvector)]
  RD[(Redis)]
  GEM[Gemini API<br/>sohbet · embedding · arama · Imagen]

  GW --> G --> SEC --> D
  D --> NL --> D
  D --> AG
  G --> GM
  G --> LOG
  AG <--> GEM
  AG --> RD
  AG --> PG
  D -- iş ekle --> RD
  RD -- kuyruk --> IW --> API
  RD -- pub/sub --> VW <--> LK
  VW <--> GEM
  LOG --> PG
  GM <--> RD
  SEC <--> RD
  D --> API
```

**Temel ilkeler**

| İlke | Nasıl uygulandı |
|---|---|
| TEBHOS'a özgü her şey tek yerde | `src/tebhos/protocol.ts` (op kodları, olay adları, alan adları, REST rotaları). Belge farklıysa sadece burası değişir. |
| Bellekte sadece meta | Komutlar: manifest JSON + tembel `import()`. Oyun motorları: ilk oynanışta yüklenir. 10.000 komut ≈ 14 MB. |
| Veri güdümlü | 605 şablon komut ve 869 oyun, tablolardan üretilir. Yeni komut/oyun = tabloya satır. |
| Durumsuz gateway | Oyun oturumu, cooldown, hız sınırı, kilit modu yedekleri Redis'te → süreç yeniden başlasa da oyunlar sürer. |
| Yetki yükseltme yok | Doğal dil ve yapay zeka ajanı komutları **isteyen kullanıcının izinleriyle** çalıştırır. |
| Ağır iş ayrı süreçte | Görsel üretimi (BullMQ) ve ses (LiveKit) ayrı işçilerde; gateway hiç bloklanmaz. |

## 2. Klasör yapısı

```
jarvis/
├── src/
│   ├── index.ts                 # Giriş: ROLE'e göre gateway / image-worker / voice-worker başlatır, /health ucu
│   ├── config.ts                # Ortam değişkenleri (zod ile doğrulanır)
│   ├── core/
│   │   ├── db.ts                # pg havuzu, tx(), yavaş sorgu uyarısı
│   │   ├── redis.ts             # Redis istemcisi + TÜM anahtar şeması (K)
│   │   ├── slidingWindow.ts     # Atomik Lua sliding-window sayacı
│   │   ├── settings.ts          # Sunucu ayarları (read-through cache), hitap
│   │   ├── permissions.ts       # İzin kontrolü (sahip/yönetici/rol)
│   │   ├── cases.ts             # Moderasyon vaka numaraları
│   │   ├── logger.ts · util.ts  # pino, süre ayrıştırma, tohumlu PRNG, Levenshtein...
│   ├── tebhos/
│   │   ├── protocol.ts          # ⚠️ TEBHOS'a özgü TEK dosya
│   │   ├── gateway.ts           # WebSocket: HELLO/IDENTIFY/RESUME, heartbeat, zombi tespiti, geri çekilme
│   │   ├── rest.ts              # HTTP API: kova başı hız sınırı, 429/5xx yeniden deneme, dosya yükleme
│   │   ├── types.ts · embed.ts  # Normalleştirilmiş tipler, embed/buton oluşturucu
│   ├── commands/
│   │   ├── registry.ts          # Meta kaydı, alias, önek dizini (anlık arama), tembel yükleme
│   │   ├── dispatcher.ts        # Önek/mention/isim algılama, argüman ayrıştırma, izin, cooldown, onay butonu
│   │   ├── nlRouter.ts          # Doğal dil → aday komutlar → LLM function calling
│   │   ├── templates/           # generators.ts (tablolar) + handlers.ts (şablon başına tek işleyici)
│   │   └── builtin/             # Kategori dosyaları: moderasyon, guvenlik, kayit, yapay-zeka, bilgi, eglence, ekonomi, muzik, gelistirici
│   ├── games/
│   │   ├── catalog.ts           # Motor × parametre → 869 oyun tanımı
│   │   ├── manager.ts           # Durum makinesi (lobby → play → done), Redis oturum + kilit, zamanlayıcı
│   │   ├── data.ts              # Kelime listeleri, soru bankası
│   │   └── engines/             # trivia, hangman, scramble, numberguess, mathrace, mnk, chess, dama,
│   │                            # blackjack, rps, werewolf (Vampir-Köylü), dungeon (RPG), nim, bom, zincir
│   ├── security/                # antiRaid.ts, linkGuard.ts, blacklistSync.ts, guardConfig.ts
│   ├── logging/audit.ts         # Olay kaydı: toplu PG yazımı + log kanalı embed'leri
│   ├── ai/
│   │   ├── llm/provider.ts      # LLM soyutlaması (Gemini): chat, stream, embed, Google Search temellendirme
│   │   ├── agent.ts             # Otonom ajan döngüsü (çok modlu girdi, paralel araç çağrısı)
│   │   ├── tools.ts             # web_ara, haber_getir, hafiza_ara/kaydet, komut_ara/calistir, gorsel_olustur
│   │   ├── memory.ts            # Kısa (Redis) + uzun (pgvector) hafıza, RAG
│   │   └── persona.ts           # J.A.R.V.I.S. protokolü (sistem talimatı)
│   ├── news/news.ts             # Google News RSS + ek RSS, önbellek, tekilleştirme
│   ├── image/                   # queue.ts (BullMQ), worker.ts, providers.ts (Imagen · Flux · Gemini düzenleme)
│   ├── voice/                   # session.ts (LiveKit), stt.ts (Deepgram), tts.ts (Cartesia/ElevenLabs), control.ts
│   └── economy/wallet.ts        # Atomik bakiye, transfer (deadlock'suz kilit sırası), günlük/çalış
├── db/migrations/001_init.sql   # Şema
├── data/commands/*.json         # Kod yazmadan komut ekleme
├── scripts/                     # migrate, build-manifest, selftest, e2e (sahte TEBHOS), bench-scale
├── Dockerfile · docker-compose.yml · render.yaml · .env.example
```

## 3. Veritabanı şeması (PostgreSQL)

| Tablo | Amaç | Önemli dizinler |
|---|---|---|
| `servers` | Sunucu ayarları, log/alarm kanalı, JSONB ayarlar | PK |
| `user_profiles` | Hitap şekli, tercihler | PK |
| `member_profiles` | Sunucudaki roller, takma ad, katılım (rol değişimi farkı için) | (server_id, user_id) |
| `memories` | **Vektör hafıza** — `vector(768)`, kapsam: user / server / member | **HNSW kosinüs**, user/server + zaman |
| `audit_logs` | Tüm olaylar — **aylık bölümlenmiş**, `tsvector` tam metin arama | (server, zaman), (server, tür), GIN(search) |
| `moderation_cases` | Vaka #, işlem, süre, kaynak (komut/nl/antiraid/linkguard) | UNIQUE(server, case_no) |
| `guard_settings` | Anti-raid + link engeli ayarları (JSONB, varsayılanlı) | PK |
| `link_whitelist`, `guard_exempt_roles`, `domain_blacklist` | Beyaz liste, rol muafiyeti, kara liste | PK |
| `raid_incidents` | Baskın olayları (başlangıç/bitiş, istatistik) | — |
| `wallets`, `ledger` | Ekonomi (CHECK balance ≥ 0) + defter | (server, user, zaman) |
| `game_stats` | Motor başına oynama/galibiyet/puan | PK |
| `custom_commands` | Sunucuya özel veri güdümlü komutlar | PK |
| `image_jobs` | Görsel iş geçmişi ve süreleri | PK |

**Not:** `EMBED_DIM` değiştirirseniz `memories.embedding vector(768)` sütununu da aynı boyuta getirin.

## 4. Redis anahtar stratejisi

Biçim: `jv:<alan>:<kapsam>:<id>` — tamamı `src/core/redis.ts` içindeki `K` nesnesinde.

| Anahtar | Tip | TTL | Kullanım |
|---|---|---|---|
| `jv:cache:server:{s}` | STRING(JSON) | 5 dk | Sunucu ayarları (read-through) |
| `jv:cache:guard:{s}` | STRING(JSON) | 5 dk | Güvenlik ayarları |
| `jv:cache:perms:{s}:{u}` | STRING | 60 sn | Üye izinleri |
| `jv:msg:{ch}:{m}` | STRING(JSON) | 7 gün | Silme/düzenleme logu için mesaj içeriği |
| `jv:cd:{komut}:{u}` | STRING | komut cooldown'u | `SET NX PX` |
| `jv:rl:{kova}:{id}` | ZSET | pencere | Kullanıcı hız sınırı (komut, görsel) |
| `jv:sec:joins:{s}` | ZSET | pencere | Katılım hızı (sliding window) |
| `jv:sec:msg:{s}:{u}` | ZSET | pencere | Kişi başı mesaj hızı |
| `jv:sec:dup:{s}:{hash}` | ZSET | pencere | Aynı içeriği atan farklı kullanıcılar |
| `jv:sec:lockdown:{s}` | STRING(JSON) | kilit + 5 dk | Kilit öncesi kanal izinleri yedeği |
| `jv:sec:blacklist` | SET | kalıcı | Phishing alan adları (RENAME ile atomik yenilenir) |
| `jv:sec:wl:{s}` / `jv:sec:exempt:{s}` | SET | 1 sa | Beyaz liste / muaf roller |
| `jv:sec:url:{hash}` | STRING(JSON) | 1 sa | Link analiz sonucu |
| `jv:game:{id}` | STRING(JSON) | motorun boşta süresi | Oyun oturumu |
| `jv:game:ch:{ch}` / `jv:game:lock:{id}` | STRING | — / 5 sn | Kanal → oturum, eşzamanlılık kilidi |
| `jv:ai:stm:{s}:{ch}:{u}` | LIST | 2 sa | Kısa süreli sohbet (son 12 tur) |
| `jv:ai:web:{hash}` / `jv:ai:news:{hash}` | STRING | 10 dk | Web arama / haber önbelleği |
| `jv:pending:{id}` | STRING | 60 sn | Onay bekleyen işlem |
| `jv:voice:owner:{s}` | STRING | 60 sn (yenilenir) | Hangi ses işçisi bu sunucuya sahip |
| `bull:jarvis-image:*` | BullMQ | — | Görsel kuyruğu |

## 5. Mesaj akışı (bir mesajın yolculuğu)

1. Gateway `MESSAGE_CREATE` → `protocol.ts` normalleştirir.
2. **Anti-raid**: kişi başı hız + toplu kopya içerik (komutlar hariç). Spam ise sil + sustur → dur.
3. **Link engeli**: URL çıkar → beyaz liste → kara liste → sezgisel risk → (gerekirse) yönlendirme takibi. Riskliyse sil → dur.
4. Jarvis'e mi yazıldı? (`!jarvis`, `!j`, @mention, "Jarvis, …")
   - Evet → **dispatcher**: kullanıcı başı hız sınırı → komut adı → argüman ayrıştırma → izin → cooldown → çalıştır.
     - Komut adı yoksa → sunucu özel komutu → **doğal dil yönlendirici** → hiçbiri değilse **J.A.R.V.I.S. ajanı**.
   - Hayır → kanalda aktif metin tabanlı oyun varsa ona iletilir.
5. Her komut kullanımı **kayıt defterine** (toplu, 1 sn) yazılır.

## 6. Doğal dil → komut

`"şu arkadaşı 10 dakika sustur @Ali"` →
1. Eylem fiili var mı? (ucuz regex; "nasılsın" gibi sohbetler LLM'e hiç gitmez)
2. Ters dizinle en olası 12 komut seçilir (1000 komutun hepsi değil — maliyet ve doğruluk için).
3. Hızlı model (`gemini-2.5-flash-lite`) bu 12 komutu + "sohbet" aracını görür, `functionCallingConfig: ANY` ile birini seçer ve argümanları doldurur.
4. Argümanlar aynı ArgSpec doğrulamasından geçer; `confirm: true` komutlarda (yasakla, at, temizle) **onay butonu** gösterilir.

## 7. Ölçeklendirme

| Bileşen | Nasıl ölçeklenir |
|---|---|
| Gateway | Shard: `SHARD_ID` / `SHARD_COUNT` ile her süreç sunucuların bir dilimini alır. Durum Redis'te olduğu için süreçler eşittir. |
| Görsel | `docker compose up --scale image-worker=N`. BullMQ işleri dağıtır; küresel hız sınırı sağlayıcı kotasını korur. |
| Ses | `--scale voice-worker=N`. Her işçi `VOICE_MAX_SESSIONS` kadar sunucu alır; sahiplik Redis kilidiyle, çöken işçinin sunucuları 60 sn'de serbest kalır. |
| PostgreSQL | `audit_logs` aylık bölüm (eski ayları `DROP`/arşiv); HNSW dizini milyonlarca hafızada ms düzeyinde. Okuma yükü artarsa okuma replikası. |
| Redis | Tek düğüm başlangıç için yeterli; büyüyünce Redis Cluster (anahtarlar zaten ad alanlı). |

## 8. Ölçülen değerler (bu depodaki testler)

| Ölçüm | Sonuç |
|---|---|
| Gerçek komut sayısı | 655 (50 yerleşik + 605 şablon) |
| Gerçek oyun sayısı | 869 (15 motor) |
| 655 komutun bellek maliyeti (manifest ile) | ~1,5 MB |
| 10.000 komut yüklüyken bellek | ~14 MB |
| 10.000 oyun tanımı | ~2,3 MB |
| Komut çözümleme | ~2 µs |
| Doğal dil aday araması (10.000 komut içinde) | ~1 ms |
| Uçtan uca senaryo testi (sahte TEBHOS + gerçek PG/Redis) | 29/29 geçti |
| Motor fuzz testi (15 motor, rastgele hamle) | 0 hata |
