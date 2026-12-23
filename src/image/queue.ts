/**
 * GÖRSEL KUYRUĞU (BullMQ + Redis)
 * Gateway süreci sadece iş ekler; ağır üretim image-worker süreçlerinde yapılır (yatay ölçeklenir).
 * Kullanıcı başı saatlik sınır (sliding window) + kuyruk düzeyinde global hız sınırı.
 */
import { Queue } from 'bullmq';
import { config } from '../config.js';
import { q } from '../core/db.js';
import { createRedis, K, redis } from '../core/redis.js';
import { allow } from '../core/slidingWindow.js';
import { isOwner } from '../core/permissions.js';
import { uid } from '../core/util.js';

export interface ImageJob {
  id: string; kind: 'generate' | 'edit'; prompt: string; sourceUrl?: string;
  userId: string; serverId?: string; channelId: string; replyTo?: string; statusMessageId?: string;
  aspect?: '1:1' | '16:9' | '9:16' | '4:3' | '3:4';
}

export const IMAGE_QUEUE = 'jarvis-image';
let queue: Queue<ImageJob> | null = null;
export const imageQueue = () => (queue ??= new Queue<ImageJob>(IMAGE_QUEUE, {
  connection: createRedis('image-q', true),
  defaultJobOptions: { attempts: 2, backoff: { type: 'exponential', delay: 3000 }, removeOnComplete: 500, removeOnFail: 1000 },
}));

export async function enqueueImage(j: Omit<ImageJob, 'id'>): Promise<{ ok: true; id: string; position: number } | { ok: false; reason: string }> {
  if (!isOwner(j.userId)) {
    // önce günlük (ortak ücretsiz kotayı herkes paylaşsın), sonra saatlik sınır
    if (!(await allow(redis, K.rate('imgday', j.userId), config.IMAGE_USER_LIMIT_PER_DAY, 864e5))) {
      return { ok: false, reason: `Bugünkü çizim hakkınızı (${config.IMAGE_USER_LIMIT_PER_DAY}) kullandınız; yarın tekrar deneyebilirsiniz. Böylece herkese sıra geliyor.` };
    }
    if (!(await allow(redis, K.rate('img', j.userId), config.IMAGE_USER_LIMIT_PER_HOUR, 36e5))) {
      return { ok: false, reason: `Saatlik çizim hakkınız (${config.IMAGE_USER_LIMIT_PER_HOUR}) doldu; biraz sonra tekrar deneyin.` };
    }
  }
  const id = uid();
  await q(`INSERT INTO image_jobs (id, server_id, channel_id, user_id, kind, prompt, provider) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [id, j.serverId ?? null, j.channelId, j.userId, j.kind, j.prompt, j.kind === 'edit' ? 'gemini-edit' : config.IMAGE_PROVIDER]);
  const qq = imageQueue();
  await qq.add(j.kind, { ...j, id }, { jobId: id });
  const position = await qq.getWaitingCount();
  return { ok: true, id, position };
}
