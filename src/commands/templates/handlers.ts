import { createHash } from 'node:crypto';
import { pick, shuffle } from '../../core/util.js';
import { embed } from '../../tebhos/embed.js';
import type { CommandContext } from '../types.js';
import { UserError } from '../types.js';
import { TEMPS, UNITS } from './generators.js';

type Handler = (p: any, ctx: CommandContext) => Promise<unknown>;

const num = (s: unknown) => {
  const n = Number(String(s ?? '').replace(',', '.'));
  if (!Number.isFinite(n)) throw new UserError('Geçerli bir sayı girin, efendim.');
  return n;
};
const nums = (s: string) => s.split(/[\s,;]+/).filter(Boolean).map(num);
const fmt = (n: number) => (Math.abs(n) >= 1e15 || (Math.abs(n) < 1e-6 && n !== 0) ? n.toExponential(6) : Number(n.toPrecision(12)).toLocaleString('tr-TR', { maximumFractionDigits: 10 }));

const MORSE: Record<string, string> = { a: '.-', b: '-...', c: '-.-.', d: '-..', e: '.', f: '..-.', g: '--.', h: '....', i: '..', j: '.---', k: '-.-', l: '.-..', m: '--', n: '-.', o: '---', p: '.--.', q: '--.-', r: '.-.', s: '...', t: '-', u: '..-', v: '...-', w: '.--', x: '-..-', y: '-.--', z: '--..', '0': '-----', '1': '.----', '2': '..---', '3': '...--', '4': '....-', '5': '.....', '6': '-....', '7': '--...', '8': '---..', '9': '----.', ' ': '/' };
const MORSE_REV = Object.fromEntries(Object.entries(MORSE).map(([k, v]) => [v, k]));
const LEET: Record<string, string> = { a: '4', e: '3', i: '1', o: '0', s: '5', t: '7', g: '9', b: '8' };

function textFn(fn: string, t: string): string {
  switch (fn) {
    case 'buyuk': return t.toLocaleUpperCase('tr-TR');
    case 'kucuk': return t.toLocaleLowerCase('tr-TR');
    case 'ters': return [...t].reverse().join('');
    case 'baslik': return t.toLocaleLowerCase('tr-TR').replace(/(^|\s)(\S)/g, (_, a, b) => a + b.toLocaleUpperCase('tr-TR'));
    case 'alay': return [...t].map((c, i) => (i % 2 ? c.toLocaleUpperCase('tr-TR') : c.toLocaleLowerCase('tr-TR'))).join('');
    case 'bosluksuz': return t.replace(/\s+/g, '');
    case 'base64': return Buffer.from(t, 'utf8').toString('base64');
    case 'base64coz': return Buffer.from(t, 'base64').toString('utf8');
    case 'url': return encodeURIComponent(t);
    case 'urlcoz': return decodeURIComponent(t);
    case 'ikili': return [...Buffer.from(t, 'utf8')].map((b) => b.toString(2).padStart(8, '0')).join(' ');
    case 'ikilicoz': return Buffer.from(t.split(/\s+/).map((b) => parseInt(b, 2))).toString('utf8');
    case 'hexmetin': return Buffer.from(t, 'utf8').toString('hex');
    case 'morse': return [...t.toLowerCase()].map((c) => MORSE[c] ?? '').join(' ');
    case 'morsecoz': return t.split(' ').map((c) => (c === '/' ? ' ' : MORSE_REV[c] ?? '?')).join('');
    case 'rot13': return t.replace(/[a-z]/gi, (c) => String.fromCharCode(((c.charCodeAt(0) - (c <= 'Z' ? 65 : 97) + 13) % 26) + (c <= 'Z' ? 65 : 97)));
    case 'leet': return [...t.toLowerCase()].map((c) => LEET[c] ?? c).join('');
    case 'say': return `${[...t].length} karakter, ${t.split(/\s+/).filter(Boolean).length} kelime, ${t.split('\n').length} satır`;
    case 'kelimeters': return t.split(/\s+/).reverse().join(' ');
    case 'sirala': return t.split('\n').sort((a, b) => a.localeCompare(b, 'tr')).join('\n');
    case 'tekil': return [...new Set(t.split('\n'))].join('\n');
    case 'alkis': return t.split(/\s+/).join(' 👏 ');
    case 'genis': return [...t].map((c) => (c >= '!' && c <= '~' ? String.fromCharCode(c.charCodeAt(0) + 0xfee0) : c)).join('');
    case 'kucukbuyuk': return [...t].map((c) => (c === c.toLocaleUpperCase('tr-TR') ? c.toLocaleLowerCase('tr-TR') : c.toLocaleUpperCase('tr-TR'))).join('');
    case 'slug': return t.toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ş/g, 's').replace(/ö/g, 'o').replace(/ç/g, 'c').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    case 'sesli': return `${(t.match(/[aeıioöuüAEIİOÖUÜ]/g) ?? []).length} sesli harf`;
    case 'palindrom': { const c = t.toLocaleLowerCase('tr-TR').replace(/[^\p{L}\p{N}]/gu, ''); return c === [...c].reverse().join('') ? '✅ Palindrom' : '❌ Palindrom değil'; }
    case 'karistir': return shuffle([...t]).join('');
  }
  throw new UserError('Bilinmeyen dönüşüm');
}

