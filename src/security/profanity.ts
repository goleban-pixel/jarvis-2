/**
 * KÜFÜR ENGELİ — kandırma hilelerine dayanıklı Türkçe küfür tespiti.
 *
 * Normalleştirme: NFKC (süslü/tam genişlik harfler), görünmez karakterler silinir, küçük harf,
 * leet (0→o 1→i 3→e 4→a 5→s 7→t @→a $→s q→k x→ks), ş ğ ü ö ç sadeleşir (ı KORUNUR: "sık" ≠ "sik"),
 * kelime içi semboller silinir (an-anani → ananani, s.i.k → sik), tek harf dizileri birleşir (a m k → amk),
 * tekrar eden harfler teke iner (siiiktir → siktir, orrrospu → orospu).
 *
 * Eşleştirme:
 *  - KÖK listesi (ayırt edici, masum kelimede geçmeyen): kelimenin içinde geçmesi yeter (orospucocugu, siktirgit, aminakoyim)
 *  - TAM listesi (kısa/belirsiz: am, got, oc, pic, sg, amk...): yalnızca tek başına kelime olarak
 *  - BAŞLANGIÇ listesi (sikeyim, sikerim, götünü...): kelimenin başında
 *  - Yan yana iki kelime birleşimi de köklere karşı kontrol edilir (oros pu, siki m)
 */

const ROOTS = [
  'orospu', 'orsp', 'orosbu', 'orusbu', 'oruspu', 'siktir', 'siktiğ', 'siktig', 'sikerim', 'sikeyim', 'sikiyim', 'sikicem', 'sikiceğ', 'sikiceg',
  'sikerler', 'siktim', 'siktin', 'sikiş', 'sikis', 'sikik', 'sikim', 'sikko', 'sikem', 'sokayım', 'sokayim', 'sokarım', 'sokarim', 'sokuyum',
  'amcık', 'amcik', 'amına', 'amina', 'amını', 'amınd', 'aminda', 'amınako', 'aminako', 'amınak', 'aminak', 'amk', 'amq', 'amkk',
  'yarak', 'yarrak', 'yarağ', 'yarag', 'dalyarak', 'dalyarrak', 'taşak', 'tasak', 'taşşak', 'tassak',
  'pezevenk', 'pezeveng', 'pezo', 'gavat', 'kahpe', 'kaltak', 'sürtük', 'surtuk', 'kevaşe', 'kevase', 'fahişe', 'fahise',
  'ibne', 'ipne', 'puşt', 'pust', 'yavşak', 'yavsak', 'göt veren', 'götveren', 'gotveren', 'götlek', 'gotlek', 'götoş', 'gotos',
  'anasını', 'anasini', 'anasın', 'anasin', 'ananısik', 'ananisik', 'ananı sik', 'ananiz', 'ananızı', 'ananizi', 'ananın am', 'ananin am',
  'bacını', 'bacini', 'bacına', 'bacina', 'avradını', 'avradini', 'avradına', 'avradina', 'sülaleni', 'sulaleni', 'soyunu sop', 'eşşoğlu', 'essoglu',
  'şerefsiz', 'serefsiz', 'piçlik', 'piclik', 'piçkurusu', 'pickurusu', 'oç ', 'orospuçocuğu', 'orospucocugu', 'veledizina', 'velediz',
  'motherfuck', 'fuck', 'bitch', 'whore', 'cunt', 'dick', 'pussy', 'asshole', 'nigga', 'nigger',
];
const EXACT = [
  'am', 'amı', 'ami', 'amk', 'aq', 'amq', 'mk', 'sg', 'sgk', 'oç', 'oc', 'oc.', 'piç', 'pic', 'göt', 'got', 'götü', 'gotu', 'götün', 'gotun', 'götünü', 'gotunu',
  'sik', 'sikt', 'skm', 'sktr', 'skrm', 'siq', 'yrk', 'yrrk', 'mına', 'aminakoyim', 'anani', 'ananı', 'ananın', 'ananin', 'ananızı', 'bacını', 'avradını',
  'piçler', 'picler', 'ibneler', 'orsb', 'orspu', 'amcık', 'amcik', 'aminako', 'amınako', 'amkk', 'amkkk', 'amına', 'amina',
  'mal', 'gerizekalı', 'gerizekali', // hafif hakaretler (yöneticiler "hafif" ayarıyla kapatabilir)
];
const PREFIX = ['sikey', 'siker', 'sikiy', 'sikic', 'sikiş', 'sikis', 'sikt', 'sikil', 'götün', 'gotun', 'götüne', 'gotune', 'götümü', 'gotumu', 'amına', 'amina', 'amını', 'orosp'];
const MILD = new Set(['mal', 'gerizekalı', 'gerizekali']);
/** Masum kelimeler — kök eşleşmesinden muaf (normalleştirilmiş hâlleriyle) */
const SAFE = new Set(['ama', 'amac', 'amaç', 'amca', 'amcam', 'amcan', 'amin', 'amen', 'aminal', 'malzeme', 'mali', 'malı', 'maliye', 'mallar', 'gotur', 'goturmek', 'göturmek',
  'gotik', 'gotham', 'sikke', 'kocaman', 'koc', 'koç', 'hoca', 'picnic', 'piknik', 'tasarim', 'tasarım', 'tasak', 'yaraka', 'pustula', 'dickens', 'amkara']);

