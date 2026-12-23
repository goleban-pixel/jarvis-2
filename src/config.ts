import 'dotenv/config';
import { z } from 'zod';

const list = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  LOG_LEVEL: z.string().default('info'),
  /** all = tek süreçte her şey (Render/küçük kurulum). Ölçeklendirmede ayrı süreçler. */
  ROLE: z.enum(['all', 'gateway', 'image-worker', 'voice-worker']).default('all'),
  PORT: z.coerce.number().default(3000),

  // --- TEBHOS ---
  TEBHOS_TOKEN: z.string().min(1, 'TEBHOS_TOKEN gerekli'),
  TEBHOS_API_URL: z.string().url().default('https://api.tebhos.com/v1'),
  TEBHOS_GATEWAY_URL: z.string().default('wss://gateway.tebhos.com/?v=1&encoding=json'),
  TEBHOS_INTENTS: z.coerce.number().default(0),
  TEBHOS_AUTH_SCHEME: z.string().default('Bot'), // "Authorization: Bot <token>"
  SHARD_ID: z.coerce.number().default(0),
  SHARD_COUNT: z.coerce.number().default(1),

  BOT_NAME: z.string().default('Jarvis'),
  BOT_PREFIXES: z.string().default('!jarvis,!j').transform(list),
  OWNER_IDS: z.string().default('').transform(list),
  DEFAULT_HITAP: z.string().default('Efendim'),

  // --- Veri ---
  DATABASE_URL: z.string().min(1, 'DATABASE_URL gerekli'),
  DATABASE_POOL_MAX: z.coerce.number().default(10),
  REDIS_URL: z.string().default('redis://localhost:6379'),

  // --- Yapay zeka (Gemini varsayılan) ---
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_CHAT_MODEL: z.string().default('gemini-3.8-flash'),
  GEMINI_FAST_MODEL: z.string().default('gemini-3.5-flash-lite'),
  GEMINI_EMBED_MODEL: z.string().default('gemini-embedding-001'),
  GEMINI_IMAGE_EDIT_MODEL: z.string().default('gemini-3.1-flash-image'),
  EMBED_DIM: z.coerce.number().default(768),
  AGENT_MAX_STEPS: z.coerce.number().default(3),
  /** düşünme seviyesi; hız için 'minimal' (desteklemeyen model olursa otomatik kapanır) */
  /** Gemini 3 'düşünme' seviyesi: minimal | low | medium | high — düşük = çok daha hızlı cevap */
  AI_THINKING: z.string().default('minimal'),
  AI_TIMEOUT_MS: z.coerce.number().default(15_000),

  // --- Görsel ---
  IMAGE_PROVIDER: z.enum(['imagen', 'flux', 'cloudflare']).default('imagen'),
  // Cloudflare Workers AI (günlük ücretsiz kota, kart gerekmez)
  CF_ACCOUNT_ID: z.string().optional(),
  CF_API_TOKEN: z.string().optional(),
  CF_IMAGE_MODEL: z.string().default('@cf/black-forest-labs/flux-1-schnell'),
  IMAGEN_MODEL: z.string().default('gemini-3.1-flash-image'),
  FAL_KEY: z.string().optional(),
  FLUX_MODEL: z.string().default('fal-ai/flux/schnell'),
  IMAGE_CONCURRENCY: z.coerce.number().default(3),
  IMAGE_USER_LIMIT_PER_HOUR: z.coerce.number().default(4),
  IMAGE_USER_LIMIT_PER_DAY: z.coerce.number().default(8),

  // --- Ses ---
  DEEPGRAM_API_KEY: z.string().optional(),
  STT_LANGUAGE: z.string().default('tr'),
  TTS_PROVIDER: z.enum(['gemini', 'cartesia', 'elevenlabs']).default('gemini'),
  GEMINI_TTS_MODEL: z.string().default('gemini-3.8-flash-lite-tts'),
  GEMINI_TTS_VOICE: z.string().default('Charon'),
  CARTESIA_API_KEY: z.string().optional(),
  CARTESIA_VOICE_ID: z.string().optional(),
  CARTESIA_MODEL: z.string().default('sonic-2'),
  ELEVENLABS_API_KEY: z.string().optional(),
  ELEVENLABS_VOICE_ID: z.string().optional(),
  ELEVENLABS_MODEL: z.string().default('eleven_flash_v2_5'),
  VOICE_WAKE_WORD: z.string().default('jarvis'),

  // --- Güvenlik ---
  PHISHING_FEEDS: z
    .string()
    .default(
      'https://raw.githubusercontent.com/mitchellkrogza/Phishing.Database/master/phishing-domains-ACTIVE.txt',
    )
    .transform(list),
  BLACKLIST_SYNC_MINUTES: z.coerce.number().default(360),

  // --- Haber ---
  NEWS_EXTRA_FEEDS: z.string().default('').transform(list),
  NEWS_CACHE_SECONDS: z.coerce.number().default(600),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('❌ Ortam değişkenleri hatalı:\n', parsed.error.flatten().fieldErrors);
  process.exit(1);
}
export const config = parsed.data;
export type Config = typeof config;
