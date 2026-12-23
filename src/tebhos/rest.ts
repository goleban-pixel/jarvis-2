import { config } from '../config.js';
import { child } from '../core/logger.js';
import { sleep } from '../core/util.js';
import { neutralizeMentions } from '../core/sanitize.js';
import { REST_ROUTES as R, normChannel, normMember, normMessage, normUser, serializeComponents } from './protocol.js';
import type { Channel, Member, Message, MessagePayload, PermissionOverwrite, User } from './types.js';

const log = child('rest');

export class RestError extends Error {
  constructor(public status: number, public body: unknown, msg: string) { super(msg); }
}

/**
 * TEBHOS HTTP API istemcisi.
 * - Rota başına hız sınırı kovası (X-RateLimit-* başlıkları) + 429'da Retry-After ile yeniden deneme
 * - 5xx'te üstel geri çekilme
 */
export class TebhosRest {
  private buckets = new Map<string, { remaining: number; resetAt: number }>();
  private globalUntil = 0;

  constructor(private base = config.TEBHOS_API_URL, private token = config.TEBHOS_TOKEN) {}

  private bucketKey(method: string, path: string) {
    // id'leri sadeleştir ki aynı rota aynı kovaya düşsün (kanal id'si hariç — kanal başı sınır)
    return method + ' ' + path.replace(/\/(messages|members|roles|bans)\/[\w-]+/g, '/$1/:id');
  }

  async request<T = any>(method: string, path: string, body?: unknown, opts: { form?: FormData; reason?: string } = {}): Promise<T> {
    const key = this.bucketKey(method, path);
    for (let attempt = 0; attempt < 5; attempt++) {
      const now = Date.now();
      if (this.globalUntil > now) await sleep(this.globalUntil - now);
      const b = this.buckets.get(key);
      if (b && b.remaining <= 0 && b.resetAt > Date.now()) await sleep(b.resetAt - Date.now());

      const headers: Record<string, string> = {
        Authorization: `${config.TEBHOS_AUTH_SCHEME} ${this.token}`,
        'User-Agent': 'JarvisBot (tebhos, 1.0)',
      };
      if (opts.reason) headers['X-Audit-Log-Reason'] = encodeURIComponent(opts.reason);
      if (!opts.form && body !== undefined) headers['Content-Type'] = 'application/json';

      let res: Response;
      try {
        res = await fetch(this.base + path, {
          method,
          headers,
          body: opts.form ?? (body !== undefined ? JSON.stringify(body) : undefined),
          signal: AbortSignal.timeout(15_000),
        });
      } catch (e) {
        log.warn({ err: (e as Error).message, path, attempt }, 'ağ hatası, tekrar');
        await sleep(500 * 2 ** attempt);
        continue;
      }

      const rem = res.headers.get('x-ratelimit-remaining');
      const reset = res.headers.get('x-ratelimit-reset-after');
      if (rem !== null && reset !== null) {
        this.buckets.set(key, { remaining: Number(rem), resetAt: Date.now() + Number(reset) * 1000 });
      }

      if (res.status === 429) {
        const data: any = await res.json().catch(() => ({}));
        const retry = Number(res.headers.get('retry-after') ?? data.retry_after ?? 1) * 1000;
        if (data.global) this.globalUntil = Date.now() + retry;
        log.warn({ path, retry }, '429 hız sınırı');
        await sleep(retry);
        continue;
      }
      if (res.status >= 500) {
        await sleep(500 * 2 ** attempt);
        continue;
      }
      if (res.status === 204) return undefined as T;
      const text = await res.text();
      const json = text ? JSON.parse(text) : undefined;
      if (!res.ok) throw new RestError(res.status, json, `${method} ${path} → ${res.status}`);
      return json as T;
    }
    throw new RestError(0, null, `${method} ${path}: yeniden deneme sınırı aşıldı`);
  }

  // ---------- Mesajlar ----------
  private payload(p: MessagePayload | string) {
    const m = typeof p === 'string' ? { content: p } : p;
    // Bilerek izin verilmedikçe @everyone/@here hiçbir mesajda çalışmaz (platform allowed_mentions'ı yok saysa bile)
    const safe = (x?: string) => (x && !m.allowedMentions?.everyone ? neutralizeMentions(x) : x);
    const embeds = m.embeds?.map((e) => ({
      ...e, title: safe(e.title), description: safe(e.description),
      fields: e.fields?.map((f) => ({ ...f, name: safe(f.name)!, value: safe(f.value)! })),
      footer: e.footer ? { text: safe(e.footer.text)! } : undefined,
    }));
    return {
      content: safe(m.content),
      embeds,
      components: serializeComponents(m.components),
      message_reference: m.replyTo ? { message_id: m.replyTo } : undefined,
      allowed_mentions: m.allowedMentions
        ? { users: m.allowedMentions.users ?? [], roles: m.allowedMentions.roles ?? [], parse: m.allowedMentions.everyone ? ['everyone'] : [] }
        : { parse: [] }, // varsayılan: kimseyi etiketleme (güvenli)
    };
  }

