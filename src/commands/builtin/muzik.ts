import { config } from '../../config.js';
import { voiceLocation, voiceManager } from '../../voice/control.js';
import type { CommandModule } from '../types.js';
import { UserError } from '../types.js';

function voiceReady() {
  if (!config.DEEPGRAM_API_KEY) throw new UserError('Sesli sohbet için yöneticinin Render\'a DEEPGRAM_API_KEY eklemesi gerekiyor.');
  if (config.TTS_PROVIDER === 'gemini' && !config.GEMINI_API_KEY) throw new UserError('Seslendirme için GEMINI_API_KEY gerekli.');
}

export const commands: CommandModule[] = [
  {
    meta: {
      name: 'katil', aliases: ['gel', 'join', 'sese-gel', 'katıl', 'sesegel'], category: 'muzik',
      description: 'Jarvis bulunduğunuz (ya da belirttiğiniz) sesli kanala girer ve sesli sohbet başlar — yalnızca yetkililer',
      keywords: ['sese gel', 'sesli kanala gel', 'sesli sohbete gel', 'konuşalım'],
      args: [{ name: 'kanal', type: 'channel', description: 'Ses kanalı (varsayılan: bulunduğunuz)' }],
      permissions: ['MODERATE_MEMBERS'], serverOnly: true, cooldownMs: 5000,
    },
    async run(ctx) {
      voiceReady();
      const ch = ctx.args.kanal ?? voiceLocation.get(`${ctx.serverId}:${ctx.author.id}`);
      if (!ch) throw new UserError('Önce bir sesli kanala girin ya da kanalı belirtin: `!jarvis katil #kanal`');
      await ctx.reply('🎙️ Sesli kanala bağlanıyorum…');
      try { await voiceManager.join(ctx.serverId!, ch, ctx.channelId); } catch (e) { throw new UserError((e as Error).message); }
      return ctx.reply(`✅ <#${ch}> kanalındayım. Sorunuzu sesli sorun; kalabalıksa cümleye **"${config.VOICE_WAKE_WORD}"** diye başlayın. Ben konuşurken araya girerseniz susarım.`);
    },
  },
  {
    meta: { name: 'ayril', aliases: ['leave', 'cik', 'sesten-cik', 'ayrıl', 'sestencik'], category: 'muzik', description: 'Sesli kanaldan ayrılır — yalnızca yetkililer',
      keywords: ['sesten çık', 'sesli kanaldan çık'], permissions: ['MODERATE_MEMBERS'], serverOnly: true },
    async run(ctx) {
      if (!voiceManager.status(ctx.serverId!)) throw new UserError('Şu an sesli kanalda değilim.');
      await voiceManager.leave(ctx.serverId!);
    },
  },
  {
    meta: { name: 'ses-durum', aliases: ['voicestatus'], category: 'muzik', description: 'Ses oturumu durumu', serverOnly: true },
    async run(ctx) { const ch = voiceManager.status(ctx.serverId!); return ctx.reply(ch ? `🟢 <#${ch}> kanalındayım.` : '⚪ Sesli kanalda değilim.'); },
  },
];