// ---------- Güvenli ifade hesaplayıcı (eval YOK) ----------
export function evaluate(expr: string): number {
  const toks = expr.replace(/\s+/g, '').replace(/×/g, '*').replace(/÷/g, '/').match(/\d+(?:[.,]\d+)?|[a-z]+|[-+*/^%()]/gi);
  if (!toks) throw new UserError('İfade boş.');
  const fns: Record<string, (x: number) => number> = { sqrt: Math.sqrt, kok: Math.sqrt, sin: (x) => Math.sin((x * Math.PI) / 180), cos: (x) => Math.cos((x * Math.PI) / 180), tan: (x) => Math.tan((x * Math.PI) / 180), ln: Math.log, log: Math.log10, abs: Math.abs };
  const consts: Record<string, number> = { pi: Math.PI, e: Math.E };
  let i = 0;
  const peek = () => toks[i];
  const next = () => toks[i++];
  const prim = (): number => {
    const t = next();
    if (t === undefined) throw new UserError('Eksik ifade.');
    if (t === '(') { const v = add(); if (next() !== ')') throw new UserError('Parantez kapanmadı.'); return v; }
    if (t === '-') return -pow();
    if (t === '+') return pow();
    if (/^\d/.test(t)) return parseFloat(t.replace(',', '.'));
    const lt = t.toLowerCase();
    if (lt in consts) return consts[lt];
    if (lt in fns) { if (next() !== '(') throw new UserError(`${t}( bekleniyordu`); const v = add(); next(); return fns[lt](v); }
    throw new UserError(`Tanınmayan sembol: ${t}`);
  };
  const pow = (): number => { const b = prim(); if (peek() === '^') { next(); return b ** pow(); } return b; };
  const mul = (): number => { let v = pow(); while (peek() === '*' || peek() === '/' || peek() === '%') { const o = next(); const r = pow(); v = o === '*' ? v * r : o === '/' ? v / r : v % r; } return v; };
  const add = (): number => { let v = mul(); while (peek() === '+' || peek() === '-') { const o = next(); const r = mul(); v = o === '+' ? v + r : v - r; } return v; };
  const v = add();
  if (i < toks.length) throw new UserError('Fazladan sembol var.');
  return v;
}

const toRoman = (n: number) => {
  if (n < 1 || n > 3999) throw new UserError('1-3999 arası olmalı.');
  const m: [number, string][] = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let s = ''; for (const [v, r] of m) while (n >= v) { s += r; n -= v; } return s;
};
const fromRoman = (s: string) => {
  const v: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  let t = 0; const u = s.toUpperCase();
  for (let i = 0; i < u.length; i++) { const a = v[u[i]], b = v[u[i + 1]] ?? 0; if (!a) throw new UserError('Geçersiz Roma rakamı'); t += a < b ? -a : a; }
  return t;
};
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : Math.abs(a));

