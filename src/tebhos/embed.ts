import type { ActionRow, Button, Embed } from './types.js';

export const COLORS = {
  jarvis: 0x00b4ff, // arc-reactor mavisi
  success: 0x2ecc71,
  warn: 0xf1c40f,
  danger: 0xe74c3c,
  info: 0x3498db,
  muted: 0x95a5a6,
  purple: 0x9b59b6,
  orange: 0xe67e22,
} as const;

export class EmbedBuilder {
  private e: Embed = {};
  title(t: string) { this.e.title = t.slice(0, 256); return this; }
  desc(d: string) { this.e.description = d.slice(0, 4000); return this; }
  color(c: number) { this.e.color = c; return this; }
  field(name: string, value: string, inline = false) {
    (this.e.fields ??= []).push({ name: name.slice(0, 256), value: (value || '—').slice(0, 1024), inline });
    return this;
  }
  footer(text: string) { this.e.footer = { text }; return this; }
  thumb(url: string) { this.e.thumbnail = { url }; return this; }
  image(url: string) { this.e.image = { url }; return this; }
  author(name: string, icon?: string) { this.e.author = { name, icon_url: icon }; return this; }
  now() { this.e.timestamp = new Date().toISOString(); return this; }
  build(): Embed { return this.e; }
}

export const embed = () => new EmbedBuilder().color(COLORS.jarvis);

export const btn = (id: string, label: string, style: Button['style'] = 'secondary', emoji?: string): Button =>
  ({ type: 'button', id, label, style, emoji });

export const rows = (buttons: Button[], perRow = 5): ActionRow[] => {
  const out: ActionRow[] = [];
  for (let i = 0; i < buttons.length && out.length < 5; i += perRow) out.push(buttons.slice(i, i + perRow));
  return out;
};
