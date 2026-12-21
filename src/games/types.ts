import type { ActionRow, Embed } from '../tebhos/types.js';

/** Katalogdaki bir oyun = motor + parametre. 1000+ oyun, ~13 motorun parametre kombinasyonlarıdır. */
export interface GameDef {
  id: string; // ör. "trivia-marvel-zor-10"
  engine: string;
  name: string;
  category: 'bilgi' | 'kelime' | 'rpg' | 'masa' | 'kart' | 'strateji' | 'sosyal' | 'refleks';
  description: string;
  minPlayers: number;
  maxPlayers: number;
  params: Record<string, any>;
  tags: string[];
}

export interface GameCtx {
  def: GameDef;
  players: string[];
  seed: number;
  params: Record<string, any>;
  serverId?: string;
  channelId: string;
}

export interface Render { content?: string; embeds?: Embed[]; components?: ActionRow[] }

export interface Action { userId: string; kind: 'button' | 'text'; value: string }

export interface Finish { winners: string[]; losers?: string[]; points?: Record<string, number>; summary?: string }

export interface StepResult<S> {
  state: S;
  /** true: mesajı yeniden çiz (varsayılan true) */
  rerender?: boolean;
  /** kanala ek, kısa bir bildirim */
  notice?: string;
  /** özel mesajlar (ör. Vampir-Köylü rolleri) */
  dms?: { userId: string; content: string }[];
  finished?: Finish;
  /** bu eylem oyunla ilgisizdi (sohbet mesajı vb.) → sessizce yok say */
  ignore?: boolean;
  /** zamanlayıcı: X ms sonra "__tick" eylemi gönder (faz geçişleri) */
  tickInMs?: number;
}

export interface GameEngine<S = any> {
  type: string;
  /** Kanal mesajlarını (metin cevap) dinlesin mi? */
  acceptsText?: boolean;
  /** Oturum hareketsizlik süresi */
  idleMs?: number;
  init(ctx: GameCtx): S | Promise<S>;
  render(state: S, ctx: GameCtx): Render;
  onAction(state: S, a: Action, ctx: GameCtx): StepResult<S> | Promise<StepResult<S>>;
}

export interface Session {
  id: string;
  defId: string;
  serverId?: string;
  channelId: string;
  hostId: string;
  players: string[];
  phase: 'lobby' | 'play' | 'done';
  seed: number;
  state: any;
  messageId?: string;
  createdAt: number;
  updatedAt: number;
}
