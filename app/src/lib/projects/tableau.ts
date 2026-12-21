/**
 * Liste des projets : « où en est chaque chantier » — avancée, étape, prochaine action et alertes, DÉDUITES des données
 * (tâches du Gantt, plan de démarrage, liste d'achat, tâches administratives, factures), jamais saisies à la main.
 * `etatProjet` est PUR (testé) ; `etatsProjets` charge tout en une passe pour la liste et l'outil MCP.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { calendrierOrg } from "./start";
import { jourQuebec, versJour, type Jour } from "./calendrier";
import { jourEcheance } from "@/lib/jour-echeance";
import { revenusProjets } from "./revenu";
import { alertesConditionsProjets } from "./conditions-debut-serveur";
import { ignorerErreur } from "@/lib/journal";

export const ETAPES = ["A_PLANIFIER", "DEPOT_ATTENDU", "DATE_A_CONFIRMER", "MATERIEL_A_COMMANDER", "PRET", "EN_CHANTIER", "A_CLOTURER", "A_FACTURER", "A_ENCAISSER", "PAYE", "EN_PAUSE", "ANNULE"] as const;
export type Etape = (typeof ETAPES)[number];
export const LIBELLE_ETAPE: Record<Etape, string> = {
  A_PLANIFIER: "À planifier", DEPOT_ATTENDU: "Dépôt attendu", DATE_A_CONFIRMER: "Date à confirmer", MATERIEL_A_COMMANDER: "Matériel à commander", PRET: "Prêt à démarrer",
  EN_CHANTIER: "En chantier", A_CLOTURER: "À clôturer", A_FACTURER: "À facturer", A_ENCAISSER: "À encaisser", PAYE: "Payé", EN_PAUSE: "En pause", ANNULE: "Annulé",
};

export interface DonneesProjet {
  status: string;
  dateDebut: Jour | null;
  dateFin: Jour | null;
  paye: boolean;
  /** Tâches du Gantt (hors jalons). */
  taches: { progression: number; terminee: boolean; poids: number }[];
  /** Jours ouvrables du chantier écoulés / au total (null sans dates). */
  jour: { rendu: number; total: number } | null;
  depot: { montant: number; recu: boolean; limite: Jour | null } | null;
  dateAConfirmer: boolean;
  /** Articles encore à acheter : date de commande au plus tard. */
  achats: { commanderAvant: Jour | null }[];
  /** Tâches administratives ouvertes du projet. */
  todos: { titre: string; echeance: Jour | null }[];
  /** Total HT facturé et prix de vente (soumission acceptée + avenants) ; null = inconnu. */
  facture: number;
  vendu: number | null;
}

export interface EtatProjet {
  etape: Etape;
  libelle: string;
  /** Précision de l'étape : « jour 2 de 4 », « en retard de 3 j »… */
  detail: string | null;
  /** 0 à 100. */
  avancee: number;
  /**
   * D'où vient l'avancée : « taches » (tâches du Gantt, ou projet terminé) ou « dates » (repli : jours de chantier
   * écoulés, une estimation à afficher « ≈ … (d'après les dates) » et à ne JAMAIS utiliser pour une projection — L2B-13).
   */
  avanceeSource: "taches" | "dates";
  enRetard: boolean;
  prochaine: { texte: string; echeance: Jour | null; urgent: boolean } | null;
  alertes: string[];
}

const jours = (a: Jour, b: Jour) => Math.round((new Date(`${b}T00:00:00Z`).getTime() - new Date(`${a}T00:00:00Z`).getTime()) / 86_400_000);
const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;

