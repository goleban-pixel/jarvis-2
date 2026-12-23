/**
 * Görsel sağlayıcı soyutlaması: Imagen (Gemini API) · Flux (fal.ai) · Gemini görsel düzenleme
 * Yeni sağlayıcı (Stable Diffusion/Replicate vb.) = ImageProvider arayüzünü uygulayıp REGISTRY'e eklemek.
 */
import { config } from '../config.js';
import { llm } from '../ai/llm/provider.js';

export interface ImageResult { data: Buffer; mime: string }
export interface ImageProvider {
  name: string;
  generate(prompt: string, aspect?: string): Promise<ImageResult>;
}

/** Google hatalarını kullanıcıya anlaşılır Türkçe mesaja çevirir (ham JSON göstermez) */
function friendly(e: unknown): Error {
  const m = String((e as Error)?.message ?? e);
  if (/404|NOT_FOUND|not found/i.test(m)) return new Error('Görsel modeli bulunamadı. Yönetici: IMAGEN_MODEL ayarını gemini-3.1-flash-image yapın.');
  if (/free_tier|limit: 0|prepayment|depleted/i.test(m)) return new Error('Görsel çizimi için Google API faturalandırması (ya da Pro kredisi) etkin değil. Yönetici AI Studio\'da "Set up billing" yapmalı.');
  if (/429|quota|RESOURCE_EXHAUSTED/i.test(m)) return new Error('Görsel kotası doldu, biraz sonra tekrar deneyin.');
  if (/billing|paid|FAILED_PRECONDITION/i.test(m)) return new Error('Bu görsel modeli ücretli API planı istiyor.');
  if (/safety|blocked|SAFETY|PROHIBITED/i.test(m)) return new Error('Bu istek güvenlik filtresine takıldı; farklı bir tarif deneyin.');
  return e instanceof Error ? e : new Error(m);
}

/** Yeni nesil Gemini görsel modelleri (ör. gemini-3.1-flash-image) generateContent ile çalışır */
async function geminiImage(model: string, parts: any[], aspect?: string): Promise<ImageResult> {
  const r = await llm().raw().models.generateContent({
    model,
    contents: [{ role: 'user', parts }],
    config: { responseModalities: ['IMAGE', 'TEXT'], ...(aspect ? { imageConfig: { aspectRatio: aspect } } : {}) },
  });
  const part = r.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
  if (!part?.inlineData?.data) throw new Error(r.candidates?.[0]?.finishReason === 'SAFETY' ? 'SAFETY' : 'Görsel üretilemedi.');
  return { data: Buffer.from(part.inlineData.data, 'base64'), mime: part.inlineData.mimeType ?? 'image/png' };
}

const imagen: ImageProvider = {
  name: 'gemini',
  async generate(prompt, aspect = '1:1') {
    try {
      if (config.IMAGEN_MODEL.startsWith('gemini')) return await geminiImage(config.IMAGEN_MODEL, [{ text: prompt }], aspect);
      return await legacyImagen(prompt, aspect);
    } catch (e) { throw friendly(e); }
  },
};

async function legacyImagen(prompt: string, aspect: string): Promise<ImageResult> {
  {
    const r = await llm().raw().models.generateImages({
      model: config.IMAGEN_MODEL, prompt,
      config: { numberOfImages: 1, aspectRatio: aspect },
    });
    const b64 = r.generatedImages?.[0]?.image?.imageBytes;
    if (!b64) throw new Error(r.generatedImages?.[0]?.raiFilteredReason ?? 'Görsel üretilemedi (güvenlik filtresi olabilir).');
    return { data: Buffer.from(b64, 'base64'), mime: 'image/png' };
  }
}

