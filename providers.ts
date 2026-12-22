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

export const REGISTRY: Record<string, ImageProvider> = { imagen, flux };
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
