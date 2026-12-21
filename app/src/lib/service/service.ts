/**
 * Après-vente : demandes de service (appels de service après les travaux). Lectures et écritures par prismaOrg
 * (entreprise de la session ou du jeton MCP). Rien n'est envoyé au client : la visite planifiée devient une tâche.
 */
import type { DemandeServiceStatut, Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { nextSequence } from "@/lib/accounting/posting";
import { detecterGarantie } from "./garantie";
import { partiesQuebec } from "@/lib/fuseau-quebec";

/** Année du numéro SAV- : celle de Québec (L2B-12 ; le conteneur est en UTC, le 31 décembre au soir donnait l'an suivant). */
export function anneeService(maintenant: Date): number {
  return partiesQuebec(maintenant).annee;
}

export const SOURCES_SERVICE = ["TELEPHONE", "COURRIEL", "TEXTO", "MESSENGER", "VISITE", "AUTRE"] as const;
/** Source réservée à la page de suivi du client (J2 : signalé dans sa 3D) ; jamais choisie à la main. */
export const SOURCE_PAGE_SUIVI = "PAGE_SUIVI";
export const LIBELLE_SOURCE: Record<string, string> = { TELEPHONE: "Téléphone", COURRIEL: "Courriel", TEXTO: "Texto", MESSENGER: "Messenger / Instagram", VISITE: "Sur place", AUTRE: "Autre", PAGE_SUIVI: "Page de suivi (signalé dans la 3D)" };
export const STATUTS_SERVICE = ["NOUVELLE", "PLANIFIEE", "RESOLUE", "REFUSEE"] as const;
export const LIBELLE_STATUT_SERVICE: Record<DemandeServiceStatut, string> = { NOUVELLE: "Nouvelle", PLANIFIEE: "Visite planifiée", RESOLUE: "Résolue", REFUSEE: "Refusée" };
export const LIBELLE_GARANTIE: Record<string, string> = { SOUS_GARANTIE: "Sous garantie", HORS_GARANTIE: "Hors garantie", A_EVALUER: "À évaluer" };

type Res<T = object> = ({ ok: true } & T) | { ok: false; error: string };
type Qui = { id: string; name?: string | null };

export interface NouvelleDemande {
  clientId: string;
  projectId?: string | null;
  titre: string;
  description?: string | null;
  source?: string | null;
  /** J2 (page de suivi) : endroit touché dans la 3D, photos jointes, ligne de garantie du poste (fiche « installé »). */
  element?: Record<string, unknown> | null;
  photoIds?: string[];
  lignePreferee?: string | null;
}

/** Crée la demande (SAV-AAAA-0001) et fige la garantie détectée à ce moment. */
export async function creerDemande(qui: Qui, d: NouvelleDemande): Promise<Res<{ id: string; numero: string; garantie: string; explication: string }>> {
  const titre = (d.titre ?? "").trim();
  if (!d.clientId) return { ok: false, error: "Client requis." };
  if (!titre) return { ok: false, error: "Décrivez le problème en quelques mots (titre)." };
  const source = SOURCES_SERVICE.includes(d.source as (typeof SOURCES_SERVICE)[number]) || (d.source === SOURCE_PAGE_SUIVI && d.element !== undefined) ? d.source! : "TELEPHONE";
  const { db, orgId } = await prismaOrg();
  const client = await db.client.findFirst({ where: { id: d.clientId }, select: { id: true } });
  if (!client) return { ok: false, error: "Client introuvable." };
  if (d.projectId) {
    const p = await db.project.findFirst({ where: { id: d.projectId, clientId: d.clientId }, select: { id: true } });
    if (!p) return { ok: false, error: "Ce projet n'appartient pas à ce client." };
  }
  const g = await detecterGarantie(d.clientId, d.projectId, d.lignePreferee);
  const annee = anneeService(new Date());
  const cree = await db.$transaction(async (tx) => {
    const n = await nextSequence(tx, `service-${annee}`, orgId);
    const numero = `SAV-${annee}-${String(n).padStart(4, "0")}`;
    return tx.demandeService.create({
      data: {
        organizationId: orgId, numero, clientId: d.clientId, projectId: d.projectId || g.projectId || null, quoteId: g.quoteId,
        titre: titre.slice(0, 200), description: (d.description ?? "").trim(), source,
        garantie: g.verdict, garantieLigne: g.ligne, garantieExpireLe: g.expireLe ? new Date(`${g.expireLe}T12:00:00Z`) : null,
        creeParNom: qui.name ?? null,
        ...(d.element ? { element: d.element as Prisma.InputJsonValue } : {}),
        ...(d.photoIds?.length ? { photoIds: d.photoIds.slice(0, 10) } : {}),
      },
      select: { id: true, numero: true },
    });
  });
  return { ok: true, id: cree.id, numero: cree.numero, garantie: g.verdict, explication: g.explication };
}

export interface ModifDemande {
  statut?: DemandeServiceStatut;
  /** ISO ; null = retirer la visite. */
  visiteLe?: string | null;
  couverte?: boolean | null;
  resolution?: string | null;
  titre?: string;
  description?: string;
}

/**
 * Modifie la demande. Visite posée → statut PLANIFIEE + tâche « Visite de service » à cette date (créée ou déplacée) ;
 * RESOLUE / REFUSEE → date de résolution, tâche de visite fermée.
 */
export async function modifierDemande(qui: Qui, id: string, m: ModifDemande): Promise<Res> {
  const { db, orgId } = await prismaOrg();
  const d = await db.demandeService.findFirst({ where: { id }, include: { client: { select: { name: true } } } });
  if (!d) return { ok: false, error: "Demande introuvable." };
  if (m.statut && !STATUTS_SERVICE.includes(m.statut)) return { ok: false, error: "Statut inconnu." };
  const data: Record<string, unknown> = {};
  if (m.titre !== undefined) { const t = m.titre.trim(); if (!t) return { ok: false, error: "Titre requis." }; data.titre = t.slice(0, 200); }
  if (m.description !== undefined) data.description = m.description.trim();
  if (m.couverte !== undefined) data.couverte = m.couverte;
  if (m.resolution !== undefined) data.resolution = m.resolution?.trim() || null;
  let statut = m.statut ?? d.statut;
  let todoId = d.todoId;
  if (m.visiteLe !== undefined) {
    const quand = m.visiteLe ? new Date(m.visiteLe) : null;
    if (quand && Number.isNaN(quand.getTime())) return { ok: false, error: "Date de visite invalide." };
    data.visiteLe = quand;
    if (quand) {
      if (!m.statut && statut === "NOUVELLE") statut = "PLANIFIEE";
      const titre = `Visite de service ${d.numero} — ${d.client.name}`.slice(0, 200);
      const description = `${d.titre}${d.description ? `\n${d.description}` : ""}\nFiche : /service/${d.id}`;
      const existe = todoId ? await db.todo.findFirst({ where: { id: todoId }, select: { id: true } }) : null;
      if (existe) await db.todo.update({ where: { id: existe.id }, data: { echeance: quand, titre, statut: "A_FAIRE" } });
      else todoId = (await db.todo.create({ data: { organizationId: orgId, titre, description, echeance: quand, priorite: "HAUTE", statut: "A_FAIRE", clientId: d.clientId, projectId: d.projectId, createdById: qui.id, origine: "SERVICE", sourceRef: d.id }, select: { id: true } })).id;
    } else if (todoId) {
      await db.todo.deleteMany({ where: { id: todoId, statut: { not: "FAIT" } } });
      todoId = null;
      if (!m.statut && statut === "PLANIFIEE") statut = "NOUVELLE";
    }
  }
  if (statut === "RESOLUE" || statut === "REFUSEE") {
    if (d.statut !== statut) data.resolueLe = new Date();
    if (todoId) await db.todo.updateMany({ where: { id: todoId }, data: { statut: "FAIT" } });
  } else if (d.resolueLe) data.resolueLe = null;
  await db.demandeService.update({ where: { id }, data: { ...data, statut, todoId } });
  return { ok: true };
}

/** Visites déjà couvertes par la garantie de cette soumission (pour « visite 2 sur 2 »). */
export async function visitesCouvertes(quoteId: string, sauf?: string): Promise<number> {
  const { db } = await prismaOrg();
  return db.demandeService.count({ where: { quoteId, couverte: true, statut: { in: ["PLANIFIEE", "RESOLUE"] }, ...(sauf ? { id: { not: sauf } } : {}) } });
}

export async function listerDemandes(f: { statut?: string | null; clientId?: string | null; projectId?: string | null; ouvertes?: boolean } = {}) {
  const { db } = await prismaOrg();
  return db.demandeService.findMany({
    where: {
      ...(f.statut && STATUTS_SERVICE.includes(f.statut as DemandeServiceStatut) ? { statut: f.statut as DemandeServiceStatut } : {}),
      ...(f.ouvertes ? { statut: { in: ["NOUVELLE", "PLANIFIEE"] as DemandeServiceStatut[] } } : {}),
      ...(f.clientId ? { clientId: f.clientId } : {}),
      ...(f.projectId ? { projectId: f.projectId } : {}),
    },
    include: { client: { select: { id: true, name: true, phone: true } }, project: { select: { id: true, name: true } }, quote: { select: { id: true, numero: true } } },
    orderBy: [{ createdAt: "desc" }],
    take: 500,
  });
}

export async function lireDemande(id: string) {
  const { db } = await prismaOrg();
  const d = await db.demandeService.findFirst({
    where: { id },
    include: { client: { select: { id: true, name: true, phone: true, email: true, address: true, city: true } }, project: { select: { id: true, name: true, address: true, city: true } }, quote: { select: { id: true, numero: true } } },
  });
  if (!d) return null;
  const g = await detecterGarantie(d.clientId, d.projectId);
  const visites = d.quoteId ? await visitesCouvertes(d.quoteId, d.id) : 0;
  return { ...d, garantieActuelle: g, visitesDejaCouvertes: visites };
}