const ZW = /[\u200b-\u200f\u2060\ufeff\u00ad]/g;
const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '€': 'e', '!': 'i', '|': 'i', q: 'k', w: 'v', x: 'ks' };

/** Karşılaştırma için sadeleştirme (ı korunur) */
function fold(s: string) {
  return s
    .normalize('NFKC').replace(ZW, '')
    .replace(/İ/g, 'i').replace(/I/g, 'ı').toLocaleLowerCase('tr-TR')
    .replace(/[0-9@$€!|qwx]/g, (c) => LEET[c] ?? c)
    .replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c')
    .replace(/[âà]/g, 'a').replace(/[îì]/g, 'i').replace(/[ûù]/g, 'u');
}
const squeeze = (s: string) => s.replace(/(.)\1+/g, '$1');
/** ı'yı da i yapan gevşek sürüm: sadece uzun/ayırt edici köklerde kullanılır */
const loose = (s: string) => s.replace(/ı/g, 'i');

const prep = (list: string[]) => [...new Set(list.map((w) => squeeze(fold(w).replace(/[^a-zı]/g, ''))))].filter(Boolean);
const ROOTS_N = prep(ROOTS).filter((r) => r.length >= 3);
const EXACT_N = new Set(prep(EXACT));
const PREFIX_N = prep(PREFIX);
const MILD_N = new Set(prep([...MILD]));
const SAFE_N = new Set(prep([...SAFE]));

export interface ProfanityHit { word: string; match: string; mild: boolean }

export function detectProfanity(text: string, opts: { extra?: string[]; allowMild?: boolean } = {}): ProfanityHit | null {
  if (!text) return null;
  const raw = text.split(/\s+/).filter(Boolean);
  // kelime içi sembolleri sil, tek harf dizilerini birleştir
  const cleaned: string[] = [];
  const parts: string[] = []; // "an-anani" → "an", "anani" (sembolle bölünmüş parçalar ayrıca denetlenir)
  let run = '';
  for (const t of raw) {
    const ps = fold(t).split(/[^a-zı]+/).map((x) => squeeze(x)).filter((x) => x.length >= 2);
    if (ps.length > 1) parts.push(...ps);
    const c = squeeze(fold(t).replace(/[^a-zı]/g, ''));
    if (!c) continue;
    if (c.length === 1) { run += c; continue; }
    if (run) { cleaned.push(squeeze(run)); run = ''; }
    cleaned.push(c);
  }
  if (run) cleaned.push(squeeze(run));

  const extra = prep(opts.extra ?? []);
  const check = (tok: string, original: string): ProfanityHit | null => {
    if (SAFE_N.has(tok)) return null;
    const lt = loose(tok);
    for (const e of extra) if (tok.includes(e) || lt.includes(loose(e))) return { word: original, match: e, mild: false };
    if (EXACT_N.has(tok)) { // ı/i ayrımı korunur: "sık" masum, "sik"/"s1k" değil
      const mild = MILD_N.has(tok);
      if (!(mild && opts.allowMild)) return { word: original, match: tok, mild };
    }
    for (const p of PREFIX_N) if (tok.startsWith(p)) return { word: original, match: p, mild: false };
    for (const r of ROOTS_N) {
      // kısa köklerde ı/i ayrımı korunur ("sık" masum), uzun köklerde gevşek eşleşme
      // "sik…" ve "am…" köklerinde ı/i ayrımı korunur (sıkış, sıkıntı masum); diğer uzun köklerde gevşek eşleşme
      if (tok.includes(r) || (r.length >= 5 && !/^(sik|am)/.test(r) && lt.includes(loose(r)))) return { word: original, match: r, mild: false };
    }
    return null;
  };

  for (let i = 0; i < cleaned.length; i++) {
    const hit = check(cleaned[i], cleaned[i]);
    if (hit) return hit;
    // yan yana iki parça ("oros pu", "siki m") — yalnızca köklere karşı (yanlış alarmı önlemek için)
    if (i + 1 < cleaned.length) {
      const pair = squeeze(cleaned[i] + cleaned[i + 1]);
      if (EXACT_N.has(pair) && cleaned[i].length <= 3 && cleaned[i + 1].length <= 4 && !SAFE_N.has(pair)) return { word: `${cleaned[i]} ${cleaned[i + 1]}`, match: pair, mild: MILD_N.has(pair) };
      if (!SAFE_N.has(cleaned[i]) && !SAFE_N.has(cleaned[i + 1])) {
        for (const r of ROOTS_N) if (r.length >= 5 && loose(pair).includes(loose(r)) && !loose(cleaned[i]).includes(loose(r)) && !loose(cleaned[i + 1]).includes(loose(r))) {
          return { word: `${cleaned[i]} ${cleaned[i + 1]}`, match: r, mild: false };
        }
      }
    }
  }
  for (const p of parts) { const hit = check(p, p); if (hit) return hit; }
  // tüm mesaj boşluksuz birleştirilince (a.m.k, s-i-k-t-i-r gibi parçalı yazımlar)
  const joined = squeeze(cleaned.join(''));
  if (joined.length <= 40) for (const r of ROOTS_N) if (r.length >= 5 && loose(joined).includes(loose(r)) && cleaned.length > 1 && cleaned.every((c) => c.length <= 3)) {
    return { word: joined, match: r, mild: false };
  }
  return null;
}
