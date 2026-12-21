# 🤖 J.A.R.V.I.S. — TEBHOS Botu

Zeki, esprili, soğukkanlı bir dijital asistan. Tek bot içinde:

- 🧠 **Yapay zeka asistanı** — metin + görsel + ses anlar, internette arar, haber özetler, kendi kendine komut çalıştırır, sizi ve sunucuyu **hatırlar** (vektör hafıza).
- 🎨 **Görsel üretme/düzenleme** — kuyruk sistemiyle (aynı anda yüzlerce istek).
- 🎙️ **Sesli sohbet** — sesli kanala girer, konuşanı dinler, J.A.R.V.I.S. tonunda cevap verir, sözü kesilince susar.
- 🎮 **869 oyun** — trivia, adam asmaca, satranç, Türk daması, XOX, blackjack, Vampir-Köylü, RPG, BOM, kelime zinciri…
- ⌨️ **655 komut** — ve hiçbirini ezberlemek gerekmiyor: *"Jarvis, şu arkadaşı 10 dakika sustur"* yazmanız yeterli.
- 🛡️ **Baskın koruması + phishing link engeli** — saldırı anında sunucuyu otomatik kilitler.
- 📜 **Kayıt defteri** — silinen/düzenlenen mesajlar, giriş-çıkış, roller, sesli kanal hareketleri…

> Mimari, veritabanı şeması ve Redis anahtar planı: **[docs/MIMARI.md](docs/MIMARI.md)**

---

## ⚠️ Önce şunu okuyun (tek önemli ayar)

TEBHOS'un bot bağlantı kuralları herkese açık bir yerde yazmıyor. Bu yüzden bağlantı kodu, en yaygın bot düzenine göre yazıldı ve **TEBHOS'a özgü her şey tek bir dosyada** toplandı:

`src/tebhos/protocol.ts`

TEBHOS'un geliştirici belgesindeki adresler, olay adları veya alan adları farklıysa **yalnızca bu dosyayı** düzeltmeniz yeterli. (Şu an Render'da çalışan eski botunuzun bağlantı kodunu bana gönderirseniz bu dosyayı ona göre ben uyarlarım.)

---

## 🚀 Kurulum A — Render (şu an kullandığınız yer)

**1. Hazırlık**

