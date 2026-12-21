/**
 * Téléchargement prudent d'une page publique (URL du site donnée par l'utilisateur, module 13 R18) : http(s)
 * seulement, ports 80/443, hôte résolu en adresses PUBLIQUES uniquement (aucun réseau privé, local, de lien local ni
 * de métadonnées infonuagiques), redirections suivies à la main et revérifiées (3 au plus), taille et délai bornés.
 */
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export class UrlRefusee extends Error {
  constructor(raison: string) {
    super(`Adresse refusée : ${raison}`);
    this.name = "UrlRefusee";
  }
}

/** Vrai si l'adresse IP (v4 ou v6) n'est PAS joignable publiquement. */
export function adressePrivee(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  if (v === 6) {
    const x = ip.toLowerCase();
    if (x === "::" || x === "::1") return true;
    const mappe = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(x);
    if (mappe) return adressePrivee(mappe[1]);
    return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(x);
  }
  return true;
}

export async function verifierUrl(brute: string, resoudre: typeof lookup = lookup): Promise<URL> {
  let u: URL;
  try {
    u = new URL(brute.trim());
  } catch {
    throw new UrlRefusee("adresse invalide");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new UrlRefusee("seulement http ou https");
  if (u.port && u.port !== "80" && u.port !== "443") throw new UrlRefusee("port non permis");
  if (u.username || u.password) throw new UrlRefusee("identifiants dans l'adresse");
  const hote = u.hostname.replace(/^\[|\]$/g, "");
  const adresses = isIP(hote) ? [{ address: hote }] : await resoudre(hote, { all: true }).catch(() => []);
  if (adresses.length === 0) throw new UrlRefusee("hôte introuvable");
  if (adresses.some((a) => adressePrivee(a.address))) throw new UrlRefusee("adresse non publique");
  return u;
}

/** GET prudent ; renvoie le corps (tronqué à `maxOctets`) et son type. */
export async function telechargerSur(brute: string, opts: { maxOctets?: number; delaiMs?: number } = {}): Promise<{ url: string; type: string; corps: Buffer }> {
  const max = opts.maxOctets ?? 1_500_000;
  let url = brute;
  for (let saut = 0; saut <= 3; saut++) {
    const u = await verifierUrl(url);
    const ctrl = new AbortController();
    const minuterie = setTimeout(() => ctrl.abort(), opts.delaiMs ?? 10_000);
    try {
      const r = await fetch(u, { redirect: "manual", signal: ctrl.signal, headers: { "user-agent": "Mozilla/5.0 (compatible; BattlefieldMarque/1.0)", accept: "*/*" } });
      if (r.status >= 300 && r.status < 400) {
        const loc = r.headers.get("location");
        if (!loc) throw new UrlRefusee("redirection sans destination");
        url = new URL(loc, u).toString();
        continue;
      }
      if (!r.ok || !r.body) throw new UrlRefusee(`réponse ${r.status}`);
      const morceaux: Buffer[] = [];
      let taille = 0;
      const lecteur = r.body.getReader();
      for (;;) {
        const { done, value } = await lecteur.read();
        if (done) break;
        taille += value.length;
        morceaux.push(Buffer.from(value));
        if (taille >= max) { await lecteur.cancel().catch(() => undefined); break; }
      }
      return { url: u.toString(), type: r.headers.get("content-type") ?? "", corps: Buffer.concat(morceaux).subarray(0, max) };
    } finally {
      clearTimeout(minuterie);
    }
  }
  throw new UrlRefusee("trop de redirections");
}
