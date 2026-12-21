"use server";

/**
 * Liste des projets : actions rapides, sur un ou plusieurs projets à la fois (menu de la ligne, sélection multiple,
 * connecteur MCP). Supprimer est réservé aux projets SANS historique d'argent ni d'heures (facture, heure pointée,
 * facture fournisseur, dépense) : les autres s'archivent (retirés de la liste, rien n'est perdu).
 */
import { revalidatePath } from "next/cache";
import type { ProjectStatus } from "@prisma/client";
import { action } from "@/server/action";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit } from "@/lib/audit";
import { exigerProjetVisible } from "@/lib/securite/acces-projet";
import { rolesPour } from "@/lib/securite/permissions";
import { etatsProjets } from "@/lib/projects/tableau";
import { deleteProject } from "./actions";

const STATUTS: ProjectStatus[] = ["PLANIFIE", "EN_COURS", "EN_PAUSE", "TERMINE", "ANNULE"];
const LIBELLE: Record<ProjectStatus, string> = { PLANIFIE: "Planifié", EN_COURS: "En cours", EN_PAUSE: "En pause", TERMINE: "Terminé", ANNULE: "Annulé" };
const propres = (ids: unknown): string[] => [...new Set((Array.isArray(ids) ? ids : []).filter((x): x is string => typeof x === "string" && !!x))].slice(0, 100);

function rafraichir(ids: string[]) {
  revalidatePath("/projets");
  revalidatePath("/planification");
  revalidatePath("/dashboard");
  for (const id of ids) revalidatePath(`/projets/${id}`);
}

/**
 * Change le statut d'un ou de plusieurs projets. N'avise personne. Chargé de projet : ses projets seulement (clôture
 * guidée de la fiche, L2B-06), vérifié projet par projet.
 */
export const changerStatutProjets = action({ nom: "projets.changerStatut", roles: rolesPour("projets") }, () => async (user, ids: string[], statut: ProjectStatus) => {
  if (!STATUTS.includes(statut)) return { ok: false, error: `Statut inconnu (${STATUTS.join(", ")}).` };
  const liste = propres(ids);
  if (!liste.length) return { ok: false, error: "Aucun projet choisi." };
  const { db } = await prismaOrg();
  const projets = await db.project.findMany({ where: { id: { in: liste } }, select: { id: true, name: true, status: true } });
  // Tous vérifiés AVANT le premier changement (un refus ne laisse pas un lot à moitié fait).
  for (const p of projets) await exigerProjetVisible(user, p.id);
  for (const p of projets) {
    if (p.status === statut) continue;
    await db.project.update({ where: { id: p.id }, data: { status: statut } });
    await recordAudit({ entityType: "PROJECT", entityId: p.id, action: "UPDATE", user, summary: `Statut : ${LIBELLE[p.status]} → ${LIBELLE[statut]}` });
    // Plan 22 : projet terminé → certificats de garantie datés (envoi au client après approbation).
    await (await import("@/lib/contrat/certificat")).surStatutProjet(p.id, p.status, statut, { userId: user.id, nom: user.name ?? "Équipe" });
  }
  rafraichir(liste);
  return { ok: true, nombre: projets.length };
});

/** Archive (ou restaure) des projets : retirés de la liste des projets, rien n'est supprimé. */
export const archiverProjets = action({ nom: "projets.archiver", roles: ["ADMIN", "OFFICE"] }, () => async (user, ids: string[], archiver: boolean = true) => {
  const liste = propres(ids);
  if (!liste.length) return { ok: false, error: "Aucun projet choisi." };
  const { db } = await prismaOrg();
  const projets = await db.project.findMany({ where: { id: { in: liste } }, select: { id: true, name: true } });
  for (const p of projets) {
    await exigerProjetVisible(user, p.id);
    await db.project.update({ where: { id: p.id }, data: { archivedAt: archiver ? new Date() : null } });
    // Le chat du chantier suit : archivé avec le projet (conversation gardée, lisible sur la fiche), rouvert avec lui.
    await (await import("@/lib/chat/chantier")).archiverCanalProjet(p.id, archiver).catch(() => false);
    await recordAudit({ entityType: "PROJECT", entityId: p.id, action: "UPDATE", user, summary: archiver ? `Projet « ${p.name} » archivé` : `Projet « ${p.name} » restauré` });
  }
  rafraichir(liste);
  return { ok: true, nombre: projets.length };
});

