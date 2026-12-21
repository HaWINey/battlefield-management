/**
 * Plan de maison — aides SERVEUR des actions (app/(app)/fiches/maison-actions.ts). Pas un fichier
 * "use server" : rien ici n'est appelable du navigateur. À n'appeler qu'APRÈS le contrôle de rôle et
 * exigerFonctionActive("fiches") d'une action. Toujours par prismaOrg().
 */

import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { chargerFiche, synchroniserContenu } from "../donnees";
import { ficheSaisieSchema } from "../validation";
import { CATALOGUE_ELEMENTS, elementPermis, LIBELLE_TYPE_PIECE, type FicheSaisie } from "../types";
import { placementLibre, placerPiece, preparerPiece, type PiecePlacee, type PlacementPiece } from "./assemblage";
import type { EtageMaison } from "./plan-maison";

const ID = /^[\w-]{1,40}$/;
export const idValide = (v: unknown): v is string => typeof v === "string" && ID.test(v);

export const SELECT_PLAN = { id: true, nom: true, clientId: true, leadId: true, projectId: true, etages: true } as const;

export async function lirePlan(id: unknown) {
  if (!idValide(id)) return null;
  const { db } = await prismaOrg();
  return db.planMaison.findUnique({ where: { id }, select: SELECT_PLAN });
}

/** Rattachement d'un nouvel objet : projet (prend son client et son lead), lead (prend son client) ou client. */
export async function resoudreRattachement(input: { clientId?: unknown; leadId?: unknown; projectId?: unknown }): Promise<{ clientId: string | null; leadId: string | null; projectId: string | null } | { erreur: string }> {
  const { db } = await prismaOrg();
  for (const k of ["clientId", "leadId", "projectId"] as const) {
    const v = input[k];
    if (v != null && v !== "" && !idValide(v)) return { erreur: "Identifiant invalide." };
  }
  let clientId = (input.clientId as string) || null;
  let leadId = (input.leadId as string) || null;
  const projectId = (input.projectId as string) || null;
  if (projectId) {
    const p = await db.project.findUnique({ where: { id: projectId }, select: { clientId: true, leadId: true } });
    if (!p) return { erreur: "Projet introuvable." };
    clientId = p.clientId;
    leadId = p.leadId;
  } else if (leadId) {
    const l = await db.lead.findUnique({ where: { id: leadId }, select: { clientId: true } });
    if (!l) return { erreur: "Lead introuvable." };
    clientId = clientId ?? l.clientId;
  }
  if (!projectId && !leadId && !clientId) return { erreur: "À rattacher à un projet, un lead ou un client." };
  if (clientId && !projectId && !(await db.client.findUnique({ where: { id: clientId }, select: { id: true } }))) return { erreur: "Client introuvable." };
  return { clientId, leadId, projectId };
}

/** Saisie transformée → nouvelle fiche du même dossier (forme vérifiée comme à l'enregistrement). */
export async function creerFicheDepuisSaisie(
  userId: string,
  saisie: FicheSaisie,
  lien: { clientId: string | null; leadId: string | null; projectId: string | null },
): Promise<{ id: string } | { erreur: string }> {
  const forme = ficheSaisieSchema.safeParse(saisie);
  if (!forme.success) return { erreur: "Pièce invalide : " + forme.error.issues.slice(0, 3).map((i) => `${i.path.join(".")} — ${i.message}`).join(" ; ") };
  const d = forme.data as FicheSaisie;
  const horsType = d.elements.find((e) => !elementPermis(e.type, d.type));
  if (horsType) return { erreur: `« ${CATALOGUE_ELEMENTS[horsType.type].libelle} » n'est pas prévu pour une pièce de type « ${LIBELLE_TYPE_PIECE[d.type]} ».` };
  const { db } = await prismaOrg();
  const fiche = await db.fichePiece.create({
    data: { organizationId: await getOrgId(), type: d.type, nom: d.nom.trim().slice(0, 120), ...lien },
    select: { id: true },
  });
  await db.$transaction((tx) => synchroniserContenu(tx, fiche.id, d, userId));
  return { id: fiche.id };
}

export async function enregistrerEtages(planId: string, etages: EtageMaison[]) {
  const { db } = await prismaOrg();
  await db.planMaison.update({ where: { id: planId }, data: { etages: etages.map((e) => ({ id: e.id, nom: e.nom, ordre: e.ordre })) } });
}

/** Pose une fiche sur un étage (à la place donnée, sinon à droite des pièces de l'étage). */
export async function poserFiche(plan: { id: string }, ficheId: string, etageId: string, placement: PlacementPiece | null) {
  const { db } = await prismaOrg();
  let pose = placement;
  if (!pose) {
    const autres = await db.piecePlanMaison.findMany({ where: { planId: plan.id, etageId }, select: { id: true, ficheId: true, etageId: true, xMm: true, yMm: true, rotationDeg: true, miroir: true } });
    const placees: PiecePlacee[] = [];
    for (const a of autres) {
      const f = await chargerFiche(a.ficheId);
      if (f) placees.push(placerPiece({ id: a.id, ficheId: a.ficheId, nom: f.saisie.nom, type: f.saisie.type, etageId: a.etageId, placement: { xMm: a.xMm, yMm: a.yMm, rotationDeg: a.rotationDeg, miroir: a.miroir }, locale: preparerPiece(f.saisie) }));
    }
    const f = await chargerFiche(ficheId);
    pose = f ? placementLibre(placees, etageId, preparerPiece(f.saisie)) : { xMm: 0, yMm: 0, rotationDeg: 0, miroir: false };
  }
  return db.piecePlanMaison.create({
    data: { organizationId: await getOrgId(), planId: plan.id, ficheId, etageId, xMm: pose.xMm, yMm: pose.yMm, rotationDeg: pose.rotationDeg, miroir: pose.miroir },
    select: { id: true },
  });
}

