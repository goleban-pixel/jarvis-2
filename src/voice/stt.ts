/**
 * Deepgram gerçek zamanlı STT (WebSocket, SDK bağımlılığı yok)
 * Olaylar: speechStart (VAD) · partial (ara sonuç) · utterance (konuşma bitti, tam cümle)
 */
import { EventEmitter } from 'node:events';
import WebSocket from 'ws';
import { config } from '../config.js';
import { child } from '../core/logger.js';

const log = child('stt');

export class DeepgramStream extends EventEmitter {
  private ws: WebSocket;
  private buf: string[] = [];
  private keepAlive: NodeJS.Timeout;
  private closed = false;

  constructor(public readonly speaker: string, sampleRate = 16000) {
    super();
    const params = new URLSearchParams({
      model: process.env.DEEPGRAM_MODEL ?? 'nova-2', language: config.STT_LANGUAGE, encoding: 'linear16',
      sample_rate: String(sampleRate), channels: '1', interim_results: 'true', vad_events: 'true',
      endpointing: '300', utterance_end_ms: '1000', smart_format: 'true', punctuate: 'true',
    });
    this.ws = new WebSocket(`wss://api.deepgram.com/v1/listen?${params}`, { headers: { Authorization: `Token ${config.DEEPGRAM_API_KEY}` } });
    this.ws.on('message', (raw) => this.onMsg(raw.toString()));
    this.ws.on('error', (e) => log.warn({ err: e.message, speaker }, 'deepgram hatası'));
    this.ws.on('close', () => { clearInterval(this.keepAlive); if (!this.closed) this.emit('closed'); });
    this.keepAlive = setInterval(() => this.ws.readyState === WebSocket.OPEN && this.ws.send(JSON.stringify({ type: 'KeepAlive' })), 8000);
  }

  private onMsg(text: string) {
    let m: any;
    try { m = JSON.parse(text); } catch { return; }
    if (m.type === 'SpeechStarted') { this.emit('speechStart'); return; }
    if (m.type === 'UtteranceEnd') { this.flush(); return; }
    if (m.type !== 'Results') return;
    const t: string = m.channel?.alternatives?.[0]?.transcript ?? '';
    if (!t) return;
    if (!m.is_final) { this.emit('partial', t); return; }
    this.buf.push(t);
    if (m.speech_final) this.flush();
  }

  private flush() {
    const s = this.buf.join(' ').trim();
    this.buf = [];
    if (s) this.emit('utterance', s);
  }

  write(pcm: Int16Array) {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength));
  }

  close() {
    this.closed = true;
    clearInterval(this.keepAlive);
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ type: 'CloseStream' }));
    setTimeout(() => this.ws.terminate(), 500);
  }
}