1. Bu klasörü GitHub'da yeni bir depoya yükleyin.
2. [render.com](https://render.com) hesabınıza girin.

**2. Veritabanı oluşturun**

3. Sağ üstte **New +** düğmesine basın.
4. **Postgres**'i seçin.
5. Ad olarak `jarvis-db` yazın.
6. **Create Database** düğmesine basın.
7. Açılan sayfada **Internal Database URL** değerini kopyalayın. Bir yere not edin.

**3. Botu oluşturun**

8. Yine **New +** düğmesine basın.
9. **Blueprint**'i seçin.
10. Az önce yüklediğiniz GitHub deposunu seçin.
11. Render `render.yaml` dosyasını okuyup bot ve Redis'i hazırlar. **Apply** düğmesine basın.

**4. Şifreleri girin**

12. Oluşan `jarvis` servisini açın.
13. Soldan **Environment** sekmesine girin.
14. `TEBHOS_TOKEN` kutusuna TEBHOS bot tokeninizi yapıştırın.
15. `DATABASE_URL` kutusuna 7. adımda not ettiğiniz adresi yapıştırın.
16. `GEMINI_API_KEY` kutusuna Gemini anahtarınızı yapıştırın (nasıl alınır: aşağıda).
17. **Save Changes** düğmesine basın.

**5. Bitti**

18. Render botu kendisi derler ve başlatır. Birkaç dakika bekleyin.
19. Soldan **Logs** sekmesini açın.
20. `✅ READY` ve `🤖 J.A.R.V.I.S. çevrimiçi` yazısını görünce TEBHOS sunucunuza gidin ve `jarvis` yazın. Cevabı: *"Dinliyorum, efendim."*

---

## 🐳 Kurulum B — Docker (kendi sunucunuz / VPS)

1. Bilgisayarınıza [Docker Desktop](https://www.docker.com/products/docker-desktop/) kurun.
2. Bu klasörde `.env.example` dosyasının bir kopyasını oluşturun.
3. Kopyanın adını `.env` yapın.
4. `.env` dosyasını Not Defteri ile açın.
5. `TEBHOS_TOKEN=` satırına tokeninizi yazın.
6. `GEMINI_API_KEY=` satırına Gemini anahtarınızı yazın.
7. Dosyayı kaydedin.
8. Bu klasörde bir terminal açın.
9. Şunu yazıp Enter'a basın:
   ```
   docker compose up -d --build
   ```
10. Bitince şunu yazın, `READY` yazısını görmelisiniz:
    ```
    docker compose logs -f gateway
    ```

Veritabanı, Redis, bot, görsel işçisi ve ses işçisi birlikte çalışır. Veritabanı tabloları ilk açılışta kendiliğinden kurulur.

---

## 💻 Kurulum C — Kendi bilgisayarınızda (geliştirme)

1. [Node.js 22](https://nodejs.org) kurun.
2. PostgreSQL (pgvector eklentili) ve Redis hazırlayın. En kolayı: `docker compose up -d postgres redis`
3. `.env` dosyasını Kurulum B'deki gibi hazırlayın.
4. Terminalde: `npm install`
5. Sonra: `npm run migrate` (tabloları kurar)
6. Sonra: `npm run dev` (botu başlatır, kod değişince kendini yeniler)

---

## 🔑 Anahtarlar nereden alınır?

| Anahtar | Ne işe yarar | Nereden | Zorunlu mu? |
|---|---|---|---|
| `TEBHOS_TOKEN` | Botun kimliği | TEBHOS geliştirici paneli | ✅ Evet |
| `GEMINI_API_KEY` | Sohbet, hafıza, arama, haber özeti, görsel | [aistudio.google.com](https://aistudio.google.com) → **Get API key** | Yapay zeka için evet |
| `DEEPGRAM_API_KEY` | Sesi yazıya çevirme | [deepgram.com](https://deepgram.com) | Sesli sohbet için |
| `CARTESIA_API_KEY` + `CARTESIA_VOICE_ID` | J.A.R.V.I.S. sesi | [cartesia.ai](https://cartesia.ai) | Sesli sohbet için (veya ElevenLabs) |
| `FAL_KEY` | Flux ile görsel (isteğe bağlı) | [fal.ai](https://fal.ai) | Hayır (varsayılan Imagen) |

> Gemini Pro aboneliği (gemini.google.com) ile API anahtarı **ayrı** şeylerdir. API anahtarını AI Studio'dan almanız gerekir; ücretsiz kotası denemek için yeterlidir.

Anahtar yoksa bot çökmez: o özellik kibarca "çevrimdışı" der, geri kalan her şey çalışır.

---

## 🧪 İlk denemeler

Sunucunuzda şunları yazın:

| Yazın | Ne olur |
|---|---|
| `jarvis` | "Dinliyorum, efendim." |
| `!jarvis yardım` | Komut merkezi (kategoriler + arama) |
| `!jarvis yardım sıcaklık` | İlgili komutları anında bulur |
| `Jarvis, bugün teknoloji dünyasında ne oldu?` | Haberleri tarar, özetler |
| `Jarvis, şu arkadaşı 10 dakika sustur @kişi` | Doğal dili anlar, susturur |
| `!jarvis çiz gün batımında uçan Iron Man --16:9` | Görsel üretir |
| `!jarvis oyun marvel trivia` | Marvel bilgi yarışması |
| `!jarvis oyun vampir` | Vampir-Köylü lobisi |
| `!jarvis oyunlar` | 869 oyunluk katalog |
| `!jarvis katil` | Bulunduğunuz sesli kanala gelir |
| `!jarvis log-kanali #kayitlar` | Kayıtları o kanala gönderir |
| `!jarvis baskin-koruma durum` | Anti-raid ayarları |
| `!jarvis beyaz-liste ekle youtube.com` | Linke izin verir |
| `!jarvis hitap Patron` | Size "Patron" diye hitap eder |

---

## ➕ Kod yazmadan komut eklemek

**Yöntem 1 — Sunucu içinden:**
```
!jarvis ozel-komut ekle selam Merhaba {kullanici}, hoş geldin!
```

**Yöntem 2 — JSON dosyasıyla:** `data/commands/` klasörüne `.json` dosyası koyun. Örnek: `data/commands/ornek.json`.

**Yöntem 3 — Tablo satırı:** `src/commands/templates/generators.ts` içindeki tablolara bir satır ekleyin (ör. yeni bir birim). Tek satır = yeni komut(lar).

**Yeni oyun varyantı:** `src/games/catalog.ts` içine bir `add({...})` satırı. **Yeni oyun türü:** `src/games/engines/` altına `init / render / onAction` içeren bir dosya + `manager.ts`'teki listeye bir satır.

---

## ✅ Testler

| Komut | Ne yapar |
|---|---|
| `npm run typecheck` | TypeScript tip kontrolü |
| `npm run selftest` | 605 şablon komutu çalıştırır, 15 oyun motoruna rastgele hamle yağdırır (veritabanı gerekmez) |
| `npx tsx scripts/e2e.ts` | Sahte bir TEBHOS sunucusu kurar, botu gerçek PostgreSQL+Redis ile başlatır, 29 senaryoyu dener |
| `NODE_OPTIONS=--expose-gc npx tsx scripts/bench-scale.ts` | 10.000 komut + 10.000 oyunla bellek/hız ölçer |

---

## 📈 Büyütmek (çok sunucu)

- **Daha çok görsel isteği:** `docker compose up -d --scale image-worker=3`
- **Daha çok sesli kanal:** `docker compose up -d --scale voice-worker=2` (her işçi 25 sunucu)
- **Çok büyük bot (binlerce sunucu):** her gateway sürecine `SHARD_ID=0,1,2…` ve aynı `SHARD_COUNT` verin.

Ayrıntılar: [docs/MIMARI.md → Ölçeklendirme](docs/MIMARI.md#7-ölçeklendirme)

---

## 🩺 Sorun giderme

| Belirti | Çözüm |
|---|---|
| Logda `kalıcı gateway hatası` | Token yanlış ya da TEBHOS izinleri (intents) eksik. |
| Bot bağlanıyor ama mesajlara cevap vermiyor | `src/tebhos/protocol.ts` içindeki olay adları TEBHOS'unkiyle uyuşmuyor olabilir. Logda `LOG_LEVEL=debug` yapıp gelen olay adlarına bakın. |
| `extension "vector" is not available` | Veritabanında pgvector yok. Docker'da `pgvector/pgvector` imajını kullanın. |
| Yapay zeka "çevrimdışı" diyor | `GEMINI_API_KEY` boş. |
| Sesli kanala gelmiyor | `DEEPGRAM_API_KEY` ve bir TTS anahtarı gerekli; TEBHOS'un ses katılım rotası `protocol.ts` → `voiceJoin`. |
| Render'da `/health` hata veriyor | `DATABASE_URL` veya `REDIS_URL` yanlış. |
