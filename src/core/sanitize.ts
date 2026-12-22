/**
 * ÇIKTI GÜVENLİĞİ
 *  - Toplu etiket engeli: @everyone / @here (ve araya boşluk, sıfır genişlikli karakter, tam genişlik harf
 *    konmuş varyantları) metinde görünür kalır ama kimseyi etiketlemez.
 *  - Sır sızıntısı engeli: ortam değişkenlerindeki anahtarlar ve bilinen anahtar biçimleri maskelenir.
 *  - Talimat sızıntısı tespiti: sistem talimatının parçalarını içeren cevaplar engellenir.
 */
const ZW = '\u200b';

/** "@everyone" → "@\u200beveryone" (görünür ama etiketlemez). Sıfır genişlikli ve tam genişlikli hileleri de yakalar. */
export function neutralizeMentions(text: string): string {
  if (!text) return text;
  const cleaned = text.normalize('NFKC'); // ＠ｅｖｅｒｙｏｎｅ → @everyone
  return cleaned.replace(/@[\s\u200b-\u200f\u2060\ufeff]*(everyone|here)/gi, (_m, w) => `@${ZW}${w}`);
}

const SECRET_ENV = ['TEBHOS_TOKEN', 'GEMINI_API_KEY', 'CF_API_TOKEN', 'CF_ACCOUNT_ID', 'DATABASE_URL', 'REDIS_URL', 'DEEPGRAM_API_KEY', 'CARTESIA_API_KEY', 'ELEVENLABS_API_KEY', 'FAL_KEY'];
const SECRET_PATTERNS = [
  /AIza[0-9A-Za-z_\-]{20,}/g, // Google API anahtarı
  /cfut_[0-9A-Za-z_\-]{20,}/g, // Cloudflare token
  /(postgres(ql)?|rediss?):\/\/[^\s"'`]+/gi, // bağlantı adresleri
  /sk-[0-9A-Za-z]{20,}/g,
];

export function redactSecrets(text: string): string {
  let out = text;
  for (const k of SECRET_ENV) {
    const v = process.env[k];
    if (v && v.length >= 8) out = out.split(v).join('[gizli]');
  }
  for (const re of SECRET_PATTERNS) out = out.replace(re, '[gizli]');
  return out;
}

/** Sistem talimatına ait ayırt edici satırlar cevapta geçiyorsa sızıntı say */
const PROMPT_MARKERS = [/YETENEKLER \(araçlar\)/i, /Sen J\.A\.R\.V\.I\.S\.'sin/i, /komut_calistir/i, /hafiza_kaydet/i, /gorsel_olustur/i, /web_ara/i, /haber_getir/i, /komut_ara/i, /systemInstruction/i, /GİZLİLİK KURALI/i];
export function looksLikePromptLeak(text: string): boolean {
  return PROMPT_MARKERS.filter((r) => r.test(text)).length >= 2;
}

/** Yapay zekâ cevabını kanala göndermeden önce temizler */
export function guardAiOutput(text: string, refusal: string): string {
  if (looksLikePromptLeak(text)) return refusal;
  return neutralizeMentions(redactSecrets(text));
}