/** Fonction PURE. `aujourdhui` : jour de Québec. */
export function etatProjet(d: DonneesProjet, aujourdhui: Jour): EtatProjet {
  const alertes: string[] = [];
  const actif = d.status !== "TERMINE" && d.status !== "ANNULE";
  const commence = !!d.dateDebut && d.dateDebut <= aujourdhui;

  // Avancée : tâches du Gantt pondérées par les heures prévues ; à défaut, les jours de chantier écoulés.
  const poids = d.taches.reduce((s, t) => s + t.poids, 0);
  const fait = d.taches.reduce((s, t) => s + t.poids * (t.terminee ? 100 : Math.max(0, Math.min(100, t.progression))), 0);
  let avancee = poids > 0 ? Math.round(fait / poids) : 0;
  let avanceeSource: EtatProjet["avanceeSource"] = "taches";
  if (d.status === "TERMINE") avancee = 100;
  else if (avancee === 0 && commence && d.jour && d.jour.total > 0) {
    avancee = Math.min(95, Math.round((d.jour.rendu / d.jour.total) * 100));
    avanceeSource = "dates";
  }

  const enRetard = actif && !!d.dateFin && d.dateFin < aujourdhui;
  if (enRetard) alertes.push(`En retard de ${pluriel(jours(d.dateFin!, aujourdhui), "jour")}`);
  const depotDu = actif && !!d.depot && !d.depot.recu;
  const depotEnRetard = depotDu && !!d.depot!.limite && d.depot!.limite < aujourdhui;
  if (depotEnRetard) alertes.push("Dépôt non reçu");
  const achatsEnRetard = actif ? d.achats.filter((a) => a.commanderAvant && a.commanderAvant < aujourdhui).length : 0;
  if (achatsEnRetard) alertes.push(`${pluriel(achatsEnRetard, "achat")} en retard`);
  const todosEnRetard = actif ? d.todos.filter((t) => t.echeance && t.echeance < aujourdhui).length : 0;
  if (todosEnRetard) alertes.push(`${pluriel(todosEnRetard, "tâche")} en retard`);
  const achatsProches = d.achats.filter((a) => a.commanderAvant && jours(aujourdhui, a.commanderAvant) <= 7).length;

  let etape: Etape;
  let detail: string | null = null;
  if (d.status === "ANNULE") etape = "ANNULE";
  else if (d.status === "EN_PAUSE") etape = "EN_PAUSE";
  else if (d.status === "TERMINE") {
    if (d.paye) etape = "PAYE";
    else if (d.facture > 0 && (d.vendu == null || d.facture >= d.vendu - 0.01)) etape = "A_ENCAISSER";
    else { etape = "A_FACTURER"; if (d.facture > 0) detail = "facturé en partie"; }
  } else if (commence || d.status === "EN_COURS") {
    if (avancee >= 100) etape = "A_CLOTURER";
    else {
      etape = "EN_CHANTIER";
      detail = enRetard ? `fin prévue dépassée de ${pluriel(jours(d.dateFin!, aujourdhui), "jour")}` : d.jour && d.jour.total > 0 ? `jour ${Math.max(1, Math.min(d.jour.rendu, d.jour.total))} de ${d.jour.total}` : null;
    }
  } else if (!d.dateDebut) etape = "A_PLANIFIER";
  else {
    const dans = jours(aujourdhui, d.dateDebut);
    detail = dans === 1 ? "début demain" : `début dans ${pluriel(dans, "jour")}`;
    if (depotDu) etape = "DEPOT_ATTENDU";
    else if (d.dateAConfirmer) etape = "DATE_A_CONFIRMER";
    else if (achatsEnRetard || achatsProches) etape = "MATERIEL_A_COMMANDER";
    else etape = "PRET";
  }

  // Prochaine action : la plus pressante (échéance la plus proche), sinon celle que l'étape impose.
  const candidates: { texte: string; echeance: Jour | null }[] = [];
  if (actif) {
    if (depotDu) candidates.push({ texte: "Recevoir le dépôt", echeance: d.depot!.limite });
    if (d.dateAConfirmer) candidates.push({ texte: "Confirmer la date de début avec le client", echeance: null });
    const achats = d.achats.filter((a) => a.commanderAvant).sort((a, b) => a.commanderAvant!.localeCompare(b.commanderAvant!));
    if (achats.length) candidates.push({ texte: `Commander le matériel (${pluriel(d.achats.length, "article")})`, echeance: achats[0].commanderAvant });
    const todo = d.todos.filter((t) => t.echeance && !/^Dépôt de |^Confirmer la date de début/.test(t.titre)).sort((a, b) => a.echeance!.localeCompare(b.echeance!))[0];
    if (todo) candidates.push({ texte: todo.titre, echeance: todo.echeance });
  }
  let prochaine: EtatProjet["prochaine"] = null;
  const datees = candidates.filter((c) => c.echeance).sort((a, b) => a.echeance!.localeCompare(b.echeance!));
  const choix = datees[0] ?? candidates[0];
  if (choix) prochaine = { ...choix, urgent: !!choix.echeance && choix.echeance <= aujourdhui };
  else if (etape === "A_PLANIFIER") prochaine = { texte: "Fixer la date de début", echeance: null, urgent: false };
  else if (etape === "A_CLOTURER") prochaine = { texte: "Clôturer : inspection finale, photos après, statut Terminé", echeance: null, urgent: false };
  else if (etape === "A_FACTURER") prochaine = { texte: "Facturer le client", echeance: null, urgent: true };
  else if (etape === "A_ENCAISSER") prochaine = { texte: "Encaisser le paiement", echeance: null, urgent: false };
  else if (etape === "PRET") prochaine = { texte: `Début des travaux le ${d.dateDebut}`, echeance: d.dateDebut, urgent: false };

  return { etape, libelle: LIBELLE_ETAPE[etape], detail, avancee, avanceeSource, enRetard, prochaine, alertes };
}

