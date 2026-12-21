/**
 * Connecteur MCP — mise en forme du Gantt et du dossier d'un projet (fonctions pures, testées dans gantt-resume.test.ts).
 * Le calcul (chemin critique, surcharges, dépendances) reste celui de l'écran : `getProjectSchedule` (lib/schedule-data.ts).
 * Ici on ne fait que le joindre aux barres, résumer et plafonner la taille des réponses.
 */

/** Ce que `getProjectSchedule` renvoie (forme minimale utile au connecteur). */
export interface PlanningCalcule {
  boardTasks: {
    id: string;
    nom: string;
    dateDebut: string;
    dateFin: string;
    dureeJours: number;
    progression: number;
    isMilestone: boolean;
    incomingDeps: { id: string; predecessorId: string; predecessorNom: string; type: string; lagJours: number }[];
  }[];
  criticalIds: string[];
  overloads: { resourceNom: string; taskA: string; taskB: string }[];
}

/** Liste plafonnée : les `max` premiers éléments, et « et N autres » s'il en reste. */
export function plafonner<T>(liste: readonly T[], max: number): { total: number; liste: T[]; autres?: string } {
  const n = Math.max(0, Math.trunc(max));
  const reste = liste.length - n;
  return reste > 0 ? { total: liste.length, liste: liste.slice(0, n), autres: `et ${reste} autre${reste > 1 ? "s" : ""}` } : { total: liste.length, liste: [...liste] };
}

/** Texte court : coupé à `max` caractères (avec « … »), null si vide. */
export function court(v: string | null | undefined, max = 120): string | null {
  const t = (v ?? "").replace(/\s+/g, " ").trim();
  if (!t) return null;
  return t.length > max ? `${t.slice(0, Math.max(1, max - 1))}…` : t;
}

const jour = (iso: string) => iso.slice(0, 10);

/**
 * Ajoute à chaque barre lue par le connecteur ce que l'écran calcule : prédécesseurs (id de la dépendance, id et nom
 * de la tâche, type, décalage), successeurs nommés et `critique` (sur le chemin critique).
 */
export function joindrePlanning<T extends { id: string; successeurs?: { successorId: string }[] }>(
  barres: T[],
  planning: PlanningCalcule,
): (T & { critique: boolean; predecesseurs: PlanningCalcule["boardTasks"][number]["incomingDeps"]; successeurs: (NonNullable<T["successeurs"]>[number] & { successeurNom: string | null })[] })[] {
  const critiques = new Set(planning.criticalIds);
  const parId = new Map(planning.boardTasks.map((t) => [t.id, t]));
  return barres.map((b) => ({
    ...b,
    critique: critiques.has(b.id),
    predecesseurs: parId.get(b.id)?.incomingDeps ?? [],
    successeurs: (b.successeurs ?? []).map((s) => ({ ...s, successeurNom: parId.get(s.successorId)?.nom ?? null })),
  }));
}

/** Chemin critique dans l'ordre des barres : [{id, nom}]. */
export function cheminCritique(planning: PlanningCalcule): { id: string; nom: string }[] {
  const critiques = new Set(planning.criticalIds);
  return planning.boardTasks.filter((t) => critiques.has(t.id)).map((t) => ({ id: t.id, nom: t.nom }));
}

/** Gantt résumé pour le dossier du projet : barres (dates, durée, avancement, critique), chemin critique, surcharges. */
export function resumeGantt(planning: PlanningCalcule, maxBarres = 40) {
  const critiques = new Set(planning.criticalIds);
  const barres = planning.boardTasks.map((t) => ({
    id: t.id,
    nom: court(t.nom, 80) ?? "",
    debut: jour(t.dateDebut),
    fin: jour(t.dateFin),
    dureeJours: t.dureeJours,
    progression: t.progression,
    ...(t.isMilestone ? { jalon: true } : {}),
    ...(critiques.has(t.id) ? { critique: true } : {}),
    ...(t.incomingDeps.length ? { apres: t.incomingDeps.map((d) => d.predecessorId) } : {}),
  }));
  const debuts = barres.map((b) => b.debut).sort();
  const fins = barres.map((b) => b.fin).sort();
  const poids = planning.boardTasks.reduce((s, t) => s + Math.max(1, t.dureeJours), 0);
  const avancement = poids ? Math.round(planning.boardTasks.reduce((s, t) => s + t.progression * Math.max(1, t.dureeJours), 0) / poids) : null;
  return {
    debut: debuts[0] ?? null,
    fin: fins[fins.length - 1] ?? null,
    avancementPct: avancement,
    barres: plafonner(barres, maxBarres),
    cheminCritique: plafonner(cheminCritique(planning).map((t) => t.nom), 15),
    surcharges: plafonner(planning.overloads, 10),
  };
}

