/**
 * CHARGE DE L'ÉQUIPE (lot 9.1) : pour les 14 prochains jours, les chantiers de chaque personne (programme du jour de
 * lib/projects/programme.ts, un appel par jour), les CONFLITS (une personne sur 2 chantiers le même jour) et les jours
 * ouvrables SANS rien (pour l'équipe entière et par employé). `construireCharge` est PURE (charge.test.ts).
 * Congés et indisponibilités de l'agenda d'équipe (L2A-20) : un jour indisponible n'est pas « libre », et un chantier
 * ce jour-là est un conflit.
 * Jamais de prix ni de coût.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { jourQuebec, plusJours, type Calendrier, type Jour } from "./calendrier";
import { programmeDuJour, type DestinataireProgramme } from "./programme";
import { instantQuebec } from "@/lib/fuseau-quebec";

export interface CaseCharge {
  jour: Jour;
  chantiers: { projectId: string; projet: string }[];
  conflit: boolean;
  /** Congé / indisponibilité ce jour-là (titre de l'événement d'agenda), sinon null. */
  indispo: string | null;
}

export interface PersonneCharge {
  cle: string;
  nom: string;
  type: "EMPLOYE" | "SOUS_TRAITANT";
  cases: CaseCharge[];
  /** Jours ouvrables sans aucun chantier (employés seulement ; vide pour un sous-traitant). */
  joursLibres: Jour[];
  conflits: number;
}

export interface ChargeEquipe {
  jours: { jour: Jour; ouvrable: boolean; nbPersonnes: number }[];
  personnes: PersonneCharge[];
  conflits: { jour: Jour; cle: string; nom: string; projets: string[] }[];
  /** Jours ouvrables où personne n'a de chantier. */
  joursVides: Jour[];
}

/**
 * Fonction PURE. `employes` : employés actifs à montrer même sans chantier. `indispos` : par clé de personne, les jours
 * d'indisponibilité (jour → titre).
 */
export function construireCharge(
  jours: { jour: Jour; ouvrable: boolean }[],
  programmes: Map<Jour, Pick<DestinataireProgramme, "cle" | "nom" | "type" | "chantiers">[]>,
  employes: { cle: string; nom: string }[] = [],
  indispos: Map<string, Map<Jour, string>> = new Map(),
): ChargeEquipe {
  const personnes = new Map<string, { cle: string; nom: string; type: "EMPLOYE" | "SOUS_TRAITANT" }>();
  for (const e of employes) personnes.set(e.cle, { ...e, type: "EMPLOYE" });
  for (const [, ds] of programmes) for (const d of ds) if (!personnes.has(d.cle)) personnes.set(d.cle, { cle: d.cle, nom: d.nom, type: d.type });
  const conflits: ChargeEquipe["conflits"] = [];
  const liste: PersonneCharge[] = [...personnes.values()].map((p) => {
    const cases = jours.map(({ jour }) => {
      const d = (programmes.get(jour) ?? []).find((x) => x.cle === p.cle);
      const chantiers = [...new Map((d?.chantiers ?? []).map((c) => [c.projectId, { projectId: c.projectId, projet: c.projet }])).values()];
      const indispo = indispos.get(p.cle)?.get(jour) ?? null;
      const conflit = chantiers.length > 1 || (!!indispo && chantiers.length > 0);
      if (conflit) conflits.push({ jour, cle: p.cle, nom: p.nom, projets: [...chantiers.map((c) => c.projet), ...(indispo && chantiers.length ? [`${indispo} (indisponible)`] : [])] });
      return { jour, chantiers, conflit, indispo };
    });
    const joursLibres = p.type === "EMPLOYE" ? cases.filter((c, i) => jours[i].ouvrable && !c.chantiers.length && !c.indispo).map((c) => c.jour) : [];
    return { ...p, cases, joursLibres, conflits: cases.filter((c) => c.conflit).length };
  });
  liste.sort((a, b) => a.type.localeCompare(b.type) || a.nom.localeCompare(b.nom, "fr"));
  const jrs = jours.map(({ jour, ouvrable }) => ({ jour, ouvrable, nbPersonnes: liste.filter((p) => p.cases.find((c) => c.jour === jour)!.chantiers.length > 0).length }));
  return { jours: jrs, personnes: liste, conflits, joursVides: jrs.filter((j) => j.ouvrable && j.nbPersonnes === 0).map((j) => j.jour) };
}

/** Charge des `nbJours` prochains jours (aujourd'hui compris, heure de Québec). */
export async function chargeEquipe(o: { nbJours?: number; maintenant?: Date } = {}): Promise<ChargeEquipe> {
  const nb = Math.max(1, Math.min(31, Math.trunc(o.nbJours ?? 14)));
  const depart = jourQuebec(o.maintenant ?? new Date());
  const { db } = await prismaOrg();
  const { calendrierOrg } = await import("./start");
  const [{ cal }, employes] = await Promise.all([
    calendrierOrg(db),
    db.resource.findMany({ where: { type: "EMPLOYE", actif: true }, select: { id: true, nom: true, userId: true }, orderBy: { nom: "asc" }, take: 50 }),
  ]);
  const jours = joursDe(depart, nb, cal);
  const programmes = new Map<Jour, DestinataireProgramme[]>();
  for (const j of jours) programmes.set(j.jour, await programmeDuJour(j.jour));
  // Congés / indisponibilités (agenda d'équipe) des personnes qui ont un compte, rattachés à leur clé de la grille.
  const { indisposParUtilisateur } = await import("@/lib/planification/conflits");
  const parUser = await indisposParUtilisateur(versDebut(jours[0].jour), versDebut(plusJours(jours[jours.length - 1].jour, 1))).catch(() => new Map<string, { du: Jour; au: Jour; titre: string }[]>());
  const clesParUser = new Map<string, Set<string>>();
  const lier = (uid: string | null | undefined, cle: string) => { if (uid) clesParUser.set(uid, (clesParUser.get(uid) ?? new Set<string>()).add(cle)); };
  for (const e of employes) lier(e.userId, `emp:${e.id}`);
  for (const [, ds] of programmes) for (const d of ds) if (d.type === "EMPLOYE") lier(d.userId, d.cle);
  const indispos = new Map<string, Map<Jour, string>>();
  for (const [uid, plages] of parUser) {
    for (const cle of clesParUser.get(uid) ?? []) {
      const m = indispos.get(cle) ?? new Map<Jour, string>();
      for (const pl of plages) for (const { jour } of jours) if (jour >= pl.du && jour <= pl.au && !m.has(jour)) m.set(jour, pl.titre);
      indispos.set(cle, m);
    }
  }
  return construireCharge(jours, programmes, employes.map((e) => ({ cle: `emp:${e.id}`, nom: e.nom })), indispos);
}

/** Minuit à Québec du jour donné (début de période pour l'agenda). */
function versDebut(j: Jour): Date {
  const [a, m, d] = j.split("-").map(Number);
  return instantQuebec(a, m, d, 0, 0);
}

export function joursDe(depart: Jour, nb: number, cal: Calendrier): { jour: Jour; ouvrable: boolean }[] {
  return Array.from({ length: nb }, (_, i) => {
    const jour = plusJours(depart, i);
    return { jour, ouvrable: cal.ouvrable(jour) };
  });
}
