/**
 * Plan de maison — lecture en base (SERVEUR seulement). Toujours par prismaOrg() : on ne voit que
 * l'entreprise de la session (ou du jeton du connecteur).
 *
 * Modèles (fragment de schéma dans (notes internes)) :
 *   PlanMaison (nom, client / lead / projet facultatifs, étages en JSON, nord)
 *   PiecePlanMaison (pose d'une fiche sur un étage : x, y, rotation, miroir)
 *   GabaritPiece (nom, type, contenu JSON d'une saisie sans client ni notes)
 */

import { prismaOrg } from "@/lib/organisation/db";
import { chargerFiche } from "../donnees";
import type { FicheSaisie, TypePiece } from "../types";
import { analyserEtage, preparerPiece, type BilanEtage, type Constat, type MurCommun, type PlacementPiece } from "./assemblage";
import { bilanAvantApresEtage, type ModeVue } from "./avant-apres";
import { rendrePlanEtageSvg } from "./plan-etage-svg";
import { lireEtages, type EtageMaison } from "./plan-maison";
import type { UniteAffichage } from "../unites";

export interface PieceDuPlan {
  /** Id de la pose (PiecePlanMaison). */
  id: string;
  ficheId: string;
  nom: string;
  type: TypePiece;
  etageId: string;
  placement: PlacementPiece;
  saisie: FicheSaisie;
}

export interface PlanMaisonCharge {
  id: string;
  nom: string;
  clientId: string | null;
  leadId: string | null;
  projectId: string | null;
  clientNom: string | null;
  leadTitre: string | null;
  projetNom: string | null;
  nordDeg: number | null;
  etages: EtageMaison[];
  pieces: PieceDuPlan[];
  updatedAt: Date;
}

export interface FicheCandidate { id: string; nom: string; type: TypePiece; nbMurs: number }

export interface GabaritResume { id: string; nom: string; type: TypePiece; nbMurs: number; nbElements: number; createdAt: Date }

/** Le « dossier » d'un plan : ses fiches possibles sont celles du même projet, du même lead ou du même client. */
export function filtreDossier(p: { clientId: string | null; leadId: string | null; projectId: string | null }) {
  const ou = [
    ...(p.projectId ? [{ projectId: p.projectId }] : []),
    ...(p.leadId ? [{ leadId: p.leadId }] : []),
    ...(p.clientId ? [{ clientId: p.clientId }] : []),
  ];
  return ou.length ? { OR: ou } : null;
}

/** Vrai si la fiche appartient au dossier du plan. */
export function ficheDuDossier(
  plan: { clientId: string | null; leadId: string | null; projectId: string | null },
  fiche: { clientId: string | null; leadId: string | null; projectId: string | null },
): boolean {
  return (!!plan.projectId && fiche.projectId === plan.projectId)
    || (!!plan.leadId && fiche.leadId === plan.leadId)
    || (!!plan.clientId && fiche.clientId === plan.clientId);
}