/**
 * Supprime DÉFINITIVEMENT les projets qui n'ont aucune facture, heure pointée, facture fournisseur ni dépense (tâches,
 * liste d'achat, documents et photos partent avec ; les soumissions sont détachées). Les autres sont refusés un par un.
 */
export const supprimerProjetsVides = action({ nom: "projets.supprimerVides", roles: ["ADMIN", "OFFICE"] }, () => async (user, ids: string[]) => {
  const liste = propres(ids);
  if (!liste.length) return { ok: false, error: "Aucun projet choisi." };
  const { db } = await prismaOrg();
  const projets = await db.project.findMany({ where: { id: { in: liste } }, select: { id: true, name: true } });
  for (const p of projets) await exigerProjetVisible(user, p.id);
  const etats = await etatsProjets(projets.map((p) => p.id));
  const supprimes: string[] = [];
  const refuses: { nom: string; raison: string }[] = [];
  for (const p of projets) {
    const e = etats.get(p.id);
    if (!e?.supprimable) { refuses.push({ nom: p.name, raison: e?.raisonNonSupprimable ?? "État du projet illisible." }); continue; }
    const r = await deleteProject(p.id);
    if (r.ok) supprimes.push(p.name);
    else refuses.push({ nom: p.name, raison: r.error ?? "Suppression impossible." });
  }
  rafraichir(liste);
  if (!supprimes.length) return { ok: false, error: refuses.map((r) => `${r.nom} : ${r.raison}`).join(" ") || "Rien à supprimer.", supprimes, refuses };
  return { ok: true, supprimes, refuses };
});

/**
 * Change les dates d'un projet (logique commune : lib/projects/changer-dates.ts, la même que le formulaire et l'onglet
 * Démarrage). `dateFin` absente (null) : la fin suit les travaux ; avec un plan généré, elle est celle du plan.
 */
export const changerDatesProjet = action({ nom: "projets.changerDates", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, dateDebut: string | null, dateFin: string | null = null) => {
  await exigerProjetVisible(user, id);
  const { changerDatesProjet: changer } = await import("@/lib/projects/changer-dates");
  // Début retiré sans fin : les deux dates sont retirées (comme avant) ; sinon une fin absente suit les travaux.
  const r = await changer(id, { debut: dateDebut || null, fin: dateFin || (dateDebut ? undefined : null) }, user);
  if (!r.ok) return r;
  rafraichir([id]);
  return { ok: true, dateDebut: r.dateDebut, dateFin: r.dateFin, alertes: r.alertes, resume: r.resume };
});

/**
 * Duplique un projet (même client ou un autre) : tâches du Gantt (progression à 0, dépendances), liste d'achat (à
 * acheter) et équipement. Jamais les heures, factures, dépenses, documents ni le plan de démarrage. `dateDebut` fait
 * glisser toutes les dates en jours ouvrables ; sans date, elles sont gardées. Logique : lib/projects/dupliquer.ts.
 */
export const dupliquerProjet = action({ nom: "projets.dupliquer", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, options: { clientId?: string | null; dateDebut?: string | null; nom?: string | null } = {}) => {
  await exigerProjetVisible(user, id);
  const { copierProjet } = await import("@/lib/projects/dupliquer");
  const r = await copierProjet(id, { clientId: options?.clientId ?? null, dateDebut: options?.dateDebut ?? null, nom: options?.nom ?? null, userId: user.id });
  if (!r.ok) return r;
  const { db } = await prismaOrg();
  const source = await db.project.findUnique({ where: { id }, select: { name: true } });
  await recordAudit({ entityType: "PROJECT", entityId: r.projectId, action: "CREATE", user, summary: `Projet « ${r.nom} » créé par copie de « ${source?.name ?? id} » (${r.taches} tâche(s), ${r.achats} achat(s), ${r.equipements} équipement(s)${r.decalage ? `, dates décalées au ${options?.dateDebut}` : ""})` });
  rafraichir([r.projectId]);
  return r;
});
