/**
 * Lot 8 (L8-02, côté bureau) — feuille de sélections d'un projet : RÈGLES PURES (aucune base, aucun fuseau : jours
 * « AAAA-MM-JJ »). Lectures et écritures : lib/projects/selections-donnees.ts ; actions : app/(app)/projets/selections-actions.ts.
 *
 * - Date limite effective = date saisie à la main, sinon début de la tâche du Gantt liée moins le délai de commande
 *   (défaut 14 jours civils, réglable par sélection) : elle suit le Gantt quand la tâche bouge.
 * - « En retard » = encore à choisir (A_CHOISIR ou PROPOSE) et date limite passée ; « bientôt » = dans 7 jours ou moins.
 * - Écart = coût réel − allocation (positif = dépassement), seulement quand les deux sont connus.
 * - Montants (allocation, coût réel, écart) : rôles des finances seulement (`sansMontants`).
 */
import { plusJours, versDate, type Jour } from "./calendrier";

export const STATUTS_SELECTION = ["A_CHOISIR", "PROPOSE", "CHOISI", "COMMANDE"] as const;
export type StatutSelection = (typeof STATUTS_SELECTION)[number];
export const LIBELLE_STATUT_SELECTION: Record<StatutSelection, string> = {
  A_CHOISIR: "À choisir",
  PROPOSE: "Proposé au client",
  CHOISI: "Choisi",
  COMMANDE: "Commandé",
};
export const estStatutSelection = (v: unknown): v is StatutSelection => typeof v === "string" && (STATUTS_SELECTION as readonly string[]).includes(v);

export const DELAI_COMMANDE_DEFAUT = 14;
export const DELAI_COMMANDE_MAX = 180;
/** Fenêtre « bientôt » (pastille jaune) avant la date limite. */
export const JOURS_BIENTOT = 7;
export const SANS_PIECE = "Sans pièce";

const JOUR = /^\d{4}-\d{2}-\d{2}$/;
export const estJour = (v: unknown): v is Jour => typeof v === "string" && JOUR.test(v) && !Number.isNaN(versDate(v).getTime());
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Délai de commande borné (entier, 0 à 180 jours) ; invalide → défaut. */
export function delaiCommande(v: unknown): number {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  if (!Number.isFinite(n)) return DELAI_COMMANDE_DEFAUT;
  return Math.min(DELAI_COMMANDE_MAX, Math.max(0, Math.round(n)));
}

/** Date limite conseillée = début de la tâche liée moins le délai de commande ; sans tâche : null. */
export function dateLimiteConseillee(debutTache: Jour | null | undefined, delai: number = DELAI_COMMANDE_DEFAUT): Jour | null {
  if (!debutTache || !estJour(debutTache)) return null;
  return plusJours(debutTache, -delaiCommande(delai));
}

export interface DonneesDate {
  dateLimite: Jour | null;
  debutTache: Jour | null;
  delaiCommandeJours: number;
}

/** Date limite retenue et sa source (« manuelle » saisie, « tache » calculée depuis le Gantt). */
export function dateLimiteEffective(s: DonneesDate): { jour: Jour | null; source: "manuelle" | "tache" | null } {
  if (s.dateLimite && estJour(s.dateLimite)) return { jour: s.dateLimite, source: "manuelle" };
  const j = dateLimiteConseillee(s.debutTache, s.delaiCommandeJours);
  return j ? { jour: j, source: "tache" } : { jour: null, source: null };
}

/** Encore à choisir par le client (rien de choisi ni de commandé). */
export const resteAChoisir = (statut: string) => statut === "A_CHOISIR" || statut === "PROPOSE";

const ecartJours = (de: Jour, a: Jour) => Math.round((versDate(a).getTime() - versDate(de).getTime()) / 86_400_000);

/** « retard » (date limite passée et encore à choisir), « bientot » (≤ 7 jours), sinon null. */
export function urgenceSelection(s: DonneesDate & { statut: string }, aujourdhui: Jour): { niveau: "retard" | "bientot" | null; jours: number | null } {
  const { jour } = dateLimiteEffective(s);
  if (!jour || !resteAChoisir(s.statut)) return { niveau: null, jours: jour ? ecartJours(aujourdhui, jour) : null };
  const jours = ecartJours(aujourdhui, jour);
  if (jours < 0) return { niveau: "retard", jours };
  if (jours <= JOURS_BIENTOT) return { niveau: "bientot", jours };
  return { niveau: null, jours };
}

/** Écart coût réel − allocation (positif = dépassement), arrondi au cent ; null si l'un manque. */
export function ecartAllocation(allocation: number | null | undefined, coutReel: number | null | undefined): number | null {
  if (allocation == null || coutReel == null || !Number.isFinite(allocation) || !Number.isFinite(coutReel)) return null;
  return r2(coutReel - allocation);
}

export interface SelectionPourResume extends DonneesDate {
  statut: string;
  allocation: number | null;
  coutReel: number | null;
}

export interface ResumeSelections {
  total: number;
  aChoisir: number;
  enRetard: number;
  bientot: number;
  /** Somme des écarts connus (positif = dépassement total). */
  ecartTotal: number;
  allocationTotale: number;
  coutReelTotal: number;
}

