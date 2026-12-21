/**
 * VERİ GÜDÜMLÜ KOMUT ÜRETİCİ
 * Yüzlerce komutu tek tek dosyaya yazmak yerine, birkaç tablodan meta üretir.
 * Her şablon türünün TEK bir işleyicisi vardır (handlers.ts). Yeni komut = tabloya bir satır.
 */
import type { CommandMeta } from '../types.js';

// ---------------- Birim dönüştürücüler (her sıralı çift ayrı komut) ----------------
export const UNITS: Record<string, { label: string; units: Record<string, [string, number]> }> = {
  uzunluk: { label: 'Uzunluk', units: {
    mm: ['milimetre', 0.001], cm: ['santimetre', 0.01], m: ['metre', 1], km: ['kilometre', 1000],
    inc: ['inç', 0.0254], ft: ['feet', 0.3048], yd: ['yarda', 0.9144], mil: ['mil', 1609.344],
    dmil: ['deniz mili', 1852], um: ['mikrometre', 1e-6],
  } },
  agirlik: { label: 'Ağırlık', units: {
    mg: ['miligram', 1e-6], g: ['gram', 0.001], kg: ['kilogram', 1], ton: ['ton', 1000],
    lb: ['pound', 0.45359237], oz: ['ons', 0.028349523], st: ['stone', 6.35029318], ct: ['karat', 0.0002],
  } },
  veri: { label: 'Veri', units: {
    bit: ['bit', 0.125], b: ['bayt', 1], kb: ['kilobayt', 1e3], mb: ['megabayt', 1e6], gb: ['gigabayt', 1e9],
    tb: ['terabayt', 1e12], kib: ['kibibayt', 1024], mib: ['mebibayt', 1048576], gib: ['gibibayt', 1073741824],
  } },
  zaman: { label: 'Zaman', units: {
    ms: ['milisaniye', 0.001], sn: ['saniye', 1], dk: ['dakika', 60], sa: ['saat', 3600],
    gun: ['gün', 86400], hafta: ['hafta', 604800], ay: ['ay (30g)', 2592000], yil: ['yıl', 31536000],
  } },
  hiz: { label: 'Hız', units: {
    ms: ['m/s', 1], kmh: ['km/s', 1 / 3.6], mph: ['mil/saat', 0.44704], knot: ['knot', 0.514444], mach: ['mach', 343],
  } },
  alan: { label: 'Alan', units: {
    m2: ['metrekare', 1], km2: ['kilometrekare', 1e6], ha: ['hektar', 1e4], donum: ['dönüm', 1000],
    ft2: ['feetkare', 0.09290304], ac: ['akre', 4046.8564224], cm2: ['santimetrekare', 1e-4],
  } },
  hacim: { label: 'Hacim', units: {
    ml: ['mililitre', 0.001], l: ['litre', 1], m3: ['metreküp', 1000], gal: ['galon (ABD)', 3.785411784],
    floz: ['sıvı ons', 0.0295735], bardak: ['su bardağı (200ml)', 0.2], kasik: ['yemek kaşığı', 0.015],
  } },
  enerji: { label: 'Enerji', units: {
    j: ['joule', 1], kj: ['kilojoule', 1e3], cal: ['kalori', 4.184], kcal: ['kilokalori', 4184],
    wh: ['watt-saat', 3600], kwh: ['kilowatt-saat', 3.6e6], ev: ['elektronvolt', 1.602176634e-19],
  } },
  basinc: { label: 'Basınç', units: {
    pa: ['pascal', 1], kpa: ['kilopascal', 1e3], bar: ['bar', 1e5], atm: ['atmosfer', 101325], psi: ['psi', 6894.757], mmhg: ['mmHg', 133.322],
  } },
};
export const TEMPS = { c: 'Celsius', f: 'Fahrenheit', k: 'Kelvin' } as const;

