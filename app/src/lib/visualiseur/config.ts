/**
 * Visualiseur IA du site public (/visualiser-ma-renovation) : réglages, styles, signatures.
 * Les consignes envoyées au modèle viennent toutes de styles.json (aucune consigne codée en dur).
 */
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import stylesJson from "./styles.json";
import { telephoneFormate, type Identite } from "@/lib/organisation/identite";

/** « appelez-nous au 418 555-0100 » (sans téléphone : « communiquez avec nous »). */
export function appelezNous(identite: Pick<Identite, "telephone">): string {
  return identite.telephone ? `appelez-nous au ${telephoneFormate(identite.telephone, " ")}` : "communiquez avec nous";
}

export const messageLimite = (identite: Pick<Identite, "telephone">) =>
  `L'outil a atteint sa limite pour aujourd'hui. Revenez demain ou ${appelezNous(identite)}.`;

const nombre = (nom: string, defaut: number): number => {
  const n = Number(process.env[nom]);
  return Number.isFinite(n) && process.env[nom] !== undefined && process.env[nom] !== "" ? n : defaut;
};

export function configVisualiseur() {
  return {
    /** Repli seulement : l'interrupteur qui décide est `visualiseurActif()` (interrupteur.ts, lu en base). */
    actif: process.env.VISUALISEUR_ENABLED === "true",
    pieces: (process.env.VISUALISEUR_ROOMS ?? "cuisine").split(",").map((s) => s.trim()).filter(Boolean),
    budgetJourUsd: nombre("VISUALISEUR_DAILY_BUDGET_USD", 20),
    margeUsd: nombre("VISUALISEUR_BUDGET_SAFETY_MARGIN_USD", 0.5),
    maxParAppareil: nombre("VISUALISEUR_MAX_RENDERS_PER_DEVICE", 1),
    maxParIpParJour: nombre("VISUALISEUR_MAX_RENDERS_PER_IP_PER_DAY", 3),
    modeleImage: process.env.VISUALISEUR_IMAGE_MODEL ?? "google/gemini-3.1-flash-image-preview",
    modeleControle: process.env.VISUALISEUR_CHECK_MODEL ?? "openai/gpt-5-nano",
    coutEstimeUsd: nombre("VISUALISEUR_EST_COST_PER_RENDER_USD", 0.08),
    /** Coût compté pour un contrôle de photo quand OpenRouter ne renvoie pas usage.cost (ou que l'appel échoue). */
    coutControleUsd: nombre("VISUALISEUR_EST_COST_PER_CHECK_USD", 0.005),
    maxControlesParIp: nombre("VISUALISEUR_MAX_CHECKS_PER_IP_PER_DAY", 10),
    maxControlesParAppareil: nombre("VISUALISEUR_MAX_CHECKS_PER_DEVICE_PER_DAY", 5),
    alerteUsd: nombre("VISUALISEUR_ALERT_USD", 10),
    // Défaut technique : le site qui sert les fichiers signés du visualiseur (VISUALISEUR_SITE_URL).
    siteUrl: (process.env.VISUALISEUR_SITE_URL ?? "https://exemple-construction.ca").replace(/\/$/, ""),
  };
}

// ─── Styles ───────────────────────────────────────────────────────────────────

interface Choix { nom: string; prompt: string }
interface Piece {
  nom: string;
  room_en: string;
  styles: Record<string, { nom: string; style_prompt: string }>;
  options: Record<string, { nom: string; choix: Record<string, Choix> }>;
}
const STYLES = stylesJson as unknown as { consigne: string; pieces: Record<string, Piece> };

export function pieceConnue(piece: string): Piece | null {
  return Object.prototype.hasOwnProperty.call(STYLES.pieces, piece) ? STYLES.pieces[piece] : null;
}

/** Ce que la page du site a le droit de voir : noms affichés seulement, jamais les consignes. */
export function catalogue() {
  const c = configVisualiseur();
  return c.pieces.filter((p) => STYLES.pieces[p]).map((cle) => {
    const p = STYLES.pieces[cle];
    return {
      cle,
      nom: p.nom,
      styles: Object.entries(p.styles).map(([k, s]) => ({ cle: k, nom: s.nom })),
      options: Object.entries(p.options).map(([k, o]) => ({
        cle: k,
        nom: o.nom,
        choix: Object.entries(o.choix).map(([ck, ch]) => ({ cle: ck, nom: ch.nom })),
      })),
    };
  });
}

