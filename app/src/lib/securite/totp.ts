import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * TOTP (RFC 6238 : HMAC-SHA1, pas de 30 s, 6 chiffres) — compatible Google Authenticator, 1Password, Authy…
 * Écrit à la main (≈ 60 lignes, crypto de Node) plutôt qu'une dépendance (étape 0 R9).
 */
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encoder(buf: Buffer): string {
  let bits = 0, val = 0, out = "";
  for (const b of buf) {
    val = (val << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}

export function base32Decoder(s: string): Buffer {
  const clean = s.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0, val = 0; const out: number[] = [];
  for (const ch of clean) {
    val = (val << 5) | B32.indexOf(ch); bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

export const nouveauSecretTotp = (): string => base32Encoder(randomBytes(20));

export function codeTotp(secretBase32: string, tempsMs: number, chiffres = 6, algo: "sha1" | "sha256" | "sha512" = "sha1"): string {
  const compteur = Math.floor(tempsMs / 1000 / 30);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(compteur));
  const h = createHmac(algo, base32Decoder(secretBase32)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 10 ** chiffres).padStart(chiffres, "0");
}

/** Vrai si le code correspond au pas courant ou à ±1 pas (décalage d'horloge de 30 s toléré). */
export function verifierTotp(secretBase32: string, code: string, maintenantMs = Date.now()): boolean {
  const c = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(c)) return false;
  return [-1, 0, 1].some((d) => {
    const attendu = Buffer.from(codeTotp(secretBase32, maintenantMs + d * 30_000));
    return timingSafeEqual(attendu, Buffer.from(c));
  });
}

export function uriOtpauth(secretBase32: string, compte: string, emetteur: string): string {
  const etiquette = encodeURIComponent(`${emetteur}:${compte}`);
  return `otpauth://totp/${etiquette}?secret=${secretBase32}&issuer=${encodeURIComponent(emetteur)}&algorithm=SHA1&digits=6&period=30`;
}

/** 10 codes de secours (format XXXXX-XXXXX) et leurs empreintes SHA-256 (seules les empreintes sont gardées). */
export function nouveauxCodesSecours(n = 10): { codes: string[]; empreintes: string[] } {
  const codes = Array.from({ length: n }, () => {
    const s = base32Encoder(randomBytes(7)).slice(0, 10);
    return `${s.slice(0, 5)}-${s.slice(5)}`;
  });
  return { codes, empreintes: codes.map(empreinteCodeSecours) };
}

export const empreinteCodeSecours = (code: string): string =>
  createHash("sha256").update(code.toUpperCase().replace(/[^A-Z2-7]/g, "")).digest("hex");