// ---------------- Metin dönüşümleri ----------------
export const TEXT_TRANSFORMS: Record<string, string> = {
  buyuk: 'Metni BÜYÜK harfe çevirir', kucuk: 'Metni küçük harfe çevirir', ters: 'Metni tersine çevirir',
  baslik: 'Her Kelimenin İlk Harfini Büyütür', alay: 'mEtNi AlAyCı YaZaR', bosluksuz: 'Boşlukları siler',
  base64: 'Base64 kodlar', base64coz: 'Base64 çözer', url: 'URL kodlar', urlcoz: 'URL çözer',
  ikili: 'Metni ikili (binary) yazar', ikilicoz: 'İkili metni çözer', hexmetin: 'Metni hex yazar',
  morse: 'Mors alfabesine çevirir', morsecoz: 'Mors kodunu çözer', rot13: 'ROT13 şifreler',
  leet: 'M3tn1 l33t y4z4r', say: 'Karakter/kelime sayar', kelimeters: 'Kelime sırasını ters çevirir',
  sirala: 'Satırları alfabetik sıralar', tekil: 'Yinelenen satırları siler', alkis: 'Kelimeler 👏 arasına 👏 alkış',
  genis: 'Ｇｅｎｉｓ ｙａｚｉ', kucukbuyuk: 'kÜÇÜK/bÜYÜK harfleri değiştirir', slug: 'metni-url-slug-yapar',
  sesli: 'Sesli harfleri sayar', palindrom: 'Palindrom mu kontrol eder', karistir: 'Harfleri karıştırır',
};

// ---------------- Matematik ----------------
export const MATH_FNS: Record<string, string> = {
  karekok: 'Karekök', kup: 'Küp alır', kare: 'Kare alır', faktoriyel: 'Faktöriyel', fibonacci: 'n. Fibonacci',
  asal: 'Asal mı?', asalcarpan: 'Asal çarpanlara ayırır', obeb: 'OBEB (sayılar boşlukla)', okek: 'OKEK',
  ortalama: 'Aritmetik ortalama', medyan: 'Medyan', toplam: 'Toplam', carpim: 'Çarpım', stdsapma: 'Standart sapma',
  log: 'Doğal logaritma', log10: '10 tabanında log', sin: 'Sinüs (derece)', cos: 'Kosinüs (derece)', tan: 'Tanjant (derece)',
  derecerad: 'Dereceyi radyana', raddere: 'Radyanı dereceye', yuzde: 'a b → a, b\'nin yüzde kaçı', mutlak: 'Mutlak değer',
  yuvarla: 'Yuvarlar', roma: 'Sayıyı Roma rakamına', romacoz: 'Roma rakamını sayıya', kdv: 'Tutara %20 KDV ekler',
  bmi: 'Vücut kitle indeksi (kg cm)', hesapla: 'Güvenli ifade hesaplayıcı (2*(3+4)^2)',
};

export const HASHES = ['md5', 'sha1', 'sha256', 'sha384', 'sha512', 'sha3-256', 'sha3-512'] as const;
export const BASES: Record<string, number> = { ikilik: 2, sekizlik: 8, onluk: 10, onaltilik: 16, otuzaltilik: 36 };