function mathFn(fn: string, input: string): string {
  const xs = fn === 'hesapla' || fn === 'romacoz' ? [] : nums(input);
  const x = xs[0];
  const deg = (d: number) => (d * Math.PI) / 180;
  switch (fn) {
    case 'karekok': return fmt(Math.sqrt(x));
    case 'kup': return fmt(x ** 3);
    case 'kare': return fmt(x ** 2);
    case 'faktoriyel': { if (x < 0 || x > 170 || !Number.isInteger(x)) throw new UserError('0-170 arası tam sayı.'); let r = 1; for (let i = 2; i <= x; i++) r *= i; return fmt(r); }
    case 'fibonacci': { if (x > 1476) throw new UserError('En fazla 1476.'); let a = 0, b = 1; for (let i = 0; i < x; i++) [a, b] = [b, a + b]; return fmt(a); }
    case 'asal': { if (x < 2 || !Number.isInteger(x)) return '❌ Asal değil'; for (let i = 2; i * i <= x; i++) if (x % i === 0) return `❌ Asal değil (${i} × ${x / i})`; return '✅ Asal'; }
    case 'asalcarpan': { let n = x; const f: number[] = []; for (let p = 2; p * p <= n; p++) while (n % p === 0) { f.push(p); n /= p; } if (n > 1) f.push(n); return f.join(' × '); }
    case 'obeb': return String(xs.reduce(gcd));
    case 'okek': return String(xs.reduce((a, b) => (a * b) / gcd(a, b)));
    case 'ortalama': return fmt(xs.reduce((a, b) => a + b, 0) / xs.length);
    case 'medyan': { const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return fmt(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2); }
    case 'toplam': return fmt(xs.reduce((a, b) => a + b, 0));
    case 'carpim': return fmt(xs.reduce((a, b) => a * b, 1));
    case 'stdsapma': { const mu = xs.reduce((a, b) => a + b, 0) / xs.length; return fmt(Math.sqrt(xs.reduce((a, b) => a + (b - mu) ** 2, 0) / xs.length)); }
    case 'log': return fmt(Math.log(x));
    case 'log10': return fmt(Math.log10(x));
    case 'sin': return fmt(Math.sin(deg(x)));
    case 'cos': return fmt(Math.cos(deg(x)));
    case 'tan': return fmt(Math.tan(deg(x)));
    case 'derecerad': return fmt(deg(x));
    case 'raddere': return fmt((x * 180) / Math.PI);
    case 'yuzde': return `%${fmt((xs[0] / xs[1]) * 100)}`;
    case 'mutlak': return fmt(Math.abs(x));
    case 'yuvarla': return fmt(Math.round(x));
    case 'roma': return toRoman(Math.floor(x));
    case 'romacoz': return String(fromRoman(input.trim()));
    case 'kdv': return `KDV: ${fmt(x * 0.2)} · Toplam: ${fmt(x * 1.2)}`;
    case 'bmi': { const b = xs[0] / (xs[1] / 100) ** 2; return `${fmt(b)} (${b < 18.5 ? 'zayıf' : b < 25 ? 'normal' : b < 30 ? 'fazla kilolu' : 'obez'} aralığı)`; }
    case 'hesapla': return fmt(evaluate(input));
  }
  throw new UserError('Bilinmeyen işlev');
}

export const HANDLERS: Record<string, Handler> = {
  async convert(p, ctx) {
    const d = UNITS[p.dim];
    const v = num(ctx.args.deger);
    const [fromName, f] = d.units[p.from];
    const [toName, t] = d.units[p.to];
    return ctx.reply(`🔁 **${fmt(v)} ${fromName}** = **${fmt((v * f) / t)} ${toName}**`);
  },
  async temp(p, ctx) {
    const v = num(ctx.args.deger);
    const toC: Record<string, (x: number) => number> = { c: (x) => x, f: (x) => ((x - 32) * 5) / 9, k: (x) => x - 273.15 };
    const fromC: Record<string, (x: number) => number> = { c: (x) => x, f: (x) => (x * 9) / 5 + 32, k: (x) => x + 273.15 };
    const r = fromC[p.to](toC[p.from](v));
    return ctx.reply(`🌡️ **${fmt(v)} ${TEMPS[p.from as 'c']}** = **${fmt(r)} ${TEMPS[p.to as 'c']}**`);
  },
  async text(p, ctx) {
    const out = textFn(p.fn, String(ctx.args.metin ?? ''));
    return ctx.reply('```\n' + out.slice(0, 1900).replace(/```/g, 'ˋˋˋ') + '\n```');
  },
  async math(p, ctx) { return ctx.reply(`🧮 **${mathFn(p.fn, String(ctx.args.girdi ?? ''))}**`); },
  async hash(p, ctx) { return ctx.reply('`' + createHash(p.algo).update(String(ctx.args.metin)).digest('hex') + '`'); },
  async base(p, ctx) {
    const s = String(ctx.args.sayi ?? '').trim().toLowerCase();
    const digits = '0123456789abcdefghijklmnopqrstuvwxyz'.slice(0, p.from);
    if (!s || ![...s].every((c) => digits.includes(c))) throw new UserError('Bu tabanda geçersiz sayı.');
    let n = 0n;
    for (const c of s) n = n * BigInt(p.from) + BigInt(digits.indexOf(c)); // büyük sayılar da kesin
    return ctx.reply(`\`${ctx.args.sayi}\` (taban ${p.from}) = \`${n.toString(p.to)}\` (taban ${p.to})`);
  },
  async reaction(p, ctx) {
    const t = ctx.args.hedef as string;
    return ctx.reply(`${p.emoji} ${String(p.text).replace('{a}', `<@${ctx.author.id}>`).replace('{t}', `<@${t}>`)}`);
  },
  async random(p, ctx) { return ctx.reply(`🎲 ${pick(p.list as string[])}`); },
  async dice(p, ctx) {
    const rolls = Array.from({ length: p.count }, () => 1 + Math.floor(Math.random() * p.sides));
    return ctx.reply({ embeds: [embed().title(`🎲 ${p.count}d${p.sides}`).desc(`${rolls.join(' + ')} = **${rolls.reduce((a, b) => a + b, 0)}**`).build()] });
  },
};
