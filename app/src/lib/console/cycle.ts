import type { ScheduledJob, StatutOrganisation } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { journal } from "@/lib/journal";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { viderCacheAppartenance } from "@/lib/organisation/session";
import { viderCacheStatut } from "@/lib/organisation/statut";
import { demanderExport, ExportRefuse } from "@/lib/organisation/export";
import { purgerOrganisation, SuppressionRefusee, type BilanSuppression } from "@/lib/organisation/suppression";
import { formatDateTime } from "@/lib/utils";
import { journaliserPlateforme } from "./journal";

/**
 * Cycle de vie d'une entreprise depuis la console (module 13 R15/R17). Chaque opération : garde « jamais l'opératrice »
 * (ici, côté serveur, en plus de la console), PlatformAccessLog (immuable) ET journal de l'entreprise (AuditLog).
 *
 * - Suspendre (R15) : statut SUSPENDUE (le statut d'avant est gardé pour la réactivation). Effets : lib/organisation/statut.ts.
 * - Réactiver : un clic, retour au statut d'avant (ESSAI ou ACTIVE) ; annule une fermeture en cours (et sa suppression prévue).
 * - Fermer (R17) : export complet (job), statut FERMEE (= suspendue), suppression PLANIFIÉE à +30 jours (job
 *   ECHEANCE_SUPPRESSION, qui ne fait qu'aviser l'admin).
 * - Supprimer : SUPER_ADMIN, entreprise FERMEE depuis 30 jours, nom de l'entreprise retapé → purgerOrganisation.
 */

type Admin = { id: string; name?: string | null; email?: string | null };

export const DELAI_SUPPRESSION_MS = 30 * 86_400_000;

export class CycleRefuse extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CycleRefuse";
  }
}

