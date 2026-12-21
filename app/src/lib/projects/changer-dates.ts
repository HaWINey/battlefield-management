/**
 * L2B-10 — UN SEUL « changer la date » de projet, appelé par le formulaire du projet (updateProject), la liste des
 * projets (projets.changerDates) et l'onglet Démarrage (demarrage-projet.changerDate). Même résultat partout :
 *  - projet TERMINÉ ou ANNULÉ : les dates sont écrites telles quelles, rien ne glisse ;
 *  - avec un plan de démarrage : la date de début fait glisser tout le plan (lib/projects/regenerer.ts,
 *    changerDateDebut) et la fin est celle du plan ;
 *  - sans plan : si le début change, les tâches, achats, équipement et à-faire non faits glissent
 *    (lib/projects/glisser-sans-plan.ts) ; la fin suit les travaux sauf si elle est fournie ;
 *  - `aviserClient` : demande d'approbation de l'avis au client (rien ne part d'ici), seulement avec un plan.
 * L'échec du glissement n'est plus seulement journalisé : il est renvoyé à l'appelant.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit, type AuditUser } from "@/lib/audit";
import { versDate, versJour, type Jour } from "./calendrier";

export interface OptionsDates {
  /** Nouveau début (AAAA-MM-JJ) ; null = retirer la date de début. */
  debut: Jour | null;
  /** Fin (AAAA-MM-JJ) ; null = retirer ; absente (undefined) = la fin suit les travaux. */
  fin?: Jour | null;
  /** Avis au client : demande d'approbation (plan de démarrage seulement). */
  aviserClient?: boolean;
}

export interface ResultatDates {
  ok: true;
  dateDebut: Jour | null;
  dateFin: Jour | null;
  /** Le plan de démarrage a été déplacé (sinon : glissement sans plan, ou dates écrites seulement). */
  avecPlan: boolean;
  decalageJoursOuvrables: number;
  taches: number;
  achats: number;
  equipements: number;
  todos: number;
  alertes: string[];
  /** Phrase courte pour un toast : « 12 tâche(s), 3 achat(s) déplacé(s) ». */
  resume: string;
  /** Identifiant de la demande d'approbation de l'avis au client (null : pas d'avis). */
  approbation: string | null;
}

const JOUR = /^\d{4}-\d{2}-\d{2}$/;
const valide = (j: Jour | null | undefined) => j == null || (JOUR.test(j) && !Number.isNaN(versDate(j).getTime()));

/** Statuts où le plan suit la date : tant que le projet n'est ni terminé ni annulé. */
export const glisseAvecDate = (statut: string) => statut !== "TERMINE" && statut !== "ANNULE";

/** « 12 tâche(s), 3 achat(s) déplacé(s) » (vide : « Dates changées »). */
export function resumeGlissement(n: { taches: number; achats: number; equipements: number; todos: number }): string {
  const morceaux = [
    n.taches ? `${n.taches} tâche(s)` : "",
    n.achats ? `${n.achats} achat(s)` : "",
    n.equipements ? `${n.equipements} équipement(s)` : "",
    n.todos ? `${n.todos} à-faire` : "",
  ].filter(Boolean);
  return morceaux.length ? `Dates changées : ${morceaux.join(", ")} déplacé(s).` : "Dates changées.";
}

