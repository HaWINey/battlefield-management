/**
 * Formulaire « Guides gratuits » de exemple-construction.ca (/guides/<guide>) → /api/lead → nginx → /api/leads/intake,
 * MODE SITE (secret SITE_INTAKE_SECRET). Reconnu par le champ `guide`. Liste blanche stricte, fonction pure
 * (testée) : la route fait les limites, le doublon et la création. Aucun texto ni courriel n'est envoyé.
 */
import { nettoyerTexte } from "./texte-sur";
import { estUrlSitePublic } from "@/lib/config/domaines-internes";
import { MAX, telephoneNanp, type MetaSite } from "./intake-site";

/** Formulaire court (5 champs, souvent prérempli par le navigateur) : 2 s au minimum. */
export const DELAI_MIN_GUIDE_MS = 2000;

export const GUIDES = {
  cuisine: "cuisine",
  "salle-de-bain": "salle de bain",
  renovation: "rénovation",
} as const;
export type GuideSite = keyof typeof GUIDES;

export const ECHEANCIERS = {
  "moins-3-mois": "Moins de 3 mois",
  "3-12-mois": "3 à 12 mois",
  "je-m-informe": "Je m'informe",
} as const;
export type EcheancierGuide = keyof typeof ECHEANCIERS;

/** Texte EXACT de la case à cocher du site (src/partials/formulaire-guide.html). Changer les deux ensemble. */
export const CONSENTEMENT_GUIDE =
  `J'accepte que ${process.env.ENTREPRISE_NOM?.trim() || "l'entreprise"} me contacte au sujet de mon projet et m'envoie de l'information. Je peux me désabonner en tout temps.`;
export const VERSION_CONSENTEMENT_GUIDE = "guides-2026-11-18";

/** Paramètres de visite gardés (le site ne joint les identifiants de clic qu'après consentement aux témoins). */
const CLES_ATTRIBUTION = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "fbclid", "gclid", "gbraid", "wbraid"] as const;

/** Code postal canadien (lettres D, F, I, O, Q, U exclues ; W et Z jamais en tête) → « G1A 2B3 ». */
export function codePostalCanadien(brut: unknown): string | null {
  if (typeof brut !== "string" || brut.length > 10) return null;
  const c = brut.toUpperCase().replace(/[\s-]/g, "");
  if (!/^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z]\d[ABCEGHJ-NPRSTV-Z]\d$/.test(c)) return null;
  return `${c.slice(0, 3)} ${c.slice(3)}`;
}

/** Préfixes desservis : mêmes que l'IA des textos (ZONE_CODES_POSTAUX, défaut G1,G2,G3,G6,G7). */
export function horsZone(codePostal: string, prefixes = process.env.ZONE_CODES_POSTAUX ?? "G1,G2,G3,G6,G7"): boolean {
  const liste = prefixes.split(",").map((p) => p.trim().toUpperCase()).filter(Boolean);
  return !liste.some((p) => codePostal.toUpperCase().startsWith(p));
}

export interface LeadGuide {
  guide: GuideSite;
  prenom: string;
  courriel: string;
  telephoneE164: string | null;
  codePostal: string;
  echeancier: EcheancierGuide;
  meta: MetaSite | null;
  attribution: Record<string, string> | null;
  dureeMs: number | null;
}

export type VerdictGuide =
  | { type: "ok"; lead: LeadGuide }
  | { type: "faux-succes"; raison: string }
  | { type: "refus"; raison: string };

const COURRIEL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function metaMinimal(v: unknown): MetaSite | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const m = v as Record<string, unknown>;
  const ch = (x: unknown, max: number) => (typeof x === "string" && x.length <= max ? nettoyerTexte(x) : undefined);
  const out: MetaSite = {
    event_id: ch(m.event_id, 100),
    fbp: ch(m.fbp, 200),
    fbc: ch(m.fbc, 300),
    url: typeof m.url === "string" && m.url.length <= 500 && estUrlSitePublic(m.url) ? m.url : undefined,
  };
  for (const k of Object.keys(out) as (keyof MetaSite)[]) if (!out[k]) delete out[k];
  return Object.keys(out).length ? out : null;
}

function attributionMinimale(v: unknown): Record<string, string> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const a = v as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const k of CLES_ATTRIBUTION) {
    const x = a[k];
    if (typeof x === "string" && x.length <= 300) {
      const t = nettoyerTexte(x);
      if (t) out[k] = t;
    }
  }
  return Object.keys(out).length ? out : null;
}

export function validerGuideSite(corps: unknown): VerdictGuide {
  if (!corps || typeof corps !== "object" || Array.isArray(corps)) return { type: "refus", raison: "corps" };
  const b = corps as Record<string, unknown>;

  // Pièges à robots d'abord : faux succès, rien de créé.
  if (typeof b.website === "string" ? b.website.trim() !== "" : b.website !== undefined && b.website !== null) {
    return { type: "faux-succes", raison: "piege" };
  }
  const duree = typeof b.duree_ms === "number" && Number.isFinite(b.duree_ms) ? b.duree_ms : null;
  if (duree === null) return { type: "faux-succes", raison: "sans-delai" };
  if (duree < DELAI_MIN_GUIDE_MS) return { type: "faux-succes", raison: "trop-rapide" };

  if (typeof b.guide !== "string" || !Object.hasOwn(GUIDES, b.guide)) return { type: "refus", raison: "guide" };
  for (const [cle, max] of [["prenom", MAX.prenom], ["courriel", MAX.courriel]] as const) {
    const v = b[cle];
    if (typeof v !== "string" || v.length > max) return { type: "refus", raison: cle };
  }
  const prenom = nettoyerTexte(b.prenom);
  if (!prenom) return { type: "refus", raison: "prenom" };
  const courriel = nettoyerTexte(b.courriel).toLowerCase();
  if (!COURRIEL.test(courriel)) return { type: "refus", raison: "courriel" };

  let telephoneE164: string | null = null;
  if (typeof b.telephone === "string" && b.telephone.trim() !== "") {
    telephoneE164 = telephoneNanp(b.telephone);
    if (!telephoneE164) return { type: "refus", raison: "telephone" };
  } else if (b.telephone !== undefined && b.telephone !== null && b.telephone !== "") {
    return { type: "refus", raison: "telephone" };
  }

  const codePostal = codePostalCanadien(b.code_postal);
  if (!codePostal) return { type: "refus", raison: "code_postal" };
  if (typeof b.echeancier !== "string" || !Object.hasOwn(ECHEANCIERS, b.echeancier)) return { type: "refus", raison: "echeancier" };
  // Consentement exprès obligatoire (Loi 25, LCAP) : la case doit être cochée.
  if (b.consent !== true) return { type: "refus", raison: "consent" };

  return {
    type: "ok",
    lead: {
      guide: b.guide as GuideSite,
      prenom,
      courriel,
      telephoneE164,
      codePostal,
      echeancier: b.echeancier as EcheancierGuide,
      meta: metaMinimal(b.meta),
      attribution: attributionMinimale(b.attribution),
      dureeMs: duree,
    },
  };
}