const texte = (v: unknown, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");

async function entreprise(orgId: string) {
  if (!orgId || orgId === ORG_OPERATEUR_ID) throw new CycleRefuse("L'organisation opératrice ne peut jamais être suspendue, fermée ni supprimée.");
  const o = await prisma.organization.findUnique({
    where: { id: orgId },
    select: { id: true, nom: true, estOperateur: true, statut: true, statutAvantSuspension: true, suppressionPrevueLe: true },
  });
  if (!o) throw new CycleRefuse("Entreprise introuvable.");
  if (o.estOperateur) throw new CycleRefuse("L'organisation opératrice ne peut jamais être suspendue, fermée ni supprimée.");
  return o;
}

async function journalEntreprise(orgId: string, admin: Admin, resume: string) {
  await prismaPourOrg(prisma, orgId).auditLog.create({
    data: { organizationId: orgId, entityType: "ORGANISATION", entityId: orgId, action: "UPDATE", userId: admin.id, userName: `${admin.name ?? admin.email ?? "—"} (plateforme Battlefield)`, summary: resume.slice(0, 500) },
  });
}

/** Effet immédiat (une seule instance de l'app) : statut et appartenances relus au prochain appel. */
function viderCaches(orgId: string) {
  viderCacheStatut(orgId);
  viderCacheAppartenance();
}

const statutDeRetour = (s: StatutOrganisation | null | undefined): StatutOrganisation => (s === "ESSAI" ? "ESSAI" : "ACTIVE");

export async function suspendre(admin: Admin, orgId: string, motifBrut: unknown): Promise<void> {
  const o = await entreprise(orgId);
  const motif = texte(motifBrut);
  if (motif.length < 3) throw new CycleRefuse("Motif requis.");
  if (o.statut === "SUSPENDUE") throw new CycleRefuse("Entreprise déjà suspendue.");
  if (o.statut === "FERMEE") throw new CycleRefuse("Entreprise fermée : elle est déjà bloquée.");
  const n = await prisma.organization.updateMany({
    where: { id: o.id, estOperateur: false, statut: o.statut },
    data: { statut: "SUSPENDUE", statutAvantSuspension: o.statut, suspendueLe: new Date(), motifSuspension: motif },
  });
  if (n.count !== 1) throw new CycleRefuse("Le statut a changé entre-temps : rechargez la page.");
  viderCaches(o.id);
  await journaliserPlateforme({ admin, orgCibleId: o.id, ressource: "organisation", ressourceId: o.id, action: "SUSPENSION", motif, details: `Suspendue (avant : ${o.statut})` });
  await journalEntreprise(o.id, admin, `Entreprise suspendue par la plateforme : ${motif}`);
}

export async function reactiver(admin: Admin, orgId: string): Promise<StatutOrganisation> {
  const o = await entreprise(orgId);
  if (o.statut !== "SUSPENDUE" && o.statut !== "FERMEE") throw new CycleRefuse("Entreprise ni suspendue ni fermée.");
  const statut = statutDeRetour(o.statutAvantSuspension);
  const n = await prisma.organization.updateMany({
    where: { id: o.id, estOperateur: false, statut: o.statut },
    data: { statut, statutAvantSuspension: null, suspendueLe: null, motifSuspension: null, fermeeLe: null, suppressionPrevueLe: null },
  });
  if (n.count !== 1) throw new CycleRefuse("Le statut a changé entre-temps : rechargez la page.");
  // Fermeture annulée : l'échéance de suppression ne doit plus aviser.
  if (o.statut === "FERMEE") {
    await prismaPourOrg(prisma, o.id).scheduledJob.updateMany({ where: { type: "ECHEANCE_SUPPRESSION", status: "PENDING" }, data: { status: "CANCELLED" } });
  }
  viderCaches(o.id);
  const quoi = o.statut === "FERMEE" ? "fermeture annulée, suppression prévue retirée" : "suspension levée";
  await journaliserPlateforme({ admin, orgCibleId: o.id, ressource: "organisation", ressourceId: o.id, action: "REACTIVATION", details: `Réactivée (${quoi}) : ${statut}` });
  await journalEntreprise(o.id, admin, `Entreprise réactivée par la plateforme (${quoi})`);
  return statut;
}

/** Export seul (sans fermer) : par exemple à la demande de l'entreprise. */
export async function exporter(admin: Admin, orgId: string, motifBrut: unknown): Promise<string> {
  const o = await entreprise(orgId);
  const motif = texte(motifBrut) || null;
  const id = await demanderExport(o.id, admin, motif).catch((e) => {
    if (e instanceof ExportRefuse) throw new CycleRefuse(e.message);
    throw e;
  });
  await journaliserPlateforme({ admin, orgCibleId: o.id, ressource: "export", ressourceId: id, action: "EXPORT", motif, details: "Export complet demandé" });
  await journalEntreprise(o.id, admin, "Export complet des données demandé par la plateforme");
  return id;
}

export async function fermer(admin: Admin, orgId: string, motifBrut: unknown, maintenant = new Date()): Promise<{ exportId: string; suppressionPrevueLe: Date }> {
  const o = await entreprise(orgId);
  const motif = texte(motifBrut);
  if (motif.length < 3) throw new CycleRefuse("Motif requis.");
  if (o.statut === "FERMEE") throw new CycleRefuse("Entreprise déjà fermée.");
  const suppressionPrevueLe = new Date(maintenant.getTime() + DELAI_SUPPRESSION_MS);
  const avant = o.statut === "SUSPENDUE" ? o.statutAvantSuspension : o.statut;
  const n = await prisma.organization.updateMany({
    where: { id: o.id, estOperateur: false, statut: o.statut },
    data: { statut: "FERMEE", statutAvantSuspension: avant ?? "ACTIVE", fermeeLe: maintenant, suppressionPrevueLe, motifSuspension: motif },
  });
  if (n.count !== 1) throw new CycleRefuse("Le statut a changé entre-temps : rechargez la page.");
  viderCaches(o.id);
  const exportId = await demanderExport(o.id, admin, `Fermeture : ${motif}`, maintenant);
  await prismaPourOrg(prisma, o.id).scheduledJob.create({ data: { organizationId: o.id, type: "ECHEANCE_SUPPRESSION", runAt: suppressionPrevueLe, payload: { prevueLe: suppressionPrevueLe.toISOString() } } });
  await journaliserPlateforme({
    admin, orgCibleId: o.id, ressource: "organisation", ressourceId: o.id, action: "FERMETURE", motif,
    details: `Fermée ; export ${exportId} demandé ; suppression prévue le ${formatDateTime(suppressionPrevueLe)} (confirmation requise)`,
  });
  await journalEntreprise(o.id, admin, `Entreprise fermée par la plateforme : export complet en préparation, suppression prévue le ${formatDateTime(suppressionPrevueLe)}`);
  return { exportId, suppressionPrevueLe };
}

/**
 * Job ECHEANCE_SUPPRESSION (30 jours après la fermeture) : NE SUPPRIME RIEN. Avise l'admin que la suppression peut être
 * confirmée dans la console (si l'entreprise est toujours fermée).
 */
export async function traiterEcheanceSuppression(job: ScheduledJob): Promise<void> {
  const o = await prisma.organization.findUnique({ where: { id: job.organizationId }, select: { nom: true, statut: true, estOperateur: true } });
  if (!o || o.estOperateur || o.statut !== "FERMEE") return;
  journal.warn(`[cycle] suppression de ${job.organizationId} (${o.nom}) due : à confirmer dans la console`);
  const { alerterBug } = await import("@/lib/notify-admin");
  await alerterBug(`suppression-due-${job.organizationId}`, `Entreprise « ${o.nom} » fermée depuis 30 jours : suppression à confirmer dans la console (Entreprises → Cycle de vie).`).catch(() => undefined);
}

/** Suppression définitive : SUPER_ADMIN, entreprise FERMEE, échéance passée, nom retapé à l'identique. */
export async function supprimerEntreprise(
  admin: Admin & { platformRole?: string | null },
  orgId: string,
  confirmation: unknown,
  maintenant = new Date(),
): Promise<BilanSuppression> {
  if (admin.platformRole !== "SUPER_ADMIN") throw new CycleRefuse("Réservé au super-administrateur de la plateforme.");
  const o = await entreprise(orgId);
  if (o.statut !== "FERMEE") throw new CycleRefuse("Seule une entreprise fermée peut être supprimée.");
  if (!o.suppressionPrevueLe || o.suppressionPrevueLe > maintenant) {
    throw new CycleRefuse(`Suppression possible à partir du ${o.suppressionPrevueLe ? formatDateTime(o.suppressionPrevueLe) : "—"} (30 jours après la fermeture).`);
  }
  if (typeof confirmation !== "string" || confirmation.trim() !== o.nom) throw new CycleRefuse("Confirmation refusée : retapez le nom exact de l'entreprise.");
  // Trace AVANT (immuable) : la suppression efface le journal de l'entreprise, pas celui de la plateforme.
  await journaliserPlateforme({ admin, orgCibleId: o.id, ressource: "organisation", ressourceId: o.id, action: "SUPPRESSION_DEMANDEE", details: `Suppression définitive confirmée : ${o.nom}` });
  try {
    const bilan = await purgerOrganisation(o.id);
    viderCaches(o.id);
    const total = Object.values(bilan.lignes).reduce((a, b) => a + b, 0);
    await journaliserPlateforme({
      admin, orgCibleId: o.id, ressource: "organisation", ressourceId: o.id, action: "SUPPRESSION",
      details: `Supprimée : ${o.nom} — ${total} lignes, ${bilan.comptesAnonymises} compte(s) anonymisé(s), fichiers ${bilan.fichiersEffaces ? "effacés" : "NON effacés (voir le journal)"}`,
    });
    return bilan;
  } catch (e) {
    if (e instanceof SuppressionRefusee) throw new CycleRefuse(e.message);
    throw e;
  }
}