/** Résumé d'un projet : à choisir, en retard, bientôt, écart total. */
export function resumeSelections(liste: SelectionPourResume[], aujourdhui: Jour): ResumeSelections {
  const r: ResumeSelections = { total: liste.length, aChoisir: 0, enRetard: 0, bientot: 0, ecartTotal: 0, allocationTotale: 0, coutReelTotal: 0 };
  for (const s of liste) {
    if (resteAChoisir(s.statut)) r.aChoisir++;
    const u = urgenceSelection(s, aujourdhui).niveau;
    if (u === "retard") r.enRetard++;
    else if (u === "bientot") r.bientot++;
    const e = ecartAllocation(s.allocation, s.coutReel);
    if (e != null) r.ecartTotal += e;
    if (s.allocation != null) r.allocationTotale += s.allocation;
    if (s.coutReel != null) r.coutReelTotal += s.coutReel;
  }
  r.ecartTotal = r2(r.ecartTotal);
  r.allocationTotale = r2(r.allocationTotale);
  r.coutReelTotal = r2(r.coutReelTotal);
  return r;
}

/** Groupes par pièce (ordre alphabétique, « Sans pièce » à la fin) ; dans un groupe : ordre, puis date limite. */
export function grouperParPiece<T extends { piece: string | null; ordre: number; limite: Jour | null }>(liste: T[]): { piece: string; selections: T[] }[] {
  const groupes = new Map<string, T[]>();
  for (const s of liste) {
    const cle = s.piece?.trim() || SANS_PIECE;
    groupes.set(cle, [...(groupes.get(cle) ?? []), s]);
  }
  return [...groupes.entries()]
    .sort(([a], [b]) => (a === SANS_PIECE ? 1 : b === SANS_PIECE ? -1 : a.localeCompare(b, "fr")))
    .map(([piece, selections]) => ({
      piece,
      selections: [...selections].sort((x, y) => x.ordre - y.ordre || (x.limite ?? "9999").localeCompare(y.limite ?? "9999")),
    }));
}

/** Retire les montants d'une vue (chargé de projet, terrain). */
export function sansMontants<T extends { allocation: number | null; coutReel: number | null; ecart: number | null }>(s: T): T {
  return { ...s, allocation: null, coutReel: null, ecart: null };
}

// ── Validation des champs saisis ────────────────────────────────────────────────────────────────────────────────

export interface ChampsSelection {
  titre?: string;
  piece?: string | null;
  allocation?: number | null;
  dateLimite?: string | null;
  delaiCommandeJours?: number | null;
  statut?: string;
  choix?: string | null;
  coutReel?: number | null;
  scheduleTaskId?: string | null;
  shoppingItemId?: string | null;
  note?: string | null;
  ordre?: number | null;
}

export interface ChampsNettoyes {
  titre?: string;
  piece?: string | null;
  allocation?: number | null;
  dateLimite?: Jour | null;
  delaiCommandeJours?: number;
  statut?: StatutSelection;
  choix?: string | null;
  coutReel?: number | null;
  scheduleTaskId?: string | null;
  shoppingItemId?: string | null;
  note?: string | null;
  ordre?: number;
}

const texte = (v: unknown, max: number): string | null => {
  if (v == null) return null;
  const t = String(v).replace(/\s+/g, " ").trim().slice(0, max);
  return t || null;
};
const montant = (v: unknown, nom: string): number | null => {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/\s/g, "").replace(",", "."));
  if (!Number.isFinite(n) || n < 0 || n > 10_000_000) throw new Error(`${nom} invalide (montant positif avant taxes).`);
  return r2(n);
};
const id = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/**
 * Nettoie les champs (seulement ceux présents : `undefined` = inchangé, `null` = vider). Lève une Error au message
 * affichable si une valeur est invalide.
 */
export function nettoyerChamps(c: ChampsSelection): ChampsNettoyes {
  const o: ChampsNettoyes = {};
  if (c.titre !== undefined) {
    const t = texte(c.titre, 200);
    if (!t) throw new Error("Donne un titre à la sélection (ex. : Céramique de la douche).");
    o.titre = t;
  }
  if (c.piece !== undefined) o.piece = texte(c.piece, 80);
  if (c.allocation !== undefined) o.allocation = montant(c.allocation, "Allocation");
  if (c.coutReel !== undefined) o.coutReel = montant(c.coutReel, "Coût réel");
  if (c.dateLimite !== undefined) {
    if (c.dateLimite === null || c.dateLimite === "") o.dateLimite = null;
    else if (estJour(c.dateLimite)) o.dateLimite = c.dateLimite;
    else throw new Error("Date limite invalide (AAAA-MM-JJ).");
  }
  if (c.delaiCommandeJours !== undefined) o.delaiCommandeJours = c.delaiCommandeJours == null ? DELAI_COMMANDE_DEFAUT : delaiCommande(c.delaiCommandeJours);
  if (c.statut !== undefined) {
    if (!estStatutSelection(c.statut)) throw new Error(`Statut invalide (${STATUTS_SELECTION.join(", ")}).`);
    o.statut = c.statut;
  }
  if (c.choix !== undefined) o.choix = texte(c.choix, 500);
  if (c.note !== undefined) o.note = texte(c.note, 1000);
  if (c.scheduleTaskId !== undefined) o.scheduleTaskId = id(c.scheduleTaskId);
  if (c.shoppingItemId !== undefined) o.shoppingItemId = id(c.shoppingItemId);
  if (c.ordre !== undefined && c.ordre != null && Number.isFinite(Number(c.ordre))) o.ordre = Math.max(0, Math.round(Number(c.ordre)));
  return o;
}

/** true si les champs touchent un montant (réservé aux rôles des finances). */
export const toucheMontants = (c: ChampsSelection) => c.allocation !== undefined || c.coutReel !== undefined;
