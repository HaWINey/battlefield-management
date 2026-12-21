/**
 * L4-06 — Boîte « À répondre » (/messages) : règles PURES (aucun accès à la base), partagées par la lecture SQL
 * (lib/messages/boite.ts), la page et ses tests. Utilisable côté client.
 *
 * Un fil = la conversation texto + courriel d'un lead. Il est « à répondre » quand :
 *   - son DERNIER message est ENTRANT (le client a écrit, personne n'a répondu depuis) ;
 *   - le lead n'est ni archivé ni désabonné (optOut, statut OPT_OUT) ;
 *   - il n'a pas été marqué « Traité » depuis ce message (traiteLe < date du dernier message = il revient).
 * Tri : lead passé à l'humain (HANDOFF) en tête, puis dernier message REÇU, le plus récent d'abord.
 */
import { minutesOuvrables } from "@/lib/rendement/heures-ouvrables";

export const VUES = ["a-repondre", "tous", "ia", "fermes"] as const;
export type VueBoite = (typeof VUES)[number];
export const VUE_DEFAUT: VueBoite = "a-repondre";

/** L7-09 : canaux hors leads (lecture + lien vers l'écran d'origine, lib/messages/autres-canaux.ts). */
export const CANAUX_AUTRES = ["messenger", "instagram", "partenaires", "sous-traitants"] as const;
export type CanalAutre = (typeof CANAUX_AUTRES)[number];
export const estCanalAutre = (c: string): c is CanalAutre => (CANAUX_AUTRES as readonly string[]).includes(c);

export const CANAUX = ["tous", "texto", "courriel", ...CANAUX_AUTRES] as const;
export type CanalBoite = (typeof CANAUX)[number];

/** Canal de MessageTraite pour les fils de leads (L7-09 ajoutera les autres). */
export const CANAL_TRAITE_LEAD = "LEAD";

/** Taille d'une page de la liste, et plafond absolu (« voir plus » ajoute une page). */
export const PAR_PAGE = 50;
export const LIMITE_MAX = 500;

export interface FiltresBoite {
  vue: VueBoite;
  canal: CanalBoite;
  limite: number;
}

const premier = (v: string | string[] | null | undefined): string => ((Array.isArray(v) ? v[0] : v) ?? "").trim().toLowerCase();

/** Paramètres de l'adresse (?vue=&canal=&n=) → filtres ; absent ou inconnu → défaut (jamais d'erreur). */
export function lireFiltres(p: { vue?: string | string[] | null; canal?: string | string[] | null; n?: string | string[] | null }): FiltresBoite {
  const v = premier(p.vue);
  const c = premier(p.canal);
  const n = Number.parseInt(premier(p.n), 10);
  return {
    vue: (VUES as readonly string[]).includes(v) ? (v as VueBoite) : VUE_DEFAUT,
    canal: (CANAUX as readonly string[]).includes(c) ? (c as CanalBoite) : "tous",
    limite: Number.isFinite(n) && n > 0 ? Math.min(LIMITE_MAX, Math.max(PAR_PAGE, n)) : PAR_PAGE,
  };
}

/** Adresse de la boîte avec ces filtres (les valeurs par défaut ne sont pas écrites). */
export function adresseBoite(f: Partial<FiltresBoite> & { lead?: string | null }): string {
  const q = new URLSearchParams();
  if (f.vue && f.vue !== VUE_DEFAUT) q.set("vue", f.vue);
  if (f.canal && f.canal !== "tous") q.set("canal", f.canal);
  if (f.limite && f.limite > PAR_PAGE) q.set("n", String(f.limite));
  if (f.lead) q.set("lead", f.lead);
  const s = q.toString();
  return s ? `/messages?${s}` : "/messages";
}

export interface EtatFil {
  /** Sens du dernier message du fil (INBOUND | OUTBOUND). */
  dernierSens: string;
  dernierLe: Date;
  /** Dernier « Traité » posé sur le fil (null = jamais). */
  traiteLe: Date | null;
  archive: boolean;
  desabonne: boolean;
}

/** Fil marqué traité APRÈS (ou au moment de) son dernier message. */
export const estTraite = (f: Pick<EtatFil, "dernierLe" | "traiteLe">): boolean => !!f.traiteLe && f.traiteLe.getTime() >= f.dernierLe.getTime();

/** La règle de la boîte (même définition que le WHERE de lib/messages/boite.ts). */
export function estARepondre(f: EtatFil): boolean {
  if (f.archive || f.desabonne) return false;
  if (f.dernierSens !== "INBOUND") return false;
  return !estTraite(f);
}

/** Lead désabonné : optOut (STOP, sur n'importe lequel de ses dossiers) ou statut OPT_OUT. */
export const estDesabonne = (l: { optOut: boolean; engagementStatus: string }): boolean => l.optOut || l.engagementStatus === "OPT_OUT";

/** Ordre de la boîte : HANDOFF d'abord, puis dernier message reçu (récent d'abord ; sans message reçu = à la fin). */
export function comparerFils(
  a: { engagementStatus: string; recuLe: Date | null; dernierLe: Date },
  b: { engagementStatus: string; recuLe: Date | null; dernierLe: Date },
): number {
  const h = Number(b.engagementStatus === "HANDOFF") - Number(a.engagementStatus === "HANDOFF");
  if (h) return h;
  const ra = a.recuLe?.getTime() ?? -Infinity;
  const rb = b.recuLe?.getTime() ?? -Infinity;
  if (ra !== rb) return rb > ra ? 1 : -1;
  return b.dernierLe.getTime() - a.dernierLe.getTime();
}

/** Seuils de l'attente (minutes ouvrables, 8 h – 20 h de Québec) : orange après 30 min, rouge après 2 h. */
export const ATTENTE_ORANGE_MIN = 30;
export const ATTENTE_ROUGE_MIN = 120;

export type NiveauAttente = "normal" | "orange" | "rouge";

export function niveauAttente(recuLe: Date, maintenant: Date = new Date()): NiveauAttente {
  const m = minutesOuvrables(recuLe, maintenant);
  if (m >= ATTENTE_ROUGE_MIN) return "rouge";
  if (m >= ATTENTE_ORANGE_MIN) return "orange";
  return "normal";
}

/** Durée écoulée en mots : « 5 min », « 3 h », « 2 j » (temps réel, pas ouvrable). */
export function dureeEnMots(depuis: Date, maintenant: Date = new Date()): string {
  const min = Math.max(0, Math.floor((maintenant.getTime() - depuis.getTime()) / 60_000));
  if (min < 1) return "moins d'une minute";
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h`;
  return `${Math.floor(h / 24)} j`;
}

/** Préfixe de l'aperçu du dernier message : qui a écrit. */
export function auteurDernier(m: { sens: string; ia: boolean }, nomIa: string): string {
  if (m.sens === "INBOUND") return "Client";
  return m.ia ? nomIa : "Toi";
}
