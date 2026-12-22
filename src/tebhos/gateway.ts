import { EventEmitter } from 'node:events';
import WebSocket from 'ws';
import { config } from '../config.js';
import { child } from '../core/logger.js';
import { EVENT_MAP, FATAL_CLOSE_CODES, OP } from './protocol.js';
import type { GatewayEvents } from './types.js';

const log = child('gateway');

type Listener<K extends keyof GatewayEvents> = (d: GatewayEvents[K]) => void | Promise<void>;

/**
 * TEBHOS WebSocket Gateway istemcisi
 * - HELLO → IDENTIFY / RESUME
 * - Jitter'lı heartbeat + zombi bağlantı tespiti (ACK gelmezse yeniden bağlan)
 * - Üstel geri çekilmeli yeniden bağlanma, oturum devam ettirme (RESUME)
 * - Shard desteği (SHARD_ID / SHARD_COUNT)
 * - Olay işleyici hataları gateway'i asla düşürmez
 */
export class Gateway extends EventEmitter {
  private ws?: WebSocket;
  private seq: number | null = null;
  private sessionId: string | null = null;
  private resumeUrl: string | null = null;
  private hbTimer?: NodeJS.Timeout;
  private ackReceived = true;
  private backoff = 1000;
  private closedByUs = false;
  public latency = -1;
  private lastHb = 0;
  public userId = '';

  constructor(private url = config.TEBHOS_GATEWAY_URL) { super(); this.setMaxListeners(50); }

  override on<K extends keyof GatewayEvents>(ev: K, fn: Listener<K>): this {
    return super.on(ev, (d) => {
      Promise.resolve()
        .then(() => fn(d))
        .catch((e) => log.error({ err: e, ev }, 'olay işleyici hatası'));
    });
  }

  connect() {
    this.closedByUs = false;
    const target = this.sessionId && this.resumeUrl ? this.resumeUrl : this.url;
    log.info({ target, shard: config.SHARD_ID }, 'gateway bağlanıyor');
    const ws = new WebSocket(target, { handshakeTimeout: 15_000 });
    this.ws = ws;

    ws.on('message', (raw) => this.onPacket(raw.toString()));
    ws.on('close', (code, reason) => this.onClose(code, reason.toString()));
    ws.on('error', (e) => log.warn({ err: e.message }, 'ws hatası'));
  }

  private send(op: number, d: unknown) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ op, d }));
  }

  private onPacket(text: string) {
    let p: { op: number; d: any; s?: number; t?: string };
    try { p = JSON.parse(text); } catch { return; }
    if (typeof p.s === 'number') this.seq = p.s;

    switch (p.op) {
      case OP.HELLO:
        this.startHeartbeat(p.d.heartbeat_interval ?? 41_250);
        this.sessionId ? this.resume() : this.identify();
        break;
      case OP.HEARTBEAT:
        this.heartbeat();
        break;
      case OP.HEARTBEAT_ACK:
        this.ackReceived = true;
        this.latency = Date.now() - this.lastHb;
        break;
      case OP.RECONNECT:
        log.info('sunucu yeniden bağlanma istedi');
        this.ws?.close(4900, 'reconnect');
        break;
      case OP.INVALID_SESSION:
        log.warn({ resumable: p.d }, 'geçersiz oturum');
        if (!p.d) { this.sessionId = null; this.seq = null; }
        setTimeout(() => (this.sessionId ? this.resume() : this.identify()), 1000 + Math.random() * 4000);
        break;
      case OP.DISPATCH:
        this.dispatch(p.t!, p.d);
        break;
      case OP.VOICE_REJECT:
        log.warn({ d: p.d }, 'ses odasına giriş reddedildi');
        this.emit('voiceReject', { code: String(p.d?.code ?? 'UNKNOWN'), message: p.d?.message });
        break;
    }
  }

  private dispatch(t: string, d: any) {
    if (t === 'READY') {
      this.sessionId = d.session_id;
      this.resumeUrl = d.resume_gateway_url ?? null;
      this.userId = String(d.user?.id ?? '');
      this.backoff = 1000;
      const servers = (d.servers ?? d.guilds ?? []).map((g: any) => String(g.id));
      log.info({ user: d.user?.username, servers: servers.length }, '✅ READY');
      this.emit('ready', { userId: this.userId, sessionId: this.sessionId!, servers });
      return;
    }
    if (t === 'RESUMED') { log.info('oturum devam ettirildi'); this.backoff = 1000; return; }
    this.emit('raw', { t, d });
    const m = EVENT_MAP[t];
    if (!m) return;
    try {
      this.emit(m[0], m[1](d));
    } catch (e) {
      log.error({ err: e, t }, 'olay normalleştirme hatası');
    }
  }

  private identify() {
    this.send(OP.IDENTIFY, {
      token: config.TEBHOS_TOKEN,
      intents: config.TEBHOS_INTENTS,
      shard: [config.SHARD_ID, config.SHARD_COUNT],
      properties: { os: process.platform, browser: 'jarvis', device: 'jarvis' },
      presence: { status: 'online', activities: [{ name: 'Sistemler çevrimiçi, efendim', type: 3 }] },
    });
  }

  private resume() {
    this.send(OP.RESUME, { token: config.TEBHOS_TOKEN, session_id: this.sessionId, seq: this.seq });
  }

  private startHeartbeat(interval: number) {
    clearInterval(this.hbTimer);
    this.ackReceived = true;
    // ilk vuruş jitter'lı (sürü etkisini önler)
    setTimeout(() => this.heartbeat(), interval * Math.random());
    this.hbTimer = setInterval(() => {
      if (!this.ackReceived) {
        log.warn('heartbeat ACK gelmedi → zombi bağlantı, yeniden bağlanılıyor');
        this.ws?.terminate();
        return;
      }
      this.heartbeat();
    }, interval);
  }

  private heartbeat() {
    this.ackReceived = false;
    this.lastHb = Date.now();
    this.send(OP.HEARTBEAT, this.seq);
  }

  private onClose(code: number, reason: string) {
    clearInterval(this.hbTimer);
    if (this.closedByUs) return;
    if (FATAL_CLOSE_CODES.has(code)) {
      log.fatal({ code, reason }, 'kalıcı gateway hatası (token/intents?) — çıkılıyor');
      process.exit(1);
    }
    const wait = Math.min(this.backoff, 60_000) + Math.random() * 1000;
    log.warn({ code, reason, wait }, 'gateway kapandı, yeniden bağlanılacak');
    this.backoff *= 2;
    setTimeout(() => this.connect(), wait);
  }

  /** TEBHOS: op 4 ile ses odasına gir (channelId) ya da çık (null + connectionId). Cevap VOICE_SERVER_UPDATE olayıyla gelir. */
  updateVoiceState(serverId: string, channelId: string | null, connectionId?: string) {
    if (channelId) this.send(OP.VOICE_STATE, { guild_id: serverId, channel_id: channelId, self_mute: false, self_deaf: false, self_video: false, self_stream: false });
    else this.send(OP.VOICE_STATE, { guild_id: serverId, channel_id: null, connection_id: connectionId });
  }

  close() {
    this.closedByUs = true;
    clearInterval(this.hbTimer);
    this.ws?.close(1000, 'kapatılıyor');
  }
}
