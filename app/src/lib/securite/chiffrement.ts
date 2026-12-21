import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Chiffrement des secrets au repos (étape 0 R8) : AES-256-GCM, clé APP_ENCRYPTION_KEY (32 octets en base64,
 * `openssl rand -base64 32`). Format : « v1:<iv>:<tag>:<données> » (base64url). Une donnée altérée ou une
 * mauvaise clé → exception (jamais de texte en clair renvoyé par défaut).
 */
function cle(): Buffer {
  const b64 = process.env.APP_ENCRYPTION_KEY;
  if (!b64) throw new Error("APP_ENCRYPTION_KEY absente : chiffrement des secrets impossible.");
  const k = Buffer.from(b64, "base64");
  if (k.length !== 32) throw new Error("APP_ENCRYPTION_KEY doit faire 32 octets (openssl rand -base64 32).");
  return k;
}

export const chiffrementDisponible = (): boolean => {
  try { cle(); return true; } catch { return false; }
};

export function chiffrer(clair: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", cle(), iv);
  const donnees = Buffer.concat([c.update(clair, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), donnees.toString("base64url")].join(":");
}

export function dechiffrer(chiffre: string): string {
  const [v, iv, tag, donnees] = chiffre.split(":");
  if (v !== "v1" || !iv || !tag || donnees === undefined) throw new Error("Secret chiffré illisible (format).");
  const d = createDecipheriv("aes-256-gcm", cle(), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(donnees, "base64url")), d.final()]).toString("utf8");
}
