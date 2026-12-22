/**
 * LLM soyutlama katmanı. Varsayılan sağlayıcı Google Gemini (@google/genai).
 * Başka bir sağlayıcı (OpenAI, Anthropic, yerel model) eklemek = LLMProvider arayüzünü uygulamak.
 */
import { GoogleGenAI, type Content, type Part } from '@google/genai';
import { config } from '../../config.js';

export interface ToolDecl {
  name: string;
  description: string;
  parameters: Record<string, unknown>; // JSON Schema
}
export interface ToolCall { id?: string; name: string; args: Record<string, unknown> }

export type Turn = Content; // { role: 'user'|'model', parts: Part[] }
export type { Part };

export interface ChatRequest {
  system: string;
  history: Turn[];
  tools?: ToolDecl[];
  model?: string;
  temperature?: number;
  forceTool?: boolean; // en az bir araç çağırmaya zorla (NL→komut)
  maxTokens?: number;
  signal?: AbortSignal;
}
export interface ChatResponse { text: string; toolCalls: ToolCall[]; content?: Content }

export interface LLMProvider {
  chat(req: ChatRequest): Promise<ChatResponse>;
  stream(req: ChatRequest): AsyncGenerator<string>;
  embed(text: string): Promise<number[]>;
  /** Google Search ile temellendirilmiş web araması (kaynaklarıyla) */
  groundedSearch(query: string): Promise<{ text: string; sources: { title: string; url: string }[] }>;
  raw(): GoogleGenAI;
}

/** Modele uygun "düşünme" ayarı: Gemini 3 → seviye, 2.5 Flash → bütçe 0. Hız için düşük tutulur. */
function thinkingFor(model: string, level = config.AI_THINKING): Record<string, unknown> | undefined {
  if (/^gemini-3/.test(model)) return { thinkingLevel: level.toUpperCase() };
  if (/^gemini-2\.5-flash/.test(model)) return { thinkingBudget: 0 };
  return undefined;
}

// Zaman aşımında tekrar DENEME (kullanıcıyı daha da bekletir); sadece anlık yoğunlukta kısa bir tekrar
const retryable = (e: unknown) => /429|500|502|503|UNAVAILABLE|RESOURCE_EXHAUSTED|fetch failed|ECONNRESET|overloaded/i.test(String((e as Error)?.message ?? e));
const thinkingRejected = (e: unknown) => /thinking/i.test(String((e as Error)?.message ?? e));

/** Geçici hatalarda (kota anlık dolması, sunucu yoğunluğu, zaman aşımı) kısa beklemeyle yeniden dener */
async function withRetry<T>(fn: (attempt: number) => Promise<T>, tries = 2): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try { return await fn(i); } catch (e) {
      last = e;
      if ((e as Error)?.name === 'AbortError' || /abort|timeout/i.test(String((e as Error)?.message))) break;
      if (!retryable(e) && !thinkingRejected(e)) break;
      await new Promise((r) => setTimeout(r, 700));
    }
  }
  throw last;
}

class GeminiProvider implements LLMProvider {
  private ai: GoogleGenAI;
  constructor(apiKey: string) { this.ai = new GoogleGenAI({ apiKey }); }
  raw() { return this.ai; }

  private cfg(req: ChatRequest, model: string, noThinking = false) {
    const timeout = AbortSignal.timeout(config.AI_TIMEOUT_MS);
    const thinking = noThinking ? undefined : thinkingFor(model);
    return {
      systemInstruction: req.system,
      temperature: req.temperature ?? 0.7,
      maxOutputTokens: req.maxTokens,
      abortSignal: req.signal ? AbortSignal.any([req.signal, timeout]) : timeout,
      ...(thinking ? { thinkingConfig: thinking } : {}),
      tools: req.tools?.length
        ? [{ functionDeclarations: req.tools.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: t.parameters })) }]
        : undefined,
      toolConfig: req.tools?.length && req.forceTool ? { functionCallingConfig: { mode: 'ANY' as any } } : undefined,
    };
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    const model = req.model ?? config.GEMINI_CHAT_MODEL;
    let noThinking = false;
    const r = await withRetry(async () => {
      try {
        return await this.ai.models.generateContent({ model, contents: req.history, config: this.cfg(req, model, noThinking) });
      } catch (e) { if (thinkingRejected(e)) noThinking = true; throw e; }
    });
    return {
      text: r.text ?? '',
      toolCalls: (r.functionCalls ?? []).map((f) => ({ id: f.id, name: f.name ?? '', args: (f.args ?? {}) as Record<string, unknown> })),
      content: r.candidates?.[0]?.content,
    };
  }

  async *stream(req: ChatRequest): AsyncGenerator<string> {
    const model = req.model ?? config.GEMINI_FAST_MODEL;
    const s = await withRetry(() => this.ai.models.generateContentStream({ model, contents: req.history, config: this.cfg(req, model) }), 2);
    for await (const chunk of s) {
      if (req.signal?.aborted) return;
      if (chunk.text) yield chunk.text;
    }
  }

  async embed(text: string): Promise<number[]> {
    const r = await withRetry(() => this.ai.models.embedContent({
      model: config.GEMINI_EMBED_MODEL,
      contents: text.slice(0, 8000),
      config: { outputDimensionality: config.EMBED_DIM, abortSignal: AbortSignal.timeout(8000) },
    }), 2);
    const v = r.embeddings?.[0]?.values;
    if (!v) throw new Error('embedding boş döndü');
    // MRL ile kısaltılmış vektörler normalize edilmeli (kosinüs için)
    const n = Math.hypot(...v) || 1;
    return v.map((x) => x / n);
  }

  async groundedSearch(query: string) {
    const model = config.GEMINI_CHAT_MODEL;
    const thinking = thinkingFor(model);
    const r = await withRetry(() => this.ai.models.generateContent({
      model,
      contents: [{ role: 'user', parts: [{ text: `Şu konuda güncel ve doğrulanmış bilgiyi Türkçe, maddeler halinde özetle (tarihleri belirt): ${query}` }] }],
      config: { tools: [{ googleSearch: {} }], temperature: 0.2, abortSignal: AbortSignal.timeout(config.AI_TIMEOUT_MS), ...(thinking ? { thinkingConfig: thinking } : {}) },
    }), 2);
    const chunks = r.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
    const sources = chunks.map((c) => ({ title: c.web?.title ?? '', url: c.web?.uri ?? '' })).filter((s) => s.url).slice(0, 6);
    return { text: r.text ?? '', sources };
  }
}

let instance: LLMProvider | null = null;
export function llm(): LLMProvider {
  if (!instance) {
    if (!config.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY tanımlı değil — yapay zeka özellikleri kapalı');
    instance = new GeminiProvider(config.GEMINI_API_KEY);
  }
  return instance;
}
export const aiEnabled = () => !!config.GEMINI_API_KEY;