  async send(channelId: string, p: MessagePayload | string): Promise<Message> {
    return normMessage(await this.request('POST', R.messages(channelId), this.payload(p)));
  }
  async edit(channelId: string, messageId: string, p: MessagePayload | string) {
    return this.request('PATCH', R.message(channelId, messageId), this.payload(p));
  }
  async deleteMessage(channelId: string, messageId: string, reason?: string) {
    return this.request('DELETE', R.message(channelId, messageId), undefined, { reason });
  }
  async bulkDelete(channelId: string, ids: string[]) {
    if (ids.length === 1) return this.deleteMessage(channelId, ids[0]);
    return this.request('POST', R.bulkDelete(channelId), { messages: ids });
  }
  async fetchMessages(channelId: string, limit = 50): Promise<Message[]> {
    const arr = await this.request<any[]>('GET', `${R.messages(channelId)}?limit=${limit}`);
    return arr.map(normMessage);
  }
  async upload(channelId: string, file: Buffer, filename: string, p: MessagePayload | string = {}) {
    const form = new FormData();
    form.append('payload_json', JSON.stringify(this.payload(p)));
    form.append('files[0]', new Blob([new Uint8Array(file)]), filename);
    return this.request('POST', R.messages(channelId), undefined, { form });
  }
  async dm(userId: string, p: MessagePayload | string) {
    const ch = await this.request<any>('POST', R.dm(), { recipient_id: userId });
    return this.send(String(ch.id), p);
  }
  async replyInteraction(id: string, token: string, p: MessagePayload | string, ephemeral = false) {
    return this.request('POST', R.interactionReply(id, token), {
      type: 4,
      data: { ...this.payload(p), flags: ephemeral ? 64 : 0 },
    });
  }
  async ackInteraction(id: string, token: string) {
    return this.request('POST', R.interactionReply(id, token), { type: 6 });
  }

  // ---------- Üyeler / moderasyon ----------
  async getUser(id: string): Promise<User> { return normUser(await this.request('GET', R.user(id))); }
  async getMember(s: string, u: string): Promise<Member> { return normMember(await this.request('GET', R.member(s, u)), s); }
  async timeout(s: string, u: string, ms: number, reason?: string) {
    const until = ms > 0 ? new Date(Date.now() + ms).toISOString() : null;
    return this.request('PATCH', R.member(s, u), { communication_disabled_until: until }, { reason });
  }
  async kick(s: string, u: string, reason?: string) { return this.request('DELETE', R.member(s, u), undefined, { reason }); }
  async ban(s: string, u: string, reason?: string, deleteSeconds = 0) {
    return this.request('PUT', R.ban(s, u), { delete_message_seconds: deleteSeconds }, { reason });
  }
  async unban(s: string, u: string, reason?: string) { return this.request('DELETE', R.ban(s, u), undefined, { reason }); }
  async addRole(s: string, u: string, r: string, reason?: string) { return this.request('PUT', R.memberRole(s, u, r), undefined, { reason }); }
  async removeRole(s: string, u: string, r: string, reason?: string) { return this.request('DELETE', R.memberRole(s, u, r), undefined, { reason }); }

  // ---------- Kanallar / izinler ----------
  async channels(serverId: string): Promise<Channel[]> {
    return (await this.request<any[]>('GET', R.serverChannels(serverId))).map(normChannel);
  }
  async getChannel(id: string): Promise<Channel> { return normChannel(await this.request('GET', R.channel(id))); }
  async setOverwrite(channelId: string, o: PermissionOverwrite, reason?: string) {
    if (o.allow === '0' && o.deny === '0') return this.deleteOverwrite(channelId, o.id);
    return this.request('PUT', R.channelPerm(channelId, o.id), {
      type: o.type === 'member' ? 1 : 0, allow: o.allow, deny: o.deny,
    }, { reason });
  }
  async createChannel(serverId: string, body: { name: string; type?: number; topic?: string; permission_overwrites?: { id: string; type: number; allow?: string; deny?: string }[] }) {
    return normChannel(await this.request('POST', R.serverChannels(serverId), { type: 0, ...body }));
  }
  async me(): Promise<User> { return normUser(await this.request('GET', R.me())); }
  async roles(serverId: string): Promise<{ id: string; name: string; permissions: string; position?: number }[]> {
    return this.request('GET', R.roles(serverId));
  }
  async guild(serverId: string): Promise<{ id: string; name: string; owner_id?: string }> {
    return this.request('GET', R.server(serverId));
  }
  async deleteOverwrite(channelId: string, targetId: string) {
    return this.request('DELETE', R.channelPerm(channelId, targetId));
  }
  async setSlowmode(channelId: string, seconds: number) {
    return this.request('PATCH', R.channel(channelId), { rate_limit_per_user: seconds });
  }

}

export const rest = new TebhosRest();