export interface LigneTableau extends EtatProjet {
  projectId: string;
  /** Prix de vente HT (factures ou soumission acceptée) et sa source ; coût prévu si un budget interne existe. */
  revenuHT: number;
  sourceRevenu: string;
  coutPrevu: number | null;
  margePrevue: number | null;
  /** Rien qui empêche une suppression définitive (aucune facture, heure pointée, facture fournisseur, dépense, soumission
   *  signée ou acceptée, avenant signé ou accepté, ni contrat signé — L1-07). */
  supprimable: boolean;
  raisonNonSupprimable: string | null;
}

/** État de plusieurs projets (une lecture par table). */
export async function etatsProjets(projectIds: string[], maintenant = new Date()): Promise<Map<string, LigneTableau>> {
  const out = new Map<string, LigneTableau>();
  if (!projectIds.length) return out;
  const { db } = await prismaOrg();
  const dans = { projectId: { in: projectIds } };
  // Engagement du client (L1-07) : une soumission ou un avenant signé (ou accepté à la main) ne se supprime pas avec le projet.
  const signeOuAccepte = { OR: [{ signedAt: { not: null } }, { status: "ACCEPTE" as const }] };
  const [projets, taches, starts, achats, todos, revenus, budgets, pointages, factures, bills, depenses, soumissionsSignees, avenantsSignes, contratsSignes, { cal }] = await Promise.all([
    db.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, status: true, dateDebut: true, dateFin: true, paye: true, budget: true } }),
    db.scheduleTask.findMany({ where: { ...dans, isMilestone: false }, select: { projectId: true, progression: true, termineeLe: true, heuresPrevues: true, dureeJours: true } }),
    db.projectStart.findMany({ where: dans, select: { projectId: true, acompteMontant: true, acompteRecuLe: true, dateDebutStatut: true, dateSignature: true } }),
    db.shoppingItem.findMany({ where: { ...dans, statut: "A_ACHETER" }, select: { projectId: true, dateCommandeAuPlusTard: true } }),
    db.todo.findMany({ where: { ...dans, statut: { not: "FAIT" } }, select: { projectId: true, titre: true, echeance: true } }),
    revenusProjets(projectIds),
    db.budgetItem.groupBy({ by: ["projectId"], where: dans, _count: { _all: true } }),
    db.timeClockEntry.groupBy({ by: ["projectId"], where: dans, _count: { _all: true } }),
    db.invoice.groupBy({ by: ["projectId"], where: dans, _count: { _all: true } }),
    db.bill.groupBy({ by: ["projectId"], where: dans, _count: { _all: true } }),
    db.expense.groupBy({ by: ["projectId"], where: dans, _count: { _all: true } }),
    db.quote.groupBy({ by: ["projectId"], where: { ...dans, ...signeOuAccepte }, _count: { _all: true } }),
    db.changeOrder.groupBy({ by: ["projectId"], where: { ...dans, ...signeOuAccepte }, _count: { _all: true } }),
    db.contratSigne.findMany({ where: { quote: { projectId: { in: projectIds } } }, select: { quote: { select: { projectId: true } } } }),
    calendrierOrg(db),
  ]);
  const aujourdhui = jourQuebec(maintenant);
  // L9-10 : conditions du début des travaux (Info-Excavation, permis…) manquantes ou échues = alerte (avertit seulement).
  const alertesConditions = await alertesConditionsProjets(
    projets.map((p) => ({ id: p.id, status: p.status, dateDebut: p.dateDebut ? versJour(p.dateDebut) : null, dateFin: p.dateFin ? versJour(p.dateFin) : null })),
    aujourdhui,
  ).catch((e: unknown) => { ignorerErreur("conditions-debut")(e); return new Map<string, string[]>(); });
  const compte = (g: { projectId: string | null; _count: { _all: number } }[], id: string) => g.find((x) => x.projectId === id)?._count._all ?? 0;
  for (const p of projets) {
    const debut = p.dateDebut ? versJour(p.dateDebut) : null;
    const fin = p.dateFin ? versJour(p.dateFin) : null;
    const ps = starts.find((s) => s.projectId === p.id);
    const rev = revenus.get(p.id);
    const total = debut && fin && fin >= debut ? cal.compter(debut, fin) : 0;
    const rendu = debut && debut <= aujourdhui ? cal.compter(debut, fin && fin < aujourdhui ? fin : aujourdhui) : 0;
    const etat = etatProjet({
      status: p.status, dateDebut: debut, dateFin: fin, paye: p.paye,
      taches: taches.filter((t) => t.projectId === p.id).map((t) => ({ progression: t.progression, terminee: !!t.termineeLe, poids: Number(t.heuresPrevues ?? 0) || Math.max(1, t.dureeJours) * 8 })),
      jour: total > 0 ? { rendu, total } : null,
      depot: ps?.acompteMontant != null ? { montant: Number(ps.acompteMontant), recu: !!ps.acompteRecuLe, limite: ps.dateSignature ? cal.decaler(cal.prochain(versJour(ps.dateSignature)), 3) : null } : null,
      dateAConfirmer: ps?.dateDebutStatut === "A_CONFIRMER",
      achats: achats.filter((a) => a.projectId === p.id).map((a) => ({ commanderAvant: a.dateCommandeAuPlusTard ? versJour(a.dateCommandeAuPlusTard) : null })),
      // Échéance saisie comme une date (minuit UTC) : son jour est celui de l'UTC, sinon elle « recule » d'un jour (L2B-02).
      todos: todos.filter((t) => t.projectId === p.id).map((t) => ({ titre: t.titre, echeance: t.echeance ? jourEcheance(t.echeance) : null })),
      facture: rev?.facture ?? 0, vendu: rev?.vendu ?? null,
    }, aujourdhui);
    const coutPrevu = compte(budgets, p.id) > 0 && p.budget != null ? Number(p.budget) : null;
    const revenuHT = rev?.montant ?? 0;
    const raisons = [compte(factures, p.id) && "des factures clients", compte(pointages, p.id) && "des heures pointées", compte(bills, p.id) && "des factures fournisseurs", compte(depenses, p.id) && "des dépenses",
      compte(soumissionsSignees, p.id) && "une soumission signée", compte(avenantsSignes, p.id) && "un avenant signé",
      contratsSignes.some((c) => c.quote.projectId === p.id) && "un contrat signé"].filter(Boolean) as string[];
    out.set(p.id, {
      projectId: p.id, ...etat, alertes: [...etat.alertes, ...(alertesConditions.get(p.id) ?? [])], revenuHT, sourceRevenu: rev?.libelle ?? "aucune soumission acceptée", coutPrevu,
      margePrevue: coutPrevu != null && revenuHT > 0 ? Math.round((revenuHT - coutPrevu) * 100) / 100 : null,
      supprimable: raisons.length === 0, raisonNonSupprimable: raisons.length ? `Ce projet a ${raisons.join(", ")} : archive-le au lieu de le supprimer.` : null,
    });
  }
  return out;
}
