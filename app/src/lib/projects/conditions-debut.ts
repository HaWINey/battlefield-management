/**
 * L9-10 (vague 22) — Conditions du début des travaux d'un projet : Info-Excavation, permis municipal, sols contaminés
 * (Traces Québec), autre. Logique PURE (module neutre, importable par les composants client).
 *
 * Choix prudent (décision D-D de l'admin en attente) : la liste AVERTIT seulement (carte « Avant de commencer » de la fiche,
 * alerte de la liste des projets) ; elle ne bloque aucun changement de statut. Aucune condition n'est créée toute seule :
 * l'équipe les ajoute (une par une, ou « Ajouter les conditions habituelles » d'un projet extérieur). Aucun appel à
 * Info-Excavation ni à un autre service : on note le numéro, la date de fin de validité et une pièce jointe.
 */
import type { Jour } from "./calendrier";

export const TYPES_CONDITION = ["INFO_EXCAVATION", "PERMIS", "SOLS_CONTAMINES", "AUTRE"] as const;
export type TypeCondition = (typeof TYPES_CONDITION)[number];
export const STATUTS_CONDITION = ["A_FAIRE", "DEMANDEE", "OBTENUE", "NON_REQUISE"] as const;
export type StatutCondition = (typeof STATUTS_CONDITION)[number];

export const LIBELLE_TYPE_CONDITION: Record<TypeCondition, string> = {
  INFO_EXCAVATION: "Info-Excavation",
  PERMIS: "Permis municipal",
  SOLS_CONTAMINES: "Sols contaminés (Traces Québec)",
  AUTRE: "Autre condition",
};
export const LIBELLE_STATUT_CONDITION: Record<StatutCondition, string> = {
  A_FAIRE: "À faire",
  DEMANDEE: "Demandée",
  OBTENUE: "Obtenue",
  NON_REQUISE: "Non requise",
};
/** Ce que « numéro » veut dire selon le type. */
export const LIBELLE_NUMERO: Record<TypeCondition, string> = {
  INFO_EXCAVATION: "N° de demande",
  PERMIS: "N° de permis",
  SOLS_CONTAMINES: "N° Traces Québec",
  AUTRE: "Numéro",
};

/** Une validité qui finit dans ce nombre de jours (ou moins) est signalée. */
export const JOURS_AVANT_FIN = 5;
/** Un début de chantier dans ce nombre de jours (ou moins) rend une condition manquante urgente. */
export const JOURS_AVANT_DEBUT = 7;
export const MAX_TEXTE = 300;

export interface ConditionPure {
  type: TypeCondition;
  libelle?: string | null;
  statut: StatutCondition;
  numero?: string | null;
  obtenueLe?: Jour | null;
  valideJusquau?: Jour | null;
}

export type EtatCondition = "ok" | "non_requise" | "a_faire" | "sans_numero" | "expire_bientot" | "echue";

const jours = (a: Jour, b: Jour) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

export const nomCondition = (c: Pick<ConditionPure, "type" | "libelle">) =>
  c.type === "AUTRE" && c.libelle ? c.libelle : LIBELLE_TYPE_CONDITION[c.type] ?? c.type;

/** État d'une condition au jour `aujourdhui` (jour de Québec). */
export function etatCondition(c: ConditionPure, aujourdhui: Jour): EtatCondition {
  if (c.statut === "NON_REQUISE") return "non_requise";
  if (c.statut !== "OBTENUE") return "a_faire";
  if (c.valideJusquau) {
    if (c.valideJusquau < aujourdhui) return "echue";
    if (jours(aujourdhui, c.valideJusquau) <= JOURS_AVANT_FIN) return "expire_bientot";
  }
  if (c.type !== "AUTRE" && !(c.numero ?? "").trim()) return "sans_numero";
  return "ok";
}

export interface ProjetPourConditions {
  status: string;
  /** Jours de Québec (AAAA-MM-JJ). */
  dateDebut: Jour | null;
  dateFin: Jour | null;
}

export interface LigneConditionResumee {
  index: number;
  etat: EtatCondition;
  niveau: "ok" | "attention" | "alerte";
  texte: string;
}

export interface ResumeConditions {
  /** « aucun » : aucune condition, ou projet terminé / annulé (on n'avertit plus). */
  niveau: "aucun" | "ok" | "attention" | "alerte";
  lignes: LigneConditionResumee[];
  /** Textes courts des conditions au niveau « alerte » (liste des projets, état du projet). */
  alertes: string[];
}

/** Le chantier est-il commencé ou proche (début dans JOURS_AVANT_DEBUT jours ou moins) ? */
export function chantierProche(p: ProjetPourConditions, aujourdhui: Jour): boolean {
  if (p.status === "EN_COURS") return true;
  if (!p.dateDebut) return false;
  return jours(aujourdhui, p.dateDebut) <= JOURS_AVANT_DEBUT;
}