/**
 * Options reçues du navigateur, en LISTE FERMÉE (styles.json) : option absente → premier choix ;
 * clé ou valeur inconnue, type inattendu → null (la route répond 400 sans aucun appel payant).
 */
export function optionsValides(piece: string, recues: unknown): Record<string, string> | null {
  const p = STYLES.pieces[piece];
  if (!p) return null;
  if (recues !== null && recues !== undefined && (typeof recues !== "object" || Array.isArray(recues))) return null;
  const src = (recues ?? {}) as Record<string, unknown>;
  if (Object.keys(src).some((cle) => !(cle in p.options))) return null;
  const out: Record<string, string> = {};
  for (const [cle, o] of Object.entries(p.options)) {
    const v = src[cle];
    if (v === undefined || v === null || v === "") out[cle] = Object.keys(o.choix)[0];
    else if (typeof v === "string" && Object.prototype.hasOwnProperty.call(o.choix, v)) out[cle] = v;
    else return null;
  }
  return out;
}

export function consigne(piece: string, style: string, options: Record<string, string>): string {
  const p = STYLES.pieces[piece];
  const s = p?.styles[style];
  if (!p || !s) throw new Error("Pièce ou style inconnu");
  const opts = Object.entries(options).map(([cle, v]) => p.options[cle]?.choix[v]?.prompt ?? "").filter(Boolean).join(" ");
  return STYLES.consigne.replace("{room_en}", p.room_en).replace("{style_prompt}", s.style_prompt).replace("{options}", opts);
}

// ─── Signatures (témoin d'appareil, IP hachée, URL de fichiers) ───────────────

function secretSignature(): string {
  const s = process.env.RV_COOKIE_SECRET || process.env.AUTH_SECRET;
  if (!s) throw new Error("RV_COOKIE_SECRET non configuré");
  return s;
}
function hmac(texte: string): string {
  return createHmac("sha256", secretSignature()).update(texte).digest("hex").slice(0, 32);
}
function egal(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export const NOM_TEMOIN = "rv_id";

/** Valeur du témoin : « <uuid>.<signature> ». */
export function nouveauTemoin(): { id: string; valeur: string } {
  const id = randomUUID();
  return { id, valeur: `${id}.${hmac("rv:" + id)}` };
}
export function lireTemoin(valeur: string | undefined | null): string | null {
  if (!valeur) return null;
  const [id, sig] = valeur.split(".");
  if (!id || !sig || !/^[0-9a-f-]{36}$/.test(id)) return null;
  return egal(sig, hmac("rv:" + id)) ? id : null;
}
export function enTeteTemoin(valeur: string): string {
  return `${NOM_TEMOIN}=${valeur}; Path=/; Max-Age=${365 * 24 * 3600}; HttpOnly; Secure; SameSite=Lax`;
}

export function hacherIp(ip: string): string {
  const sel = process.env.IP_HASH_SALT || secretSignature();
  return createHash("sha256").update(sel + "|" + ip).digest("hex");
}

export type NomFichier = "avant" | "apres" | "apercu";

/** URL signée d'un fichier du rendu, servie par le site (nginx → /api/visualiseur/fichier). */
export function urlFichier(id: string, nom: NomFichier, dureeSec: number, maintenant = Date.now()): string {
  const exp = Math.floor(maintenant / 1000) + dureeSec;
  return `${configVisualiseur().siteUrl}/api/visualiseur/fichier/${id}/${nom}.jpg?e=${exp}&s=${hmac(`f:${id}:${nom}:${exp}`)}`;
}
export function urlFichierValide(id: string, nom: string, exp: string | null, sig: string | null, maintenant = Date.now()): boolean {
  if (!exp || !sig || !/^\d+$/.test(exp)) return false;
  if (Number(exp) * 1000 < maintenant) return false;
  return egal(sig, hmac(`f:${id}:${nom}:${exp}`));
}

/** Jour courant au fuseau de Québec (AAAA-MM-JJ) : clé du budget quotidien. */
export function jourQuebec(d = new Date()): string {
  return new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}
/** Début du jour courant à Québec, en date UTC (pour compter les rendus du jour). */
export function debutJourQuebec(d = new Date()): Date {
  const jour = jourQuebec(d);
  for (const decalage of ["-05:00", "-04:00"]) {
    const essai = new Date(`${jour}T00:00:00${decalage}`);
    if (jourQuebec(essai) === jour && jourQuebec(new Date(essai.getTime() - 1)) !== jour) return essai;
  }
  return new Date(`${jour}T00:00:00-05:00`);
}
