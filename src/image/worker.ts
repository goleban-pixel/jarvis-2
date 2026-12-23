import { Worker } from 'bullmq';
import { config } from '../config.js';
import { q } from '../core/db.js';
import { child } from '../core/logger.js';
import { createRedis } from '../core/redis.js';
import { truncate } from '../core/util.js';
import { COLORS, embed } from '../tebhos/embed.js';
import { rest } from '../tebhos/rest.js';
import { editImage, generateWithFallback } from './providers.js';
import { IMAGE_QUEUE, type ImageJob } from './queue.js';

const log = child('image-worker');

export function startImageWorker() {
  const w = new Worker<ImageJob>(IMAGE_QUEUE, async (job) => {
    const j = job.data;
    const t = Date.now();
    await q(`UPDATE image_jobs SET status = 'running' WHERE id = $1`, [j.id]);
    if (j.statusMessageId) await rest.edit(j.channelId, j.statusMessageId, { embeds: [embed().desc(`🎨 Çiziyorum: *${truncate(j.prompt, 200)}*`).build()] }).catch(() => {});
    const img = j.kind === 'edit' && j.sourceUrl ? { ...(await editImage(j.sourceUrl, j.prompt)), provider: 'gemini-edit' } : await generateWithFallback(j.prompt, j.aspect);
    const ext = img.mime.includes('jpeg') ? 'jpg' : img.mime.includes('webp') ? 'webp' : 'png';
    await rest.upload(j.channelId, img.data, `jarvis-${j.id}.${ext}`, {
      content: `<@${j.userId}>`, replyTo: j.replyTo, allowedMentions: { users: [j.userId] },
      embeds: [embed().color(COLORS.jarvis).desc(`🖼️ ${truncate(j.prompt, 300)}`).footer(`${j.kind === 'edit' ? 'Düzenleme' : img.provider} · ${((Date.now() - t) / 1000).toFixed(1)} sn`).image(`attachment://jarvis-${j.id}.${ext}`).build()],
    });
    if (j.statusMessageId) await rest.deleteMessage(j.channelId, j.statusMessageId).catch(() => {});
    await q(`UPDATE image_jobs SET status = 'done', ms = $2 WHERE id = $1`, [j.id, Date.now() - t]);
  }, {
    connection: createRedis('image-w', true),
    concurrency: config.IMAGE_CONCURRENCY,
    limiter: { max: 30, duration: 60_000 }, // sağlayıcı kotasını aşmamak için küresel sınır
  });

  w.on('failed', async (job, err) => {
    if (!job) return;
    log.warn({ id: job.data.id, err: err.message, attempts: job.attemptsMade }, 'görsel işi başarısız');
    if (job.attemptsMade >= (job.opts.attempts ?? 1)) {
      await q(`UPDATE image_jobs SET status = 'failed', error = $2 WHERE id = $1`, [job.data.id, err.message.slice(0, 500)]).catch(() => {});
      await rest.send(job.data.channelId, { replyTo: job.data.replyTo, embeds: [embed().color(COLORS.danger).desc(`⚠️ Görseli oluşturamadım: ${truncate(err.message, 300)}`).build()] }).catch(() => {});
    }
  });
  log.info({ concurrency: config.IMAGE_CONCURRENCY, provider: config.IMAGE_PROVIDER }, '🎨 görsel işçisi hazır');
  return w;
}
