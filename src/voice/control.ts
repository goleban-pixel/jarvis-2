/**
 * SES YÖNETİCİSİ — TEBHOS'un gerçek yöntemi (Multiverse Jukebox botunda doğrulandı):
 *  1) Gateway op 4 { guild_id, channel_id } → TEBHOS VOICE_SERVER_UPDATE ile { endpoint, token, connection_id, e2ee_key } döner
 *  2) Bu bilgilerle LiveKit odasına bağlanılır (gerekirse uçtan uca şifreleme anahtarıyla)
 *  3) Çıkış: op 4 { guild_id, channel_id: null, connection_id }
 *  op 12 = giriş reddi (oda dolu, P2P açık vb.)
 * Ses, gateway ile aynı süreçte çalışır (ROLE=all veya gateway).
 */
import { child } from '../core/logger.js';
import type { Gateway } from '../tebhos/gateway.js';
import { rest } from '../tebhos/rest.js';
import { VoiceSession } from './session.js';

const log = child('voice-ctl');
const JOIN_TIMEOUT = 12_000;
const EMPTY_LEAVE_MS = 60_000;

/** Kullanıcının bulunduğu ses kanalı — `${server}:${user}` → kanal */
export const voiceLocation = new Map<string, string>();

type Grant = { serverId: string; channelId: string; connectionId: string; endpoint: string; token: string; e2eeKey?: string };

class VoiceManager {
  private gw?: Gateway;
  private sessions = new Map<string, VoiceSession>();
  private pending = new Map<string, { channelId: string; ok: (g: Grant) => void; fail: (e: Error) => void }>();
  private emptyTimers = new Map<string, NodeJS.Timeout>();

  attach(gw: Gateway) {
    this.gw = gw;
    gw.on('voiceServerUpdate', (g) => {
      const p = this.pending.get(g.serverId);
      if (p && p.channelId === g.channelId) { this.pending.delete(g.serverId); p.ok(g); return; }
      const s = this.sessions.get(g.serverId);
      if (s && s.connectionId === g.connectionId) {
        // bot başka odaya taşındı / ses bölgesi değişti → yeniden bağlan
        s.stop().catch(() => {});
        this.sessions.delete(g.serverId);
        this.open(g, s.textChannelId).catch((e) => log.error({ err: e.message }, 'ses taşıma hatası'));
      } else if (!s) {
        this.gw?.updateVoiceState(g.serverId, null, g.connectionId); // geç gelen izin → bırak
      }
    });
    gw.on('voiceReject', (r) => {
      const first = this.pending.entries().next();
      if (first.done) return;
      const [id, p] = first.value;
      this.pending.delete(id);
      p.fail(new Error(r.code === 'VOICE_CHANNEL_FULL' ? 'Ses odası dolu.' : 'Bu ses odası botları kabul etmiyor (P2P açık olabilir). Başka bir oda deneyin.'));
    });
    gw.on('voiceStateUpdate', (v) => {
      const k = `${v.serverId}:${v.userId}`;
      if (v.channelId) voiceLocation.set(k, v.channelId); else voiceLocation.delete(k);
      const s = this.sessions.get(v.serverId);
      if (!s) return;
      if (v.userId === gw.userId && v.connectionId === s.connectionId && !v.channelId) { // biri botu odadan attı
        this.closeLocal(v.serverId);
        return;
      }
      this.checkEmpty(v.serverId);
    });
    gw.on('raw', ({ t, d }) => {
      if (t !== 'GUILD_CREATE' && t !== 'GUILD_SYNC') return;
      const g = d as any;
      for (const vs of g?.voice_states ?? []) if (vs.channel_id) voiceLocation.set(`${g.id ?? g.guild_id}:${vs.user_id}`, String(vs.channel_id));
    });
  }

  private checkEmpty(serverId: string) {
    const s = this.sessions.get(serverId);
    if (!s) return;
    const someone = [...voiceLocation.entries()].some(([k, ch]) => k.startsWith(serverId + ':') && ch === s.channelId && !k.endsWith(':' + this.gw?.userId));
    clearTimeout(this.emptyTimers.get(serverId));
    if (!someone) this.emptyTimers.set(serverId, setTimeout(() => this.leave(serverId).catch(() => {}), EMPTY_LEAVE_MS));
  }

  status(serverId: string) { return this.sessions.get(serverId)?.channelId ?? null; }

  async join(serverId: string, channelId: string, textChannelId?: string) {
    if (!this.gw) throw new Error('Ses sistemi hazır değil.');
    const cur = this.sessions.get(serverId);
    if (cur?.channelId === channelId) return;
    if (cur) await this.leave(serverId);
    const grant = await new Promise<Grant>((ok, fail) => {
      const t = setTimeout(() => { this.pending.delete(serverId); fail(new Error('Ses odasına giremedim. Botun rolünde **Bağlan** ve **Konuş** izinleri açık mı?')); }, JOIN_TIMEOUT);
      this.pending.set(serverId, { channelId, ok: (g) => { clearTimeout(t); ok(g); }, fail: (e) => { clearTimeout(t); fail(e); } });
      this.gw!.updateVoiceState(serverId, channelId);
    });
    await this.open(grant, textChannelId);
  }

  private async open(g: Grant, textChannelId?: string) {
    const s = new VoiceSession(g.serverId, g.channelId, g, textChannelId);
    this.sessions.set(g.serverId, s);
    try {
      await s.start();
      this.checkEmpty(g.serverId);
    } catch (e) {
      log.error({ err: (e as Error).message }, 'LiveKit bağlantı hatası');
      this.gw?.updateVoiceState(g.serverId, null, g.connectionId);
      this.sessions.delete(g.serverId);
      throw new Error('Ses odasına bağlanırken sorun çıktı, tekrar deneyin.');
    }
  }

  private closeLocal(serverId: string) {
    const s = this.sessions.get(serverId);
    clearTimeout(this.emptyTimers.get(serverId));
    this.sessions.delete(serverId);
    s?.stop().catch(() => {});
    return s;
  }

  async leave(serverId: string) {
    const s = this.closeLocal(serverId);
    if (s) {
      this.gw?.updateVoiceState(serverId, null, s.connectionId);
      if (s.textChannelId) await rest.send(s.textChannelId, '👋 Sesli kanaldan ayrıldım.').catch(() => {});
    }
  }

  async shutdown() { for (const id of [...this.sessions.keys()]) await this.leave(id); }
}

export const voiceManager = new VoiceManager();
