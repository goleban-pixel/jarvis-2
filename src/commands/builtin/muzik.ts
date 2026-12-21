import { config } from '../../config.js';
import { requestJoin, requestLeave, voiceLocation, voiceStatus } from '../../voice/control.js';
import type { CommandModule } from '../types.js';
import { UserError } from '../types.js';

export const commands: CommandModule[] = [
  {
    meta: { name: 'katil', aliases: ['gel', 'join', 'sese-gel', 'katıl'], category: 'muzik', description: 'Jarvis bulunduğunuz sesli kanala katılır ve sesli sohbet başlar',
      keywords: ['sese gel', 'sesli kanala gel', 'konuşalım'], args: [{ name: 'kanal', type: 'channel', description: 'Ses kanalı (varsayılan: bulunduğunuz)' }], serverOnly: true, cooldownMs: 5000 },
    async run(ctx) {
      if (!config.DEEPGRAM_API_KEY || !(config.CARTESIA_API_KEY || config.ELEVENLABS_API_KEY)) throw new UserError('Ses modülü için DEEPGRAM_API_KEY ve bir TTS anahtarı (CARTESIA/ELEVENLABS) gerekli.');
      const ch = ctx.args.kanal ?? voiceLocation.get(`${ctx.serverId}:${ctx.author.id}`);
      if (!ch) throw new UserError('Önce bir sesli kanala girin ya da kanalı belirtin.');
      await requestJoin(ctx.serverId!, ch, ctx.author.id);
      return ctx.reply(`🎙️ <#${ch}> kanalına geliyorum. Kalabalıkta "${config.VOICE_WAKE_WORD}" diye seslenin.`);
    },
  },
  {
    meta: { name: 'ayril', aliases: ['leave', 'cik', 'sesten-cik', 'ayrıl'], category: 'muzik', description: 'Sesli kanaldan ayrılır', serverOnly: true },
    async run(ctx) { await requestLeave(ctx.serverId!); return ctx.reply('👋 Sesli kanaldan ayrılıyorum.'); },
  },
  {
    meta: { name: 'ses-durum', aliases: ['voicestatus'], category: 'muzik', description: 'Ses oturumu durumu', serverOnly: true },
    async run(ctx) { const s = await voiceStatus(ctx.serverId!); return ctx.reply(s ? `🟢 Aktif: <#${s.split(':').pop()}> (işçi ${s.split(':')[0]})` : '⚪ Sesli kanalda değilim.'); },
  },
];