export async function chargerPlanMaison(id: string): Promise<PlanMaisonCharge | null> {
  const { db } = await prismaOrg();
  const p = await db.planMaison.findUnique({
    where: { id },
    include: {
      client: { select: { name: true } },
      lead: { select: { title: true } },
      project: { select: { name: true } },
      pieces: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!p) return null;
  const etages = lireEtages(p.etages);
  const premier = etages[0].id;
  const pieces: PieceDuPlan[] = [];
  for (const x of p.pieces) {
    const f = await chargerFiche(x.ficheId);
    if (!f) continue;
    pieces.push({
      id: x.id,
      ficheId: x.ficheId,
      nom: f.saisie.nom,
      type: f.saisie.type,
      // Étage disparu du JSON (ne devrait pas arriver) : la pièce revient au premier.
      etageId: etages.some((e) => e.id === x.etageId) ? x.etageId : premier,
      placement: { xMm: x.xMm, yMm: x.yMm, rotationDeg: x.rotationDeg, miroir: x.miroir },
      saisie: f.saisie,
    });
  }
  return {
    id: p.id, nom: p.nom, clientId: p.clientId, leadId: p.leadId, projectId: p.projectId,
    clientNom: p.client?.name ?? null, leadTitre: p.lead?.title ?? null, projetNom: p.project?.name ?? null,
    nordDeg: p.nordDeg, etages, pieces, updatedAt: p.updatedAt,
  };
}

/** Fiches du même dossier qui ne sont pas encore sur le plan (pour « ajouter une pièce existante »). */
export async function fichesCandidates(plan: Pick<PlanMaisonCharge, "clientId" | "leadId" | "projectId" | "pieces">): Promise<FicheCandidate[]> {
  const filtre = filtreDossier(plan);
  if (!filtre) return [];
  const deja = new Set(plan.pieces.map((p) => p.ficheId));
  const { db } = await prismaOrg();
  const rows = await db.fichePiece.findMany({
    where: filtre,
    orderBy: { updatedAt: "desc" },
    take: 100,
    select: { id: true, nom: true, type: true, _count: { select: { murs: true } } },
  });
  return rows.filter((f) => !deja.has(f.id)).map((f) => ({ id: f.id, nom: f.nom, type: f.type, nbMurs: f._count.murs }));
}

/** Plans de maison d'un client, d'un lead ou d'un projet (liste des fiches). */
export async function listerPlansMaison(cible: { clientId?: string; leadId?: string; projectId?: string }): Promise<{ id: string; nom: string; nbPieces: number; updatedAt: Date }[]> {
  const where = cible.projectId ? { projectId: cible.projectId } : cible.leadId ? { leadId: cible.leadId } : cible.clientId ? { clientId: cible.clientId } : null;
  if (!where) return [];
  const { db } = await prismaOrg();
  const rows = await db.planMaison.findMany({
    where,
    orderBy: { updatedAt: "desc" },
    take: 50,
    select: { id: true, nom: true, updatedAt: true, _count: { select: { pieces: true } } },
  });
  return rows.map((r) => ({ id: r.id, nom: r.nom, nbPieces: r._count.pieces, updatedAt: r.updatedAt }));
}

/** Gabarits de pièces de l'entreprise (plus récents d'abord). */
export async function listerGabaritsPiece(type?: TypePiece): Promise<GabaritResume[]> {
  const { db } = await prismaOrg();
  const rows = await db.gabaritPiece.findMany({
    where: type ? { type } : {},
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { id: true, nom: true, type: true, contenu: true, createdAt: true },
  });
  return rows.map((g) => {
    const s = (g.contenu as { saisie?: { murs?: unknown[]; elements?: unknown[] } } | null)?.saisie;
    return { id: g.id, nom: g.nom, type: g.type, nbMurs: Array.isArray(s?.murs) ? s.murs.length : 0, nbElements: Array.isArray(s?.elements) ? s.elements.length : 0, createdAt: g.createdAt };
  });
}

export interface ResumeEtage extends EtageMaison {
  pieces: { poseId: string; ficheId: string; nom: string; type: TypePiece; placement: PlacementPiece; aireMm2: number; lien: string }[];
  mursCommuns: MurCommun[];
  constats: Pick<Constat, "genre" | "gravite" | "message" | "pieces" | "ecartMm">[];
  bilan: BilanEtage;
  travaux: { demoliPiLin: number; construitPiLin: number; longueursInconnues: number; ouverturesCreees: number; ouverturesFermees: number; ouverturesRetireesAvecMur: number };
  svg?: string;
}

/**
 * Lecture complète d'un plan (connecteur Claude) : par étage, les pièces posées, les murs communs, les
 * incohérences, le bilan (aires, périmètre, emprise) et les travaux (pi linéaires démolis / construits).
 * `svg` : joint le dessin de chaque étage dans la vue demandée.
 */
export function resumePlanMaison(plan: PlanMaisonCharge, options: { svg?: boolean; mode?: ModeVue; unite?: UniteAffichage } = {}) {
  const etages: ResumeEtage[] = plan.etages.map((e) => {
    const pieces = plan.pieces.filter((p) => p.etageId === e.id);
    const analyse = analyserEtage(pieces.map((p) => ({ id: p.id, ficheId: p.ficheId, nom: p.nom, type: p.type, etageId: p.etageId, placement: p.placement, locale: preparerPiece(p.saisie) })));
    const t = bilanAvantApresEtage(pieces.map((p) => ({ pieceId: p.id, saisie: p.saisie })), analyse.communs, analyse.paires);
    const aire = new Map(analyse.pieces.map((p) => [p.id, Math.round(p.aireMm2)]));
    return {
      ...e,
      pieces: pieces.map((p) => ({ poseId: p.id, ficheId: p.ficheId, nom: p.nom, type: p.type, placement: p.placement, aireMm2: aire.get(p.id) ?? 0, lien: `/fiches/${p.ficheId}` })),
      mursCommuns: analyse.communs,
      constats: analyse.constats.map((c) => ({ genre: c.genre, gravite: c.gravite, message: c.message, pieces: c.pieces, ...(c.ecartMm !== undefined ? { ecartMm: c.ecartMm } : {}) })),
      bilan: analyse.bilan,
      travaux: {
        demoliPiLin: t.demoliPiLin, construitPiLin: t.construitPiLin, longueursInconnues: t.longueursInconnues,
        ouverturesCreees: t.ouverturesCreees.length, ouverturesFermees: t.ouverturesFermees.length, ouverturesRetireesAvecMur: t.ouverturesRetireesAvecMur.length,
      },
      ...(options.svg ? { svg: rendrePlanEtageSvg(analyse, { unite: options.unite ?? "cm", mode: options.mode ?? "superpose", nordDeg: plan.nordDeg, titre: `${plan.nom} — ${e.nom}` }) } : {}),
    };
  });
  return {
    id: plan.id, nom: plan.nom, clientId: plan.clientId, leadId: plan.leadId, projectId: plan.projectId,
    nordDeg: plan.nordDeg, lien: `/fiches/maison/${plan.id}`, updatedAt: plan.updatedAt, etages,
  };
}