// ---------------- Etkileşim (rol yapma) komutları ----------------
export const REACTIONS: Record<string, [string, string]> = {
  saril: ['🤗', '{a}, {t} kişisine sımsıkı sarıldı'], tokat: ['👋', '{a}, {t} kişisine şaplak attı'],
  beslen: ['🍕', '{a}, {t} kişisine pizza ısmarladı'], selamla: ['🫡', '{a}, {t} kişisini selamladı'],
  alkisla: ['👏', '{a}, {t} için ayakta alkışlıyor'], kutla: ['🎉', '{a}, {t} kişisini kutladı'],
  dans: ['💃', '{a}, {t} ile dans ediyor'], beslefil: ['🐘', '{a}, {t} kişisine fil hediye etti (?)'],
  ates: ['🔥', '{a}, {t} kişisine roket fırlattı (Stark Industries onaylı)'], kalkan: ['🛡️', '{a}, {t} kişisini Kaptan\'ın kalkanıyla korudu'],
  cekic: ['🔨', '{a}, {t} kişisine Mjölnir\'i uzattı — kaldırabilirse'], snap: ['🫰', '{a} parmak şıklattı; {t} toza dönüştü'],
  ag: ['🕸️', '{a}, {t} kişisini ağla yakaladı'], selfie: ['🤳', '{a}, {t} ile selfie çekti'], kahve: ['☕', '{a}, {t} kişisine kahve getirdi'],
  cay: ['🫖', '{a}, {t} kişisine tavşan kanı çay koydu'], cicek: ['💐', '{a}, {t} kişisine çiçek verdi'], ovgu: ['🌟', '{a}, {t} kişisini göklere çıkardı'],
  dusun: ['🤔', '{a}, {t} hakkında derin düşüncelere daldı'], gul: ['😂', '{a}, {t} yüzünden kahkaha attı'], ag2: ['😭', '{a}, {t} yüzünden ağladı'],
  yumruk: ['🤜', '{a} ile {t} yumruk tokuşturdu'], beşlik: ['🙌', '{a} ile {t} beşlik çaktı'], el: ['🤝', '{a}, {t} ile el sıkıştı'],
  uyu: ['😴', '{a}, {t} kişisine ninni söyledi'], bak: ['👀', '{a}, {t} kişisine dikkatle bakıyor'], kaç: ['🏃', '{a}, {t} kişisinden kaçıyor'],
  koru: ['🦾', '{a}, {t} için Iron Legion\'ı görevlendirdi'], isinla: ['🌀', '{a}, {t} kişisini Doctor Strange portalıyla ışınladı'], hulk: ['💚', '{a}, {t} için HULK MODUNA geçti'],
};

