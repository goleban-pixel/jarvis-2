/**
 * TEBHOS yetki bitleri (Discord ile aynı düzen; eski Jarvis botundaki gerçek değerlerden alındı).
 * İzinler ve kanal izin üzerine yazmaları (overwrite) sayısal bitfield string olarak taşınır.
 */
export const BIT = {
  CREATE_INVITE: 1n << 0n,
  KICK_MEMBERS: 1n << 1n,
  BAN_MEMBERS: 1n << 2n,
  ADMINISTRATOR: 1n << 3n,
  MANAGE_CHANNELS: 1n << 4n,
  MANAGE_SERVER: 1n << 5n,
  ADD_REACTIONS: 1n << 6n,
  VIEW_CHANNEL: 1n << 10n,
  SEND_MESSAGES: 1n << 11n,
  MANAGE_MESSAGES: 1n << 13n,
  MENTION_EVERYONE: 1n << 17n,
  CONNECT: 1n << 20n,
  SPEAK: 1n << 21n,
  MANAGE_NICKNAMES: 1n << 27n,
  MANAGE_ROLES: 1n << 28n,
  MODERATE_MEMBERS: 1n << 40n,
} as const;
export const ALL = (1n << 63n) - 1n;

export const toBig = (v: unknown): bigint => {
  try { return BigInt(String(v ?? '0') || '0'); } catch { return 0n; }
};

/** Bir kanaldaki overwrite'a bit ekler/çıkarır; diğer bitleri korur */
export function mergeOverwrite(prev: { allow?: string; deny?: string } | undefined, change: { allow?: bigint; deny?: bigint; clear?: bigint }) {
  const clear = change.clear ?? 0n;
  const addAllow = change.allow ?? 0n;
  const addDeny = change.deny ?? 0n;
  const allow = (toBig(prev?.allow) & ~(clear | addDeny)) | addAllow;
  const deny = (toBig(prev?.deny) & ~(clear | addAllow)) | addDeny;
  return { allow: allow.toString(), deny: deny.toString() };
}