/** Résumé des conditions d'un projet : chaque ligne, son niveau, et les alertes à montrer ailleurs. N'interdit rien. */
export function resumerConditions(conditions: ConditionPure[], p: ProjetPourConditions, aujourdhui: Jour): ResumeConditions {
  if (!conditions.length || p.status === "TERMINE" || p.status === "ANNULE") return { niveau: "aucun", lignes: [], alertes: [] };
  const proche = chantierProche(p, aujourdhui);
  const lignes = conditions.map((c, index): LigneConditionResumee => {
    const etat = etatCondition(c, aujourdhui);
    const nom = nomCondition(c);
    switch (etat) {
      case "non_requise":
        return { index, etat, niveau: "ok", texte: `${nom} : non requise` };
      case "a_faire":
        return { index, etat, niveau: proche ? "alerte" : "attention", texte: `${nom} : ${c.statut === "DEMANDEE" ? "demandée, pas encore obtenue" : "à obtenir"}` };
      case "echue":
        return { index, etat, niveau: proche ? "alerte" : "attention", texte: `${nom} : validité échue le ${c.valideJusquau}` };
      case "expire_bientot":
        return { index, etat, niveau: "attention", texte: `${nom} : valide jusqu'au ${c.valideJusquau} (bientôt échue)` };
      case "sans_numero":
        return { index, etat, niveau: "attention", texte: `${nom} : obtenue, numéro à noter` };
      default: {
        // Valide aujourd'hui, mais la validité finit avant la fin prévue des travaux : à surveiller.
        if (c.valideJusquau && p.dateFin && c.valideJusquau < p.dateFin)
          return { index, etat, niveau: "attention", texte: `${nom} : valide jusqu'au ${c.valideJusquau}, fin prévue le ${p.dateFin}` };
        return { index, etat, niveau: "ok", texte: `${nom} : ${c.numero ? `n° ${c.numero}` : "obtenue"}${c.valideJusquau ? `, valide jusqu'au ${c.valideJusquau}` : ""}` };
      }
    }
  });
  const niveau = lignes.some((l) => l.niveau === "alerte") ? "alerte" : lignes.some((l) => l.niveau === "attention") ? "attention" : "ok";
  return { niveau, lignes, alertes: lignes.filter((l) => l.niveau === "alerte").map((l) => l.texte) };
}

/** Projet extérieur (terrassement, pavage, paysagement, ou soumission EXTERIEUR) : Info-Excavation est à prévoir. */
export function projetExterieur(p: { secteur?: string | null; typesSoumission?: (string | null)[] }): boolean {
  if (p.secteur === "EXCAVATION" || p.secteur === "PAVAGE" || p.secteur === "PAYSAGEMENT") return true;
  return (p.typesSoumission ?? []).includes("EXTERIEUR");
}

/** Conditions habituelles pas encore présentes (proposées, jamais créées sans un geste de l'équipe). */
export function conditionsSuggerees(exterieur: boolean, existantes: string[]): TypeCondition[] {
  const habituelles: TypeCondition[] = exterieur ? ["INFO_EXCAVATION", "PERMIS"] : ["PERMIS"];
  return habituelles.filter((t) => !existantes.includes(t));
}

export interface EntreeCondition {
  type?: string;
  libelle?: string | null;
  statut?: string;
  numero?: string | null;
  obtenueLe?: string | null;
  valideJusquau?: string | null;
  organisme?: string | null;
  note?: string | null;
  documentId?: string | null;
}

export interface ConditionNormalisee {
  type: TypeCondition;
  libelle: string | null;
  statut: StatutCondition;
  numero: string | null;
  obtenueLe: Jour | null;
  valideJusquau: Jour | null;
  organisme: string | null;
  note: string | null;
  documentId: string | null;
}

const texte = (v: unknown, max = MAX_TEXTE): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const jourValide = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

/**
 * Valide et nettoie une condition complète (`base` = la condition existante pour une modification : les champs absents
 * de `e` la gardent ; null ou "" efface). Dates AAAA-MM-JJ ; une condition AUTRE exige son nom.
 */
export function normaliserCondition(e: EntreeCondition, base?: ConditionNormalisee): { ok: true; c: ConditionNormalisee } | { ok: false; error: string } {
  const pris = <K extends keyof EntreeCondition>(k: K) => (e[k] !== undefined ? e[k] : base ? (base as unknown as Record<string, unknown>)[k] : undefined);
  const type = (pris("type") ?? "") as string;
  if (!(TYPES_CONDITION as readonly string[]).includes(type)) return { ok: false, error: `Type de condition inconnu (${TYPES_CONDITION.join(", ")}).` };
  const statut = (pris("statut") ?? "A_FAIRE") as string;
  if (!(STATUTS_CONDITION as readonly string[]).includes(statut)) return { ok: false, error: `Statut inconnu (${STATUTS_CONDITION.join(", ")}).` };
  const dates: Record<"obtenueLe" | "valideJusquau", Jour | null> = { obtenueLe: null, valideJusquau: null };
  for (const k of ["obtenueLe", "valideJusquau"] as const) {
    const v = texte(pris(k), 10);
    if (v && !jourValide(v)) return { ok: false, error: `Date invalide (${k === "obtenueLe" ? "obtenue le" : "valide jusqu'au"}) : AAAA-MM-JJ.` };
    dates[k] = v;
  }
  const libelle = texte(pris("libelle"), 120);
  if (type === "AUTRE" && !libelle) return { ok: false, error: "Donne le nom de la condition." };
  return {
    ok: true,
    c: {
      type: type as TypeCondition, libelle, statut: statut as StatutCondition,
      numero: texte(pris("numero"), 80), ...dates,
      organisme: texte(pris("organisme"), 120), note: texte(pris("note")), documentId: texte(pris("documentId"), 64),
    },
  };
}