/** Champs d'une barre que schedule.updateTask (formulaire complet) relit et garde. */
export interface BarreExistante {
  nom: string;
  dateDebut: Date | string;
  dureeJours: number;
  isMilestone: boolean;
  couleur: string | null;
  assignedToUserId: string | null;
}

export const CLES_FORMULAIRE_BARRE = ["nom", "dateDebut", "dureeJours", "isMilestone", "couleur", "assignedToUserId"] as const;

/**
 * Fusion d'une modification partielle d'une barre avec la barre relue. Durée seule : la date de début est gardée et la
 * fin recalculée par l'action. Durée 0 sans `isMilestone` = jalon ; durée ≥ 1 sur un jalon sans `isMilestone` = barre.
 */
export function fusionnerBarre(t: BarreExistante, a: Record<string, unknown>): Record<string, unknown> {
  const fusion: Record<string, unknown> = {
    nom: t.nom,
    dateDebut: t.dateDebut,
    dureeJours: t.dureeJours || 1,
    isMilestone: t.isMilestone,
    couleur: t.couleur,
    assignedToUserId: t.assignedToUserId,
  };
  for (const k of CLES_FORMULAIRE_BARRE) if (a[k] !== undefined) fusion[k] = a[k];
  if (a.dureeJours !== undefined && a.isMilestone === undefined) {
    const d = Number(a.dureeJours);
    if (Number.isFinite(d)) fusion.isMilestone = d <= 0;
    if (Number.isFinite(d) && d <= 0) fusion.dureeJours = 0;
  }
  return fusion;
}

/** Une modification touche-t-elle au formulaire de la barre (schedule.updateTask) ? */
export const toucheFormulaire = (a: Record<string, unknown>) => CLES_FORMULAIRE_BARRE.some((k) => a[k] !== undefined);

/** Forme minimale du plan (lirePlanProjet, lib/projects/lecture.ts) utile au dossier du projet. */
export interface PlanPourDossier {
  demarrage: {
    dateSignature: string | null;
    dateDebutPrevue: string | null;
    dateFinPrevue: string | null;
    dateDebutStatut: string;
    joursOuvrables: number | null;
    depot: { montant: number | null; recuLe: string | null; dateLimite: string | null };
    courriel: { statut: string; le: string | null };
  } | null;
  achats: { id: string; description: string; quantite: number; unite: string | null; fournisseur: string | null; statut: string; dateCommandeAuPlusTard: string | null; enRetard: boolean; montantEstime: number | null }[];
  totauxAchats: Record<string, number>;
  todos: { id: string; titre: string; echeance: string | null; statut: string; priorite: string; assigne: string | null }[];
}

const ORDRE_STATUT_TODO: Record<string, number> = { EN_COURS: 0, A_FAIRE: 1, FAIT: 2 };

/** Plan résumé : démarrage, à-faire (ouverts d'abord) et liste d'achat (hors annulés), plafonnés, sans textes longs. */
export function resumePlan(plan: PlanPourDossier, max = { aFaire: 25, achats: 30 }) {
  const d = plan.demarrage;
  const todos = [...plan.todos]
    .sort((a, b) => (ORDRE_STATUT_TODO[a.statut] ?? 3) - (ORDRE_STATUT_TODO[b.statut] ?? 3))
    .map((t) => ({ id: t.id, titre: court(t.titre, 100), echeance: t.echeance, statut: t.statut, priorite: t.priorite, assigne: t.assigne }));
  const achats = plan.achats
    .filter((a) => a.statut !== "ANNULE")
    .map((a) => ({ id: a.id, description: court(a.description, 80), quantite: a.quantite, unite: a.unite, fournisseur: a.fournisseur, statut: a.statut, commanderAuPlusTard: a.dateCommandeAuPlusTard, ...(a.enRetard ? { enRetard: true } : {}) }));
  return {
    demarrage: d
      ? { signature: d.dateSignature, debutPrevu: d.dateDebutPrevue, finPrevue: d.dateFinPrevue, statutDate: d.dateDebutStatut, joursOuvrables: d.joursOuvrables, depot: d.depot, courrielConfirmation: d.courriel.statut }
      : null,
    aFaire: { ouverts: todos.filter((t) => t.statut !== "FAIT").length, ...plafonner(todos, max.aFaire) },
    achats: { totaux: plan.totauxAchats, ...plafonner(achats, max.achats) },
  };
}
