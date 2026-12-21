/**
 * Formulaire de exemple-construction.ca (/api/lead → nginx → /api/leads/intake), MODE SITE (secret SITE_INTAKE_SECRET).
 * Liste blanche stricte : seuls les champs ci-dessous sont lus ; `extra`, `sansPremierContact`, `code_postal`,
 * `attribution` et tout le reste sont ignorés. Fonction pure (testée) : la route fait Turnstile, limites et création.
 */
import { nettoyerTexte } from "./texte-sur";
import { estUrlSitePublic } from "@/lib/config/domaines-internes";

export const MAX = { prenom: 50, nom: 50, courriel: 120, message: 2000, corps: 16_000 } as const;
/** Délai minimal entre l'affichage du formulaire et l'envoi (un humain ne remplit pas 2 étapes en moins de 3 s). */
export const DELAI_MIN_MS = 3000;

/** Services du formulaire (valeurs des cases « services », src/partials/formulaire.html du site). */
export const SERVICES_SITE = [
  "Rénovation de cuisine",
  "Rénovation de salle de bain",
  "Rénovation de sous-sol",
  "Rénovation de salon et pièces de vie",
  "Autre rénovation",
  "Terrassement",
] as const;

/** type_projet = services cochés joints par « + » (site.js), ou « Non précisé ». */
export function typeProjetValide(brut: unknown): string | null {
  if (typeof brut !== "string") return null;
  const t = nettoyerTexte(brut);
  if (t === "Non précisé") return t;
  const parties = t.split(" + ").map((x) => x.trim());
  if (!parties.length || parties.length > SERVICES_SITE.length) return null;
  if (new Set(parties).size !== parties.length) return null;
  return parties.every((p) => (SERVICES_SITE as readonly string[]).includes(p)) ? parties.join(" + ") : null;
}

/** Téléphone → E.164 +1 (NANP) seulement : 10 chiffres (ou 11 avec le 1), indicatif et central 2-9. */
export function telephoneNanp(brut: unknown): string | null {
  if (typeof brut !== "string" || brut.length > 30) return null;
  if (/[^\d\s().+-]/.test(brut)) return null;
  let d = brut.replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("1")) d = d.slice(1);
  if (d.length !== 10) return null;
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(d)) return null;
  return `+1${d}`;
}

const COURRIEL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface MetaSite { event_id?: string; fbp?: string; fbc?: string; url?: string }
export interface LeadSite {
  prenom: string;
  nom: string;
  telephoneE164: string;
  courriel: string | null;
  typeProjet: string;
  message: string;
  consent: boolean;
  meta: MetaSite | null;
  jetonTurnstile: string | null;
  /** Durée de remplissage mesurée par le navigateur (null = ancien site qui ne l'envoie pas). */
  dureeMs: number | null;
}

export type VerdictSite =
  | { type: "ok"; lead: LeadSite }
  /** Robot probable (piège, envoi trop rapide) : on répond « merci » sans rien créer ni envoyer. */
  | { type: "faux-succes"; raison: string }
  /** Envoi invalide : erreur générique 400. */
  | { type: "refus"; raison: string };

function chaine(v: unknown, max: number): string | undefined {
  return typeof v === "string" && v.length <= max ? nettoyerTexte(v) : undefined;
}

function metaMinimal(v: unknown): MetaSite | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const m = v as Record<string, unknown>;
  const out: MetaSite = {
    event_id: chaine(m.event_id, 100),
    fbp: chaine(m.fbp, 200),
    fbc: chaine(m.fbc, 300),
    url: typeof m.url === "string" && m.url.length <= 500 && estUrlSitePublic(m.url) ? m.url : undefined,
  };
  for (const k of Object.keys(out) as (keyof MetaSite)[]) if (out[k] === undefined || out[k] === "") delete out[k];
  return Object.keys(out).length ? out : null;
}

/**
 * @param exigerDelai vrai : la durée de remplissage est obligatoire (INTAKE_TURNSTILE_REQUIRED actif, site à jour).
 */
export function validerLeadSite(corps: unknown, exigerDelai: boolean): VerdictSite {
  if (!corps || typeof corps !== "object" || Array.isArray(corps)) return { type: "refus", raison: "corps" };
  const b = corps as Record<string, unknown>;

  // Pièges à robots d'abord : faux succès, rien de créé.
  if (typeof b.website === "string" ? b.website.trim() !== "" : b.website !== undefined && b.website !== null) {
    return { type: "faux-succes", raison: "piege" };
  }
  const duree = typeof b.duree_ms === "number" && Number.isFinite(b.duree_ms) ? b.duree_ms : null;
  if (duree !== null && duree < DELAI_MIN_MS) return { type: "faux-succes", raison: "trop-rapide" };
  if (duree === null && exigerDelai) return { type: "faux-succes", raison: "sans-delai" };

  // Longueurs max : refus (jamais tronqué en silence).
  const longueurs: [string, number][] = [["prenom", MAX.prenom], ["nom", MAX.nom], ["courriel", MAX.courriel], ["message", MAX.message]];
  for (const [cle, max] of longueurs) {
    const v = b[cle];
    if (v !== undefined && v !== null && (typeof v !== "string" || v.length > max)) return { type: "refus", raison: cle };
  }

  const telephoneE164 = telephoneNanp(b.telephone);
  if (!telephoneE164) return { type: "refus", raison: "telephone" };
  const typeProjet = typeProjetValide(b.type_projet ?? "Non précisé");
  if (!typeProjet) return { type: "refus", raison: "type_projet" };
  const courriel = nettoyerTexte(b.courriel) || null;
  if (courriel && !COURRIEL.test(courriel)) return { type: "refus", raison: "courriel" };
  const prenom = nettoyerTexte(b.prenom);
  const nom = nettoyerTexte(b.nom);
  if (!prenom && !nom) return { type: "refus", raison: "nom" };
  const jeton = typeof b["cf-turnstile-response"] === "string" ? (b["cf-turnstile-response"] as string) : null;

  return {
    type: "ok",
    lead: {
      prenom,
      nom,
      telephoneE164,
      courriel,
      typeProjet,
      message: nettoyerTexte(b.message, true),
      consent: b.consent === true,
      meta: metaMinimal(b.meta),
      jetonTurnstile: jeton && jeton.length <= 4096 ? jeton : null,
      dureeMs: duree,
    },
  };
}