// ---------------- Rastgele seçiciler ----------------
export const RANDOMS: Record<string, { desc: string; list: string[] }> = {
  yazitura: { desc: 'Yazı tura atar', list: ['🪙 Yazı', '🪙 Tura'] },
  zar: { desc: 'Zar atar', list: ['⚀ 1', '⚁ 2', '⚂ 3', '⚃ 4', '⚄ 5', '⚅ 6'] },
  sekiztop: { desc: 'Sihirli 8 topu', list: ['Kesinlikle evet, efendim.', 'Verilere göre: hayır.', 'Belirsiz. Tekrar sorun.', 'Olasılık %87.', 'Buna güvenmezdim.', 'Görünüşe göre evet.', 'Bay Stark olsa "kesinlikle" derdi.', 'Hesaplamalarım olumsuz.'] },
  renk: { desc: 'Rastgele renk', list: ['🔴 Kırmızı', '🟠 Turuncu', '🟡 Sarı', '🟢 Yeşil', '🔵 Mavi', '🟣 Mor', '⚫ Siyah', '⚪ Beyaz'] },
  kahraman: { desc: 'Rastgele Marvel kahramanı', list: ['Iron Man', 'Captain America', 'Thor', 'Hulk', 'Black Widow', 'Hawkeye', 'Spider-Man', 'Doctor Strange', 'Black Panther', 'Scarlet Witch', 'Vision', 'Ant-Man', 'Wasp', 'Captain Marvel', 'Falcon', 'Winter Soldier', 'Loki', 'Star-Lord', 'Gamora', 'Groot', 'Rocket', 'Shang-Chi', 'Moon Knight', 'She-Hulk', 'Ms. Marvel'] },
  kotu: { desc: 'Rastgele kötü karakter', list: ['Thanos', 'Ultron', 'Loki', 'Red Skull', 'Hela', 'Killmonger', 'Kang', 'Vulture', 'Mysterio', 'Green Goblin', 'Doctor Octopus', 'Dormammu', 'Ego', 'Ronan', 'Zemo'] },
  yemek: { desc: 'Ne yesem?', list: ['Lahmacun', 'Mantı', 'İskender', 'Karnıyarık', 'Menemen', 'Pide', 'Döner', 'Kuru fasulye-pilav', 'Hünkar beğendi', 'Köfte', 'Çiğ köfte dürüm', 'Shawarma (Avengers usulü)'] },
  film: { desc: 'Film önerisi', list: ['Iron Man (2008)', 'Avengers: Endgame', 'Inception', 'Interstellar', 'Yüzüklerin Efendisi', 'The Dark Knight', 'Babam ve Oğlum', 'G.O.R.A.', 'Matrix', 'Spider-Man: Into the Spider-Verse'] },
  soz: { desc: 'Motivasyon sözü', list: ['Bazen koşmadan önce yürümeyi öğrenmelisin.', 'Kahraman olmak için zırh şart değil.', 'Hatalar, yükseltme notlarıdır.', 'Bir plan yapın; sonra B planını.', 'Mükemmellik bir alışkanlıktır.', 'Bugün yapabileceğini yarına bırakma — yarın yeni hata ayıklamalar var.'] },
  saka: { desc: 'Jarvis şakası', list: ['Efendim, Wi-Fi şifresini değiştirdim. Yeni şifre: "değiştirdim". Bitişik.', 'Kahve makinesine AI ekledim; artık o da pazartesileri sevmiyor.', 'Kodunuzda hata yok efendim. Sadece belgelenmemiş özellikler var.', 'Zırhı yıkadım efendim; maalesef 60 derecede.', 'Thanos parmak şıklattı, yarım ekip gitti. Ben de toplantıyı iptal ettim — aynı etki.'] },
  kart: { desc: 'Desteden kart çeker', list: ['♠', '♥', '♦', '♣'].flatMap((s) => ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'].map((r) => `${r}${s}`)) },
  tkm: { desc: 'Taş-kağıt-makas (bot seçer)', list: ['🪨 Taş', '📄 Kağıt', '✂️ Makas'] },
  sayi: { desc: '1-100 arası sayı', list: Array.from({ length: 100 }, (_, i) => String(i + 1)) },
  harf: { desc: 'Rastgele harf', list: 'ABCÇDEFGĞHIİJKLMNOÖPRSŞTUÜVYZ'.split('') },
  emoji: { desc: 'Rastgele emoji', list: ['🦾', '🤖', '⚡', '🛰️', '🧠', '🔋', '🛡️', '🕸️', '🔨', '💎', '🪐', '🌌'] },
  sehir: { desc: 'Rastgele il', list: ['Adana', 'Ankara', 'Antalya', 'Bursa', 'Diyarbakır', 'Erzurum', 'Eskişehir', 'Gaziantep', 'İstanbul', 'İzmir', 'Kayseri', 'Konya', 'Malatya', 'Mardin', 'Rize', 'Samsun', 'Trabzon', 'Van'] },
  ulke: { desc: 'Rastgele ülke', list: ['Türkiye', 'Japonya', 'Brezilya', 'Kanada', 'Norveç', 'Mısır', 'Hindistan', 'Meksika', 'İtalya', 'Wakanda (kurgusal)', 'Sokovia (kurgusal)', 'Latveria (kurgusal)'] },
  hayvan: { desc: 'Rastgele hayvan', list: ['🦁 Aslan', '🐺 Kurt', '🦅 Kartal', '🐬 Yunus', '🐢 Kaplumbağa', '🦊 Tilki', '🐼 Panda', '🦝 Rakun (Rocket!)', '🐿️ Sincap (Squirrel Girl!)'] },
  gorev: { desc: 'Günlük mini görev', list: ['Bugün bir kişiye teşekkür et.', '10 dakika yürüyüş yap.', 'Bir kitaptan 5 sayfa oku.', 'Masanı topla.', 'Yeni bir kelime öğren.', 'Bir arkadaşını oyuna davet et.'] },
  evethayir: { desc: 'Evet mi hayır mı', list: ['✅ Evet', '❌ Hayır'] },
};

export function generateTemplateCommands(): CommandMeta[] {
  const out: CommandMeta[] = [];

  for (const [dim, d] of Object.entries(UNITS)) {
    for (const [from, [fromName]] of Object.entries(d.units)) {
      for (const [to, [toName]] of Object.entries(d.units)) {
        if (from === to) continue;
        out.push({
          name: `${from}-${to}`, category: 'araclar',
          description: `${d.label}: ${fromName} → ${toName}`, usage: `${from}-${to} <sayı>`,
          keywords: [dim, fromName, toName, 'çevir', 'dönüştür'],
          args: [{ name: 'deger', type: 'number', required: true, description: 'Değer' }],
          source: { kind: 'template', template: 'convert', params: { dim, from, to } },
        });
      }
    }
  }
  for (const from of Object.keys(TEMPS)) for (const to of Object.keys(TEMPS)) {
    if (from === to) continue;
    out.push({
      name: `${from}-${to}`, category: 'araclar', description: `Sıcaklık: ${TEMPS[from as 'c']} → ${TEMPS[to as 'c']}`,
      keywords: ['sıcaklık', 'derece'], args: [{ name: 'deger', type: 'number', required: true, description: 'Değer' }],
      source: { kind: 'template', template: 'temp', params: { from, to } },
    });
  }
  for (const [fn, desc] of Object.entries(TEXT_TRANSFORMS)) {
    out.push({ name: fn, category: 'araclar', description: desc, usage: `${fn} <metin>`, keywords: ['metin', 'yazı'],
      args: [{ name: 'metin', type: 'text', required: true, description: 'Metin' }],
      source: { kind: 'template', template: 'text', params: { fn } } });
  }
  for (const [fn, desc] of Object.entries(MATH_FNS)) {
    out.push({ name: fn, category: 'araclar', description: `Matematik: ${desc}`, usage: `${fn} <sayılar>`, keywords: ['matematik', 'hesap'],
      args: [{ name: 'girdi', type: 'text', required: true, description: 'Sayı(lar)' }],
      source: { kind: 'template', template: 'math', params: { fn } } });
  }
  for (const algo of HASHES) {
    out.push({ name: `hash-${algo}`, category: 'gelistirici', description: `${algo.toUpperCase()} özeti`, keywords: ['hash', 'özet', 'şifre'],
      args: [{ name: 'metin', type: 'text', required: true, description: 'Metin' }],
      source: { kind: 'template', template: 'hash', params: { algo } } });
  }
  for (const [fromN, from] of Object.entries(BASES)) for (const [toN, to] of Object.entries(BASES)) {
    if (from === to) continue;
    out.push({ name: `${fromN}-${toN}`, category: 'gelistirici', description: `Taban ${from} → ${to}`, keywords: ['taban', 'sayı sistemi', 'binary', 'hex'],
      args: [{ name: 'sayi', type: 'string', required: true, description: 'Sayı' }],
      source: { kind: 'template', template: 'base', params: { from, to } } });
  }
  for (const [verb, [emoji, text]] of Object.entries(REACTIONS)) {
    out.push({ name: verb, category: 'eglence', description: `${emoji} ${text.replace('{a}', 'Sen').replace('{t}', 'birisi')}`,
      args: [{ name: 'hedef', type: 'user', required: true, description: 'Kişi' }], cooldownMs: 3000,
      source: { kind: 'template', template: 'reaction', params: { emoji, text } } });
  }
  for (const [name, r] of Object.entries(RANDOMS)) {
    out.push({ name, category: 'eglence', description: r.desc, cooldownMs: 1500,
      source: { kind: 'template', template: 'random', params: { list: r.list } } });
  }
  // Rastgele çoklu atış varyantları: 2zar..10zar, d4..d100
  for (let n = 2; n <= 10; n++) out.push({ name: `${n}zar`, category: 'eglence', description: `${n} zar birden atar`,
    source: { kind: 'template', template: 'dice', params: { count: n, sides: 6 } } });
  for (const s of [4, 8, 10, 12, 20, 100]) out.push({ name: `d${s}`, category: 'eglence', description: `${s} yüzlü zar (RPG)`,
    source: { kind: 'template', template: 'dice', params: { count: 1, sides: s } } });
  return out;
}
