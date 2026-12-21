/**
 * Projet SANS plan de démarrage (converti d'un lead, entente verbale) dont on change la date de début : tout ce qui
 * n'est pas fait glisse du même nombre de jours ouvrables — tâches du Gantt, liste d'achat à acheter, équipement à
 * réserver / réservé, tâches à faire datées. Sans ça, la planification et l'avis de la veille au client restaient à
 * l'ancienne date (Robert Essai, 2026-11-30). Avec un plan : lib/projects/regenerer.ts (changerDateDebut).
 * N'avise personne.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { versDate, versJour, type Jour } from "./calendrier";
import { calendrierOrg } from "./start";

export interface ResultatGlissement {
  decalageJoursOuvrables: number;
  /** Dernier jour des tâches après le glissement (null : aucune tâche). */
  fin: Jour | null;
  taches: number;
  achats: number;
  equipements: number;
  todos: number;
}

const midi = (j: Jour) => new Date(`${j}T12:00:00.000Z`);

export async function glisserSansPlan(projectId: string, ancienDebut: Jour, nouveauDebut: Jour, o: { userId?: string | null } = {}): Promise<ResultatGlissement> {
  const { db, orgId } = await prismaOrg();
  const { cal } = await calendrierOrg(db);
  const delta = cal.ecart(cal.prochain(ancienDebut), cal.prochain(nouveauDebut));
  const glisser = (d: Date): Jour => cal.decaler(cal.prochain(versJour(d)), delta);
  return db.$transaction(
    async (tx) => {
      const toutes = await tx.scheduleTask.findMany({ where: { projectId }, select: { id: true, dateDebut: true, dateFin: true, isMilestone: true, termineeLe: true, progression: true } });
      let fin: Jour | null = null;
      let taches = 0;
      for (const t of toutes) {
        let finT = versJour(t.dateFin);
        if (delta !== 0 && !t.termineeLe && t.progression < 100) {
          const debutT = glisser(t.dateDebut);
          // Durée en jours ouvrables gardée telle quelle.
          const duree = t.isMilestone ? 1 : Math.max(1, cal.compter(cal.prochain(versJour(t.dateDebut)), versJour(t.dateFin)));
          finT = cal.jourN(debutT, duree);
          await tx.scheduleTask.update({ where: { id: t.id }, data: { dateDebut: versDate(debutT), dateFin: versDate(finT) } });
          taches++;
        }
        if (!fin || finT > fin) fin = finT;
      }
      if (delta === 0) return { decalageJoursOuvrables: 0, fin, taches: 0, achats: 0, equipements: 0, todos: 0 };

      const achats = await tx.shoppingItem.findMany({ where: { projectId, statut: "A_ACHETER", dateRequise: { not: null } }, select: { id: true, dateRequise: true, dateCommandeAuPlusTard: true } });
      for (const a of achats) {
        await tx.shoppingItem.update({ where: { id: a.id }, data: { dateRequise: versDate(glisser(a.dateRequise!)), ...(a.dateCommandeAuPlusTard ? { dateCommandeAuPlusTard: versDate(glisser(a.dateCommandeAuPlusTard)) } : {}) } });
      }
      const eqs = await tx.projectEquipmentNeed.findMany({ where: { projectId, statut: { in: ["A_RESERVER", "RESERVE"] } }, select: { id: true, debut: true, fin: true } });
      for (const e of eqs) {
        await tx.projectEquipmentNeed.update({ where: { id: e.id }, data: { debut: versDate(glisser(e.debut)), fin: versDate(glisser(e.fin)) } });
      }
      const todos = await tx.todo.findMany({ where: { projectId, statut: { not: "FAIT" }, echeance: { not: null } }, select: { id: true, echeance: true } });
      for (const t of todos) {
        await tx.todo.update({ where: { id: t.id }, data: { echeance: midi(glisser(t.echeance!)) } });
      }
      const morceaux = [taches ? `${taches} tâche(s)` : "", achats.length ? `${achats.length} achat(s)` : "", eqs.length ? `${eqs.length} équipement(s)` : "", todos.length ? `${todos.length} à-faire` : ""].filter(Boolean);
      if (morceaux.length) {
        await tx.activity.create({ data: { organizationId: orgId, type: "AUTRE", contenu: `Date de début déplacée de ${delta > 0 ? "+" : ""}${delta} jour(s) ouvrable(s) : ${morceaux.join(", ")} déplacé(s) avec elle${fin ? ` (fin prévue ${fin})` : ""}.`, projectId, userId: o.userId ?? null } });
      }
      return { decalageJoursOuvrables: delta, fin, taches, achats: achats.length, equipements: eqs.length, todos: todos.length };
    },
    { timeout: 60_000, maxWait: 15_000 },
  );
}