const flux: ImageProvider = {
  name: 'flux',
  async generate(prompt, aspect = '1:1') {
    if (!config.FAL_KEY) throw new Error('FAL_KEY tanımlı değil');
    const size: Record<string, string> = { '1:1': 'square_hd', '16:9': 'landscape_16_9', '9:16': 'portrait_16_9', '4:3': 'landscape_4_3', '3:4': 'portrait_4_3' };
    const res = await fetch(`https://fal.run/${config.FLUX_MODEL}`, {
      method: 'POST', headers: { Authorization: `Key ${config.FAL_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, image_size: size[aspect] ?? 'square_hd', num_images: 1, enable_safety_checker: true }),
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) throw new Error(`fal.ai ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const j: any = await res.json();
    const url = j.images?.[0]?.url;
    if (!url) throw new Error('fal.ai görsel döndürmedi');
    const img = await fetch(url);
    return { data: Buffer.from(await img.arrayBuffer()), mime: img.headers.get('content-type') ?? 'image/jpeg' };
  },
};

/** Flux yalnızca İngilizceyi iyi anlar. İstemi ayrıntı kaybetmeden İngilizce bir çizim tarifine çevirir. */
async function toEnglish(prompt: string): Promise<string> {
  const turkish = /[çğıöşüÇĞİÖŞÜ]/.test(prompt) || /\b(bir|ve|ile|olan|gibi|araba|kedi|k[öo]pek|gece|g[üu]nd[üu]z|resmi|[çc]iz|renkli|uzay|deniz|da[gğ])\b/i.test(prompt);
  const english = /\b(the|an?|of|with|in|on|and|at|from)\b/i.test(prompt);
  if ((english && !turkish) || !config.GEMINI_API_KEY) return prompt;
  try {
    const r = await llm().chat({
      model: config.GEMINI_FAST_MODEL, temperature: 0.2, maxTokens: 300,
      system: 'You convert image requests (often Turkish) into ONE English prompt for a text-to-image model. Rules: keep EVERY detail the user gave (subject, count, colors, brand/model, camera angle, setting, weather, time of day, lighting, style, mood); put the main subject first; never add new objects, people or text the user did not ask for; if a country or city is mentioned, reflect it in the scenery; end with ", highly detailed, sharp focus". Output only the prompt.',
      history: [{ role: 'user', parts: [{ text: prompt }] }],
    });
    return r.text.trim().replace(/^["']|["']$/g, '') || prompt;
  } catch { return prompt; }
}

/** Cloudflare Workers AI — Flux Schnell (günlük ücretsiz kota) */
const cloudflare: ImageProvider = {
  name: 'cloudflare-flux',
  async generate(prompt) {
    if (!config.CF_ACCOUNT_ID || !config.CF_API_TOKEN) throw new Error('Yönetici: CF_ACCOUNT_ID ve CF_API_TOKEN ayarlarını girmeli.');
    const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${config.CF_ACCOUNT_ID}/ai/run/${config.CF_IMAGE_MODEL}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.CF_API_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: (await toEnglish(prompt)).slice(0, 2000), steps: Math.min(8, Number(process.env.CF_STEPS ?? 6)) }), // 6 adım: kalite/kota dengesi (günde ~130 görsel)
      signal: AbortSignal.timeout(60_000),
    });
    const ct = res.headers.get('content-type') ?? '';
    if (!res.ok) {
      const t = await res.text();
      if (res.status === 429 || /neuron|limit|quota|allocation/i.test(t)) throw new QuotaError('Bugünkü ücretsiz çizim hakkı doldu; gece 03:00\'te (TR) yenilenir.');
      if (res.status === 401 || res.status === 403) throw new Error('Cloudflare anahtarı geçersiz; yönetici CF_API_TOKEN ayarını kontrol etmeli.');
      throw new Error(`Cloudflare ${res.status}: ${t.slice(0, 150)}`);
    }
    if (ct.startsWith('image/')) return { data: Buffer.from(await res.arrayBuffer()), mime: ct };
    const j: any = await res.json();
    const b64 = j?.result?.image ?? j?.image;
    if (!b64) throw new Error('Cloudflare görsel döndürmedi.');
    return { data: Buffer.from(b64, 'base64'), mime: 'image/jpeg' };
  },
};

export class QuotaError extends Error {}

/**
 * Pollinations (yedek, ücretsiz). POLLINATIONS_KEY varsa yeni API (gen.pollinations.ai, daha hızlı),
 * yoksa anahtarsız eski uç (image.pollinations.ai) — anonim kullanımda ~15 sn'de 1 istek sınırı olduğu için istekler sıraya alınır.
 */
let pollLast = 0;
let pollChain: Promise<unknown> = Promise.resolve();
const pollinations: ImageProvider = {
  name: 'pollinations-flux',
  generate(prompt, aspect = '1:1') {
    const job = pollChain.then(async () => {
      const key = process.env.POLLINATIONS_KEY;
      const wait = key ? 0 : Math.max(0, pollLast + 16_000 - Date.now());
      if (wait) await new Promise((r) => setTimeout(r, wait));
      pollLast = Date.now();
      const [w, h] = ({ '16:9': [1344, 768], '9:16': [768, 1344], '4:3': [1152, 864], '3:4': [864, 1152] } as Record<string, number[]>)[aspect] ?? [1024, 1024];
      const p = encodeURIComponent((await toEnglish(prompt)).slice(0, 1500));
      const qs = `width=${w}&height=${h}&nologo=true&model=flux&seed=${Math.floor(Math.random() * 1e9)}`;
      const url = key ? `https://gen.pollinations.ai/image/${p}?${qs}` : `https://image.pollinations.ai/prompt/${p}?${qs}`;
      const res = await fetch(url, { headers: key ? { Authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(90_000) });
      const ct = res.headers.get('content-type') ?? '';
      if (!res.ok || !ct.startsWith('image/')) throw new Error(res.status === 429 ? 'Yedek çizim servisi yoğun; biraz sonra tekrar deneyin.' : `Yedek çizim servisi cevap vermedi (${res.status}).`);
      return { data: Buffer.from(await res.arrayBuffer()), mime: ct };
    });
    pollChain = job.catch(() => {});
    return job;
  },
};

export const REGISTRY: Record<string, ImageProvider> = { imagen, flux, cloudflare, pollinations };

/** Ana sağlayıcı; günlük kota biterse (veya kapalıysa) yedeğe geçer. Kota bitişi gün sonuna kadar hatırlanır. */
export async function generateWithFallback(prompt: string, aspect?: string): Promise<ImageResult & { provider: string }> {
  const main = provider();
  const { redis } = await import('../core/redis.js');
  const dayKey = `jv:img:quota:${main.name}:${new Date().toISOString().slice(0, 10)}`; // UTC günü = TR 03:00'te yenilenir
  const exhausted = await redis.get(dayKey).catch(() => null);
  if (!exhausted || main === pollinations) {
    try {
      return { ...(await main.generate(prompt, aspect)), provider: main.name };
    } catch (e) {
      if (!(e instanceof QuotaError) || process.env.IMAGE_FALLBACK === 'off') throw e;
      await redis.set(dayKey, '1', 'EX', 26 * 3600).catch(() => {});
    }
  }
  return { ...(await pollinations.generate(prompt, aspect)), provider: pollinations.name };
}
export const provider = () => REGISTRY[config.IMAGE_PROVIDER] ?? imagen;

/** Var olan görseli metin talimatıyla düzenler (Gemini görsel modeli) */
export async function editImage(sourceUrl: string, instruction: string): Promise<ImageResult> {
  const src = await fetch(sourceUrl, { signal: AbortSignal.timeout(20_000) });
  if (!src.ok) throw new Error('Kaynak görsel indirilemedi');
  const mime = src.headers.get('content-type') ?? 'image/png';
  const b64 = Buffer.from(await src.arrayBuffer()).toString('base64');
  // eski 2.5 düzenleme modeli kapandıysa, ana Gemini görsel modelini kullan
  const model = config.GEMINI_IMAGE_EDIT_MODEL.startsWith('gemini-2.5') && config.IMAGEN_MODEL.startsWith('gemini') ? config.IMAGEN_MODEL : config.GEMINI_IMAGE_EDIT_MODEL;
  try {
    return await geminiImage(model, [{ inlineData: { mimeType: mime, data: b64 } }, { text: instruction }]);
  } catch (e) { throw friendly(e); }
}
