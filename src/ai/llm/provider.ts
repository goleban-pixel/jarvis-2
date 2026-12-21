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

class GeminiProvider implements LLMProvider {
  private ai: GoogleGenAI;
  constructor(apiKey: string) { this.ai = new GoogleGenAI({ apiKey }); }
  raw() { return this.ai; }

  private cfg(req: ChatRequest) {
    return {
      systemInstruction: req.system,
      temperature: req.temperature ?? 0.7,
      maxOutputTokens: req.maxTokens,
      abortSignal: req.signal,
      tools: req.tools?.length
        ? [{ functionDeclarations: req.tools.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: t.parameters })) }]
        : undefined,
      toolConfig: req.tools?.length && req.forceTool ? { functionCallingConfig: { mode: 'ANY' as any } } : undefined,
    };
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    const r = await this.ai.models.generateContent({ model: req.model ?? config.GEMINI_CHAT_MODEL, contents: req.history, config: this.cfg(req) });
    return {
      text: r.text ?? '',
      toolCalls: (r.functionCalls ?? []).map((f) => ({ id: f.id, name: f.name ?? '', args: (f.args ?? {}) as Record<string, unknown> })),
      content: r.candidates?.[0]?.content,
    };
  }

  async *stream(req: ChatRequest): AsyncGenerator<string> {
    const s = await this.ai.models.generateContentStream({ model: req.model ?? config.GEMINI_FAST_MODEL, contents: req.history, config: this.cfg(req) });
    for await (const chunk of s) {
      if (req.signal?.aborted) return;
      if (chunk.text) yield chunk.text;
    }
  }

  async embed(text: string): Promise<number[]> {
    const r = await this.ai.models.embedContent({
      model: config.GEMINI_EMBED_MODEL,
      contents: text.slice(0, 8000),
      config: { outputDimensionality: config.EMBED_DIM },
    });
    const v = r.embeddings?.[0]?.values;
    if (!v) throw new Error('embedding boş döndü');
    // MRL ile kısaltılmış vektörler normalize edilmeli (kosinüs için)
    const n = Math.hypot(...v) || 1;
    return v.map((x) => x / n);
  }

  async groundedSearch(query: string) {
    const r = await this.ai.models.generateContent({
      model: config.GEMINI_CHAT_MODEL,
      contents: [{ role: 'user', parts: [{ text: `Şu konuda güncel ve doğrulanmış bilgiyi Türkçe, maddeler halinde özetle (tarihleri belirt): ${query}` }] }],
      config: { tools: [{ googleSearch: {} }], temperature: 0.2 },
    });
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
