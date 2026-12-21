/**
 * CANLI HABER MOTORU
 *  - Kategori beslemeleri: Google News RSS (TR) + .env'den ek RSS kaynakları
 *  - Serbest konu: Google News arama RSS
 *  - Redis önbelleği (varsayılan 10 dk) → aynı soruyu 100 kişi sorsa da 1 istek
 *  - Yinelenen başlıklar elenir, en yeni önce
 */
import Parser from 'rss-parser';
import { config } from '../config.js';
import { K, redis } from '../core/redis.js';
import { sha1 } from '../core/util.js';

const parser = new Parser({ timeout: 8000, headers: { 'User-Agent': 'JarvisBot/1.0 (+tebhos)' } });
const GN = 'https://news.google.com/rss';
const LOC = 'hl=tr&gl=TR&ceid=TR:tr';

export const NEWS_CATEGORIES: Record<string, string> = {
  gundem: `${GN}?${LOC}`,
  turkiye: `${GN}/headlines/section/topic/NATION?${LOC}`,
  dunya: `${GN}/headlines/section/topic/WORLD?${LOC}`,
  teknoloji: `${GN}/headlines/section/topic/TECHNOLOGY?${LOC}`,
  finans: `${GN}/headlines/section/topic/BUSINESS?${LOC}`,
  spor: `${GN}/headlines/section/topic/SPORTS?${LOC}`,
  bilim: `${GN}/headlines/section/topic/SCIENCE?${LOC}`,
  saglik: `${GN}/headlines/section/topic/HEALTH?${LOC}`,
  eglence: `${GN}/headlines/section/topic/ENTERTAINMENT?${LOC}`,
};

export interface NewsItem { title: string; link: string; source?: string; date?: string }

async function fetchFeed(url: string): Promise<NewsItem[]> {
  const f = await parser.parseURL(url);
  return (f.items ?? []).map((i) => ({
    title: (i.title ?? '').replace(/\s+-\s+[^-]+$/, ''),
    link: i.link ?? '',
    source: (i as any).source?.title ?? (i.title?.match(/-\s+([^-]+)$/)?.[1]) ?? f.title,
    date: i.isoDate ?? i.pubDate,
  }));
}

export async function getNews(opts: { category?: string; query?: string; limit?: number }): Promise<NewsItem[]> {
  const limit = Math.min(opts.limit ?? 6, 15);
  const urls = opts.query
    ? [`${GN}/search?q=${encodeURIComponent(opts.query + ' when:2d')}&${LOC}`]
    : [NEWS_CATEGORIES[opts.category ?? 'gundem'] ?? NEWS_CATEGORIES.gundem, ...(opts.category === 'gundem' ? config.NEWS_EXTRA_FEEDS : [])];
  const key = K.newsCache(sha1(urls.join('|')));
  const cached = await redis.get(key);
  let items: NewsItem[];
  if (cached) items = JSON.parse(cached);
  else {
    const results = await Promise.allSettled(urls.map(fetchFeed));
    items = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
    const seen = new Set<string>();
    items = items.filter((i) => { const k = i.title.toLowerCase().slice(0, 60); if (seen.has(k)) return false; seen.add(k); return true; })
      .sort((a, b) => new Date(b.date ?? 0).getTime() - new Date(a.date ?? 0).getTime());
    await redis.set(key, JSON.stringify(items.slice(0, 30)), 'EX', config.NEWS_CACHE_SECONDS);
  }
  return items.slice(0, limit);
}
