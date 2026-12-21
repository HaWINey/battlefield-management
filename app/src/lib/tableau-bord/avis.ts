/**
 * Ménage des AVIS (tâches créées par le système : texto reçu, RDV confirmé, réponse à traiter…) — 2026-12-02.
 * Avant : ~140 avis jamais fermés noyaient la liste « À faire ». Maintenant un passage par heure (worker /poll) ferme :
 *   - les avis d'un lead qui a changé d'étape depuis (ou qui est gagné / perdu / fini) ;
 *   - les avis informatifs de plus de 3 jours ; les autres de plus de 7 jours (sauf échéance future).
 * Jamais les rappels 📞 (gérés par lib/leads/etapes.ts) ni les tâches à origine (démarrage, signature) ni celles d'un humain.
 * Fermer = statut FAIT + origine AVIS_FERME : `rouvrirAvisFermes` défait le ménage.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { reglagesDe } from "@/lib/reglages";
import { journal } from "@/lib/journal";
import { avisAFermer, ORIGINE_AVIS_FERME } from "./regles";

const ETAPES_FERMEES = new Set(["GAGNE", "PERDU", "FINI"]);

/** Avis encore ouverts (créés par le système, sans origine). */
export const FILTRE_AVIS = { createdById: null, origine: null, statut: { not: "FAIT" as const } };

/** Ferme les avis devenus inutiles. Une fois par heure par organisation (sauf `forcer`). Renvoie le nombre fermé. */
export async function menageAvis(orgId: string, maintenant = new Date(), forcer = false): Promise<number> {
  if (!forcer) {
    const r = reglagesDe(orgId);
    const heure = maintenant.toISOString().slice(0, 13);
    if ((await r.lire("avis:menage")) === heure) return 0;
    await r.ecrire("avis:menage", heure);
  }
  const { db } = await prismaOrg();
  const ouverts = await db.todo.findMany({
    where: FILTRE_AVIS,
    select: { id: true, titre: true, createdAt: true, echeance: true, leadId: true, lead: { select: { stage: true } } },
  });
  if (!ouverts.length) return 0;
  const leadIds = [...new Set(ouverts.map((t) => t.leadId).filter((x): x is string => !!x))];
  const changements = leadIds.length
    ? await db.leadEtapeChangement.groupBy({ by: ["leadId"], where: { leadId: { in: leadIds }, de: { not: null } }, _max: { le: true } })
    : [];
  const dernierChangement = new Map(changements.map((c) => [c.leadId, c._max.le]));

  const aFermer: string[] = [];
  for (const t of ouverts) {
    const chg = t.leadId ? dernierChangement.get(t.leadId) : null;
    const leadAvance = !!t.lead && (ETAPES_FERMEES.has(t.lead.stage) || (!!chg && chg > t.createdAt));
    if (avisAFermer({ titre: t.titre, createdAt: t.createdAt, echeance: t.echeance, leadAvance }, maintenant)) aFermer.push(t.id);
  }
  if (!aFermer.length) return 0;
  await db.todo.updateMany({ where: { id: { in: aFermer } }, data: { statut: "FAIT", origine: ORIGINE_AVIS_FERME } });
  journal.info(`[avis] ménage : ${aFermer.length} avis fermé(s)`, { ids: aFermer.slice(0, 200) });
  return aFermer.length;
}

/** Retour arrière du ménage : rouvre les avis fermés par lui (tous, ou depuis une date). */
export async function rouvrirAvisFermes(depuis?: Date): Promise<number> {
  const { db } = await prismaOrg();
  const r = await db.todo.updateMany({
    where: { origine: ORIGINE_AVIS_FERME, ...(depuis ? { updatedAt: { gte: depuis } } : {}) },
    data: { statut: "A_FAIRE", origine: null },
  });
  return r.count;
}
