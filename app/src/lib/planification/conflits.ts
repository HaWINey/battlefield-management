/**
 * CONFLITS DE RESSOURCES (L2A-20) : une personne, une équipe ou une machine affectée au même moment à deux tâches de
 * PROJETS DIFFÉRENTS, ou une personne qui a une tâche pendant un congé / une indisponibilité (agenda d'équipe, types
 * « bloquants »). Lecture seule : un signal, jamais un blocage. `detecterConflits` est PURE (conflits.test.ts).
 * Les surcharges à l'intérieur d'UN projet restent celles du Gantt (lib/schedule-data.ts, detectOverloads).
 * Jours civils « AAAA-MM-JJ » (tâches : minuit UTC ; agenda : jour de Québec), bornes incluses.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { chargerEvenementsAgenda } from "@/lib/agenda/serveur";
import { typeAgenda } from "@/lib/agenda/types";
import { jourQuebec, type Jour } from "@/lib/projects/calendrier";

export interface RefTache {
  tacheId: string;
  tache: string;
  projectId: string;
  projet: string;
}

/** Affectation d'une ressource à une tâche. `cle` : `usr:<userId>` pour une personne qui a un compte, sinon `res:<id>`. */
export interface AffectationPlage extends RefTache {
  cle: string;
  ressource: string;
  du: Jour;
  au: Jour;
}

/** Indisponibilité d'une personne (`cle` = `usr:<userId>`). */
export interface IndispoPlage {
  cle: string;
  titre: string;
  du: Jour;
  au: Jour;
}

export interface ConflitRessource {
  genre: "PROJETS" | "INDISPONIBLE";
  cle: string;
  ressource: string;
  /** Jours où les deux se chevauchent. */
  du: Jour;
  au: Jour;
  tache: RefTache;
  /** PROJETS : la tâche de l'autre projet. */
  autre: RefTache | null;
  /** INDISPONIBLE : le titre de l'événement d'agenda. */
  indispo: string | null;
  texte: string;
}

const ref = (a: RefTache): RefTache => ({ tacheId: a.tacheId, tache: a.tache, projectId: a.projectId, projet: a.projet });
const max = (a: Jour, b: Jour) => (a > b ? a : b);
const min = (a: Jour, b: Jour) => (a < b ? a : b);

/** Fonction PURE : conflits entre projets (même ressource, plages qui se chevauchent) et avec les indisponibilités. */
export function detecterConflits(affectations: AffectationPlage[], indispos: IndispoPlage[] = []): ConflitRessource[] {
  // Une même tâche vue deux fois pour la même ressource (assignée + affectée) ne compte qu'une fois.
  const uniques = [...new Map(affectations.map((a) => [`${a.cle}|${a.tacheId}`, a])).values()];
  const parCle = new Map<string, AffectationPlage[]>();
  for (const a of uniques) parCle.set(a.cle, [...(parCle.get(a.cle) ?? []), a]);
  const out: ConflitRessource[] = [];
  for (const [cle, liste] of parCle) {
    liste.sort((x, y) => x.du.localeCompare(y.du) || x.tacheId.localeCompare(y.tacheId));
    for (let i = 0; i < liste.length; i++) {
      for (let j = i + 1; j < liste.length; j++) {
        const a = liste[i];
        const b = liste[j];
        if (a.projectId === b.projectId || a.du > b.au || b.du > a.au) continue;
        out.push({
          genre: "PROJETS", cle, ressource: a.ressource, du: max(a.du, b.du), au: min(a.au, b.au), tache: ref(a), autre: ref(b), indispo: null,
          texte: `${a.ressource} : « ${a.tache} » (${a.projet}) et « ${b.tache} » (${b.projet}) en même temps`,
        });
      }
    }
    for (const a of liste) {
      for (const ind of indispos) {
        if (ind.cle !== cle || a.du > ind.au || ind.du > a.au) continue;
        out.push({
          genre: "INDISPONIBLE", cle, ressource: a.ressource, du: max(a.du, ind.du), au: min(a.au, ind.au), tache: ref(a), autre: null, indispo: ind.titre,
          texte: `${a.ressource} : « ${a.tache} » (${a.projet}) pendant « ${ind.titre} »`,
        });
      }
    }
  }
  return out.sort((x, y) => x.du.localeCompare(y.du) || x.ressource.localeCompare(y.ressource, "fr"));
}

const jourUtc = (d: Date): Jour => d.toISOString().slice(0, 10);

/** Indisponibilités (événements d'agenda de types bloquants) de chaque personne sur la période, par userId. */
export async function indisposParUtilisateur(debut: Date, fin: Date): Promise<Map<string, IndispoPlage[]>> {
  const evts = await chargerEvenementsAgenda(debut, fin);
  const res = new Map<string, IndispoPlage[]>();
  for (const e of evts) {
    if (!typeAgenda(e.type).bloque) continue;
    // Privé ou bureau seulement : ni titre ni détail ici (même règle que les occupations).
    const titre = e.visibilite === "EQUIPE" ? e.titre : "Occupé";
    for (const uid of e.participantIds) {
      for (const o of e.occurrences) {
        const plage = { cle: `usr:${uid}`, titre, du: jourQuebec(o.debut), au: jourQuebec(new Date(Math.max(o.debut.getTime(), o.fin.getTime() - 1))) };
        res.set(uid, [...(res.get(uid) ?? []), plage]);
      }
    }
  }
  return res;
}

/**
 * Tous les conflits de ressources de l'entreprise sur [debut, fin] : tâches non terminées des projets planifiés ou en
 * cours, personnes (compte assigné ou fiche d'employé), équipes et équipements, plus les indisponibilités d'agenda.
 */
export async function conflitsRessources(debut: Date, fin: Date): Promise<ConflitRessource[]> {
  const { db } = await prismaOrg();
  const du = jourQuebec(debut);
  const au = jourQuebec(fin);
  const taches = await db.scheduleTask.findMany({
    where: {
      isMilestone: false,
      termineeLe: null,
      dateDebut: { lte: new Date(`${au}T00:00:00.000Z`) },
      dateFin: { gte: new Date(`${du}T00:00:00.000Z`) },
      project: { status: { in: ["PLANIFIE", "EN_COURS"] }, archivedAt: null },
    },
    take: 2000,
    select: {
      id: true, nom: true, dateDebut: true, dateFin: true,
      project: { select: { id: true, name: true } },
      assignedToUser: { select: { id: true, name: true } },
      assignments: { select: { resource: { select: { id: true, nom: true, userId: true, actif: true } } } },
    },
  });
  const affectations: AffectationPlage[] = [];
  for (const t of taches) {
    const base = { tacheId: t.id, tache: t.nom, projectId: t.project.id, projet: t.project.name, du: jourUtc(t.dateDebut), au: jourUtc(t.dateFin) };
    if (t.assignedToUser) affectations.push({ ...base, cle: `usr:${t.assignedToUser.id}`, ressource: t.assignedToUser.name });
    for (const { resource: r } of t.assignments) {
      if (!r.actif) continue;
      affectations.push({ ...base, cle: r.userId ? `usr:${r.userId}` : `res:${r.id}`, ressource: r.nom });
    }
  }
  const parUser = await indisposParUtilisateur(debut, fin);
  return detecterConflits(affectations, [...parUser.values()].flat());
}