export async function changerDatesProjet(
  projectId: string,
  o: OptionsDates,
  par: AuditUser,
): Promise<ResultatDates | { ok: false; error: string }> {
  const { debut } = o;
  const fin = o.fin;
  if (!valide(debut) || !valide(fin)) return { ok: false, error: "Date invalide (AAAA-MM-JJ attendu)." };
  if (debut && fin && fin < debut) return { ok: false, error: "La fin est avant le début." };

  const { db } = await prismaOrg();
  const p = await db.project.findUnique({ where: { id: projectId }, select: { dateDebut: true, dateFin: true, status: true } });
  if (!p) return { ok: false, error: "Projet introuvable." };
  const ancienDebut = p.dateDebut ? versJour(p.dateDebut) : null;
  const ancienneFin = p.dateFin ? versJour(p.dateFin) : null;
  const debutChange = debut !== ancienDebut;
  const glisse = glisseAvecDate(p.status);
  const plan = debut && glisse ? await db.projectStart.findUnique({ where: { projectId }, select: { dateDebutPrevue: true } }) : null;
  const alertes: string[] = [];
  const zero = { decalageJoursOuvrables: 0, taches: 0, achats: 0, equipements: 0, todos: 0 };

  let r: Omit<ResultatDates, "resume" | "approbation">;
  // 1) Avec un plan : le début fait glisser tout le plan ; la fin est celle du plan. (Début inchangé et fin seule
  //    fournie : la fin est écrite plus bas, sans toucher au plan.)
  if (debut && plan?.dateDebutPrevue && (debutChange || fin === undefined)) {
    const { changerDateDebut } = await import("./regenerer");
    const g = await changerDateDebut(projectId, debut, { userId: par.id });
    if (!g.ok) return g;
    if (fin && fin !== g.dateFin) alertes.push(`La fin suit le plan (${g.dateFin}) : la fin demandée (${fin}) n'est pas reprise.`);
    r = { ok: true, dateDebut: g.dateDebut, dateFin: g.dateFin, avecPlan: true, decalageJoursOuvrables: g.decalageJoursOuvrables, taches: g.taches, achats: g.achats, equipements: g.equipements, todos: g.todos, alertes: [...g.alertes, ...alertes] };
  } else if (debut && ancienDebut && debutChange && glisse) {
    // 2) Sans plan : ce qui n'est pas fait glisse ; la fin suit les travaux si elle n'est pas fournie.
    const { glisserSansPlan } = await import("./glisser-sans-plan");
    const g = await glisserSansPlan(projectId, ancienDebut, debut, { userId: par.id });
    const finEcrite = fin !== undefined ? fin : g.fin ?? ancienneFin;
    await db.project.update({ where: { id: projectId }, data: { dateDebut: versDate(debut), dateFin: finEcrite ? versDate(finEcrite) : null } });
    r = { ok: true, dateDebut: debut, dateFin: finEcrite, avecPlan: false, decalageJoursOuvrables: g.decalageJoursOuvrables, taches: g.taches, achats: g.achats, equipements: g.equipements, todos: g.todos, alertes };
  } else {
    // 3) Dates écrites seulement (pas de début avant, début retiré, projet terminé / annulé, ou fin seule).
    const finEcrite = fin !== undefined ? fin : debut ? ancienneFin : null;
    await db.project.update({ where: { id: projectId }, data: { dateDebut: debut ? versDate(debut) : null, dateFin: finEcrite ? versDate(finEcrite) : null } });
    if (debut && debutChange && !glisse) alertes.push("Projet terminé ou annulé : seules les dates du projet changent, rien ne glisse.");
    r = { ok: true, dateDebut: debut, dateFin: finEcrite, avecPlan: false, ...zero, alertes };
  }

  let approbation: string | null = null;
  if (o.aviserClient) {
    if (r.avecPlan) {
      const { demanderEnvoi } = await import("./envoi-confirmation");
      approbation = (await demanderEnvoi(projectId, "date", { userId: par.id, nom: par.name ?? par.email ?? "CRM" })).action_id;
    } else {
      r.alertes.push("Avis au client : possible seulement pour un projet qui a un plan de démarrage (rien n'est demandé).");
    }
  }
  const resume = resumeGlissement(r);
  await recordAudit({
    entityType: "PROJECT",
    entityId: projectId,
    action: "UPDATE",
    user: par,
    summary: `Dates : ${ancienDebut ?? "—"} → ${ancienneFin ?? "—"} devient ${r.dateDebut ?? "—"} → ${r.dateFin ?? "—"}${r.avecPlan ? ` (plan déplacé de ${r.decalageJoursOuvrables} j ouvrable(s))` : ""}. ${resume}`,
  });
  return { ...r, resume, approbation };
}
