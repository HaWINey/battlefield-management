/**
 * L7-09 (vague 6, plus petite version utile) — Boîte « Messages » : les canaux hors leads (Messenger, Instagram,
 * partenaires, sous-traitants) en LECTURE seulement. Une ligne par conversation, avec un lien vers l'écran d'origine où
 * l'on répond déjà (cadre ChatbotX, page Référencement, fiche du sous-traitant). Aucun envoi ; « Traité » : passe 17.
 *
 * Code PUR (sans base) : forme commune des lignes, règle « à répondre », tri, filtre par vue.
 */
import type { CanalAutre, VueBoite } from "../boite-logique";
import { analyserDesabonnement } from "@/lib/envoi/mots-desabonnement";
import { estReactionImessage } from "@/lib/partenaires/reactions";
import { estReponseAutomatique } from "@/lib/partenaires/absence";

/** Canal de MessageTraite par canal de la boîte (passe 17 : « Traité » posé par messages.marquerTraite). */
export const CANAL_TRAITE_PARTENAIRE = "PARTENAIRE";
export const CANAL_TRAITE_SOUS_TRAITANT = "SOUS_TRAITANT";
/** Messenger et Instagram : refId = id de la conversation ChatbotX (unique pour les deux canaux). */
export const CANAL_TRAITE_SOCIAL = "SOCIAL";

export function canalTraite(canal: CanalAutre): string {
  if (canal === "partenaires") return CANAL_TRAITE_PARTENAIRE;
  if (canal === "sous-traitants") return CANAL_TRAITE_SOUS_TRAITANT;
  return CANAL_TRAITE_SOCIAL;
}

/** Message reçu qui ne demande aucune réponse : la ligne est classée « rien à faire » (vue Fermés), jamais « à répondre ». */
export type RaisonSansReponse = "desabonnement" | "reaction" | "reponse-automatique";

export const LIBELLE_SANS_REPONSE: Record<RaisonSansReponse, string> = {
  desabonnement: "désabonnement (STOP)",
  reaction: "simple réaction",
  "reponse-automatique": "réponse automatique",
};

/**
 * Passe 17 — règles EXISTANTES du CRM, rien de neuf : désabonnement (`analyserDesabonnement` : « STOP » comme message
 * ENTIER ou phrase explicite ; un « stop » dans une phrase reste à répondre), réaction iMessage / Android
 * (`estReactionImessage` : « A aimé « … » », « a attribué la mention … »), réponse automatique d'absence
 * (`estReponseAutomatique`, sujet ou au moins 2 indices dans le corps). null = une vraie réponse.
 */
export function raisonSansReponse(m: { sujet?: string | null; corps: string }): RaisonSansReponse | null {
  const corps = m.corps ?? "";
  if (analyserDesabonnement(corps) === "DESABONNEMENT") return "desabonnement";
  if (estReactionImessage(corps)) return "reaction";
  if (estReponseAutomatique({ sujet: m.sujet ?? null, corps })) return "reponse-automatique";
  return null;
}

export const LIBELLE_CANAL_AUTRE: Record<CanalAutre, string> = {
  messenger: "Messenger",
  instagram: "Instagram",
  partenaires: "Partenaire",
  "sous-traitants": "Sous-traitant",
};

export interface FilAutre {
  canal: CanalAutre;
  /** Id du partenaire, du sous-traitant ou de la conversation ChatbotX. */
  refId: string;
  personne: string;
  /** Agence, compte Messenger… (null = rien). */
  detail: string | null;
  dernier: { entrant: boolean; auteur: "client" | "nous" | "bot"; le: Date; extrait: string };
  /** Dernier message reçu de la personne (null = jamais). */
  recuLe: Date | null;
  traiteLe: Date | null;
  aRepondre: boolean;
  /** Le dernier message reçu ne demande aucune réponse (STOP, réaction, réponse automatique) : « rien à faire ». */
  sansReponse?: RaisonSansReponse | null;
  /** Messenger / Instagram : le bot a la main (null = sans objet). */
  botActif: boolean | null;
  /** Écran d'origine, où l'on répond. */
  lien: string;
}

export interface LectureAutres {
  fils: FilAutre[];
  /** Sources illisibles (ChatbotX en panne ou trop lent, non configuré…) : bandeau, la liste garde le reste. */
  indisponibles: { canal: string; raison: string }[];
}

/** Aperçu d'un message : espaces réduits, coupé. */
export function extrait(t: string | null | undefined, max = 280): string {
  const x = (t ?? "").replace(/\s+/g, " ").trim();
  return x.length > max ? `${x.slice(0, max)}…` : x;
}

/** À répondre : le dernier message vient de la personne et n'a pas été marqué traité depuis. */
export function aRepondreAutre(dernierEntrant: boolean, dernierLe: Date, traiteLe: Date | null): boolean {
  return dernierEntrant && !(traiteLe && traiteLe.getTime() >= dernierLe.getTime());
}

/** Ligne marquée « traitée » (MessageTraite) : elle sort de « à répondre » si le traité date du dernier message ou après. */
export function appliquerTraite(f: FilAutre, traiteLe: Date | null): FilAutre {
  if (!traiteLe) return f;
  const traite = traiteLe.getTime() >= f.dernier.le.getTime();
  return { ...f, traiteLe, aRepondre: f.aRepondre && !traite };
}

/**
 * Messages d'une table « sens » (ReferrerMessage, SousTraitantMessage) → dernier message et dernier reçu par personne.
 * `messages` dans n'importe quel ordre.
 */
export function resumerParPersonne<M extends { cle: string; sens: string; texte: string; le: Date }>(
  messages: M[],
  entrant: (sens: string) => boolean,
): Map<string, { dernier: M; recuLe: Date | null }> {
  const res = new Map<string, { dernier: M; recuLe: Date | null }>();
  for (const m of messages) {
    const r = res.get(m.cle) ?? { dernier: m, recuLe: null };
    if (m.le.getTime() > r.dernier.le.getTime()) r.dernier = m;
    if (entrant(m.sens) && (!r.recuLe || m.le.getTime() > r.recuLe.getTime())) r.recuLe = m.le;
    res.set(m.cle, r);
  }
  return res;
}

/** Garde les lignes de la vue : à répondre ; tous ; bot a la main (Messenger / Instagram) ; fermés (marqués traités). */
export function filtrerVue(fils: FilAutre[], vue: VueBoite): FilAutre[] {
  switch (vue) {
    case "a-repondre":
      return fils.filter((f) => f.aRepondre);
    case "ia":
      return fils.filter((f) => f.botActif === true && !f.aRepondre);
    case "fermes":
      // Marqués traités, ou rien à faire (STOP, réaction, réponse automatique en dernier).
      return fils.filter((f) => (!!f.traiteLe && f.traiteLe.getTime() >= f.dernier.le.getTime()) || (!!f.sansReponse && !f.aRepondre));
    default:
      return fils;
  }
}

/** Tri : dernier message REÇU d'abord (récent en tête), puis dernier message ; même ordre que la boîte des leads. */
export function trierAutres(fils: FilAutre[]): FilAutre[] {
  return [...fils].sort((a, b) => {
    const ra = a.recuLe?.getTime() ?? -Infinity;
    const rb = b.recuLe?.getTime() ?? -Infinity;
    if (ra !== rb) return rb > ra ? 1 : -1;
    return b.dernier.le.getTime() - a.dernier.le.getTime();
  });
}
