/**
 * « Ajout au projet <nom> / Nouveau projet » à la génération d'une soumission — lecture et écriture.
 * Règles pures : ajout-projet-regles.ts. Module SANS "use server" (appelé par l'estimateur, le connecteur et la signature).
 *
 * Le choix n'est PAS écrit dans `Quote.projectId` à la génération (une soumission rangée dans un projet ne reçoit plus
 * ses relances) : il est gardé dans le réglage `ajout-projet:<quoteId>` et appliqué à la signature (apresSignature) :
 * la soumission prend alors ce projectId, et le chemin d'ajout existant fait le reste (DEJA_GENERE → ajouterSoumissionAuPlan).
 */
import { prismaOrg } from "@/lib/organisation/db";
import { existeDansOrg } from "@/lib/organisation/exiger";
import { reglagesOrg } from "@/lib/reglages";
import { journal } from "@/lib/journal";
import {
  STATUTS_PROJET_ACTIFS, avisProjetActif, avisProjetFerme, cleChoixProjet, clientDuDossier, decisionALaSignature, projetsProposables, refusProjetChoisi,
  type ProjetDuClient, type ProjetProposable,
} from "./ajout-projet-regles";

const CHAMPS_PROJET = { id: true, name: true, status: true, clientId: true, archivedAt: true } as const;

/** Client du dossier d'une estimation (sa fiche, sinon celle reliée à son lead ; jamais devinée). */
export async function clientDeLEstimation(e: { clientId: string | null; leadId: string | null }): Promise<string | null> {
  if (e.clientId) return e.clientId;
  if (!e.leadId) return null;
  const { db } = await prismaOrg();
  const lead = await db.lead.findUnique({ where: { id: e.leadId }, select: { clientId: true } });
  return clientDuDossier(null, lead?.clientId ?? null);
}

/** Projets ACTIFS du client, à proposer (décision 1). */
export async function projetsProposablesPour(clientId: string | null): Promise<ProjetProposable[]> {
  if (!clientId) return [];
  const { db } = await prismaOrg();
  const projets = await db.project.findMany({
    where: { clientId, status: { in: [...STATUTS_PROJET_ACTIFS] }, archivedAt: null },
    select: CHAMPS_PROJET,
    orderBy: { updatedAt: "desc" },
    take: 30,
  });
  return projetsProposables(projets as ProjetDuClient[], clientId);
}

/**
 * Vérifie le projet choisi AVANT toute écriture : il existe dans l'organisation (audit 2e organisation), il est au
 * client de la soumission et il est actif. Message de refus, ou null.
 */
export async function verifierProjetChoisi(projetId: string, clientId: string | null): Promise<{ ok: true; projet: ProjetProposable } | { ok: false; error: string }> {
  const { db } = await prismaOrg();
  if (!(await existeDansOrg(db, "project", projetId))) return { ok: false, error: refusProjetChoisi(null, clientId) ?? "Projet introuvable." };
  const projet = (await db.project.findUnique({ where: { id: projetId }, select: CHAMPS_PROJET })) as ProjetDuClient | null;
  const refus = refusProjetChoisi(projet, clientId);
  if (refus || !projet) return { ok: false, error: refus ?? "Projet introuvable." };
  return { ok: true, projet: { id: projet.id, nom: projet.name, statut: projet.status } };
}

/** Avis « ce client a déjà un projet actif » quand aucun choix explicite n'est fait (null = rien à dire). */
export async function avisSansChoix(clientId: string | null): Promise<string | null> {
  return avisProjetActif(await projetsProposablesPour(clientId));
}

/** Garde le choix pour la signature. */
export async function memoriserChoixProjet(quoteId: string, projetId: string): Promise<void> {
  await (await reglagesOrg()).ecrire(cleChoixProjet(quoteId), projetId);
}

/** Projet choisi pour une soumission (null = aucun). */
export async function choixProjetDe(quoteId: string): Promise<string | null> {
  return (await (await reglagesOrg()).lire(cleChoixProjet(quoteId))) || null;
}

/**
 * À la signature, AVANT le démarrage du projet : applique le choix fait à la génération.
 *  - projet actif : la soumission y est rattachée (`ajout: true` → pas de nouveau dépôt ni de courriel de confirmation) ;
 *  - projet fermé (terminé, annulé, archivé, fusionné, autre client) : rien n'est rattaché, le démarrage ouvre un
 *    NOUVEAU projet, et l'admin est avisé (texto + cloche ; jamais le client) ;
 *  - aucun choix, ou soumission déjà rattachée à un autre projet entre-temps : rien ne change.
 */
export async function appliquerChoixALaSignature(quoteId: string, numero: string): Promise<{ ajout: boolean; projectId: string | null }> {
  const choix = await choixProjetDe(quoteId);
  if (!choix) return { ajout: false, projectId: null };
  const { db } = await prismaOrg();
  const q = await db.quote.findUnique({ where: { id: quoteId }, select: { projectId: true, clientId: true, lead: { select: { clientId: true } } } });
  if (!q) return { ajout: false, projectId: null };
  const clientId = clientDuDossier(q.clientId, q.lead?.clientId ?? null);
  const projet = (await existeDansOrg(db, "project", choix))
    ? ((await db.project.findUnique({ where: { id: choix }, select: CHAMPS_PROJET })) as ProjetDuClient | null)
    : null;
  const d = decisionALaSignature({ choix, quoteProjectId: q.projectId, clientId, projet });
  if (d.type === "SANS_CHOIX") return { ajout: false, projectId: null };
  if (d.type === "PROJET_FERME") {
    journal.warn(`[ajout-projet] ${numero} : projet choisi ${d.projectId} fermé (${d.raison}) → nouveau projet`);
    const { texterAdmin, lienCrm } = await import("@/lib/notify-admin");
    await texterAdmin(`${avisProjetFerme(numero, d)} ${lienCrm(`/devis/${quoteId}`)}`, { cle: `ajout-projet-ferme:${quoteId}` });
    return { ajout: false, projectId: null };
  }
  if (!q.projectId) {
    await db.quote.updateMany({ where: { id: quoteId, projectId: null }, data: { projectId: d.projectId, ...(q.clientId ? {} : { clientId }) } });
  }
  journal.info(`[ajout-projet] ${numero} : rattachée au projet choisi ${d.projectId} à la signature`);
  return { ajout: true, projectId: d.projectId };
}
