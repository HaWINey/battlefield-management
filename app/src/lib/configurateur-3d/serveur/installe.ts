/**
 * Fiche « installé » (J1), côté serveur : figée sur le projet (Project.installe) à la clôture (contrat/certificat.ts →
 * surStatutProjet) ou par le bouton de la fiche projet / le MCP. Organisation de la session (prismaOrg) ; l'appelant
 * contrôle le rôle et l'accès au projet. Interne : jamais montrée au client.
 */

import type { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { lireContratSigne } from "@/lib/contrat/lecture";
import { calculerMetre } from "../metre";
import { FAMILLE_DU_ROLE } from "../materials/catalogue";
import { completerChoix, configSceneSchema, type Choix, type ConfigScene, type RoleFini } from "../scene/schema";
import { sourceReference } from "../signee";
import { lireFiche, modifierPoste, postesInstalles, type ChampSaisi, type FicheInstalle, type GarantiePoste, type PieceInstallee } from "../installe";
import { liensAchat } from "./chantier";
import { pertesOrg } from "./estimation";
import { catalogueOrg, ErreurConfigurateur } from "./service";
import { signaturesDeProjet } from "./signature";

const familleDuRole = (scene: ConfigScene) => (role: string) => scene.finis[role as RoleFini]?.catalogue ?? FAMILLE_DU_ROLE[role as RoleFini] ?? null;

/** Fiche « installé » gardée sur le projet (null = pas encore figée). */
export async function lireInstalle(projectId: string): Promise<FicheInstalle | null> {
  const { db } = await prismaOrg();
  const p = await db.project.findFirst({ where: { id: projectId }, select: { installe: true } });
  return lireFiche(p?.installe);
}

/**
 * Fige (ou refige) la fiche : une pièce par configurateur signé du projet (sa référence la plus récente : soumission ou
 * avenant). Les champs complétés à la main (lot, code, fournisseur, note) sont gardés. null = aucune conception signée.
 */
export async function figerInstalle(projectId: string, opts: { par: string }): Promise<FicheInstalle | null> {
  const { db } = await prismaOrg();
  const projet = await db.project.findFirst({ where: { id: projectId }, select: { id: true, installe: true } });
  if (!projet) throw new ErreurConfigurateur("Projet introuvable.");
  const refs = await signaturesDeProjet(projectId);
  if (!refs.length) return null;
  const parConfig = new Map<string, (typeof refs)[number]>();
  for (const r of refs) if (!parConfig.has(r.configurateurId)) parConfig.set(r.configurateurId, r); // la plus récente d'abord
  const ancienne = lireFiche(projet.installe);
  const [catalogue, pertes, liens, achatsBruts, contrats] = await Promise.all([
    catalogueOrg({ inclureInactifs: true }), pertesOrg(), liensAchat(),
    db.shoppingItem.findMany({ where: { projectId, sourceRef: { startsWith: "3d:" } }, select: { sourceRef: true, statut: true, vendorId: true, note: true, recuLe: true } }),
    lireContratSigne({ projectId }).catch(() => null),
  ]);
  const vendeurs = new Map((await db.vendor.findMany({ where: { id: { in: [...new Set(achatsBruts.map((a) => a.vendorId).filter((x): x is string => !!x))] } }, select: { id: true, nom: true } })).map((v) => [v.id, v.nom]));
  const achats = achatsBruts.map((a) => ({ sourceRef: a.sourceRef, statut: a.statut, vendorNom: a.vendorId ? vendeurs.get(a.vendorId) ?? null : null, note: a.note, recuLe: a.recuLe }));
  const garanties: GarantiePoste[] = (contrats ?? []).flatMap((c) => (c.garanties as unknown as GarantiePoste[]).map((g) => ({ travaux: g.travaux, dureeMois: g.dureeMois, expiration: g.expiration ?? null, etat: g.etat })));
  const couleurs = new Map(catalogue.map((f) => [`${f.famille}/${f.cle}`, f.couleurHex]));
  const pieces: PieceInstallee[] = [];
  for (const ref of parConfig.values()) {
    const [cfg, ver] = await Promise.all([
      db.configurateur.findFirst({ where: { id: ref.configurateurId }, select: { titre: true } }),
      db.configurateurVersion.findUnique({ where: { configurateurId_version: { configurateurId: ref.configurateurId, version: ref.version } }, select: { scene: true } }),
    ]);
    if (!ver) continue;
    const scene = configSceneSchema.parse(ver.scene);
    const choix = completerChoix(scene, (ref.choix as Partial<Choix> | null) ?? null);
    const metre = calculerMetre(scene, choix, catalogue, pertes);
    const anciens = ancienne?.pieces.find((x) => x.configurateurId === ref.configurateurId)?.postes;
    pieces.push({
      configurateurId: ref.configurateurId, titre: cfg?.titre ?? "Configurateur 3D", version: ref.version, source: sourceReference(ref.cle, ref.numero),
      postes: postesInstalles(metre, { liens, familleDuRole: familleDuRole(scene), achats, garanties, typePiece: cfg?.titre ?? null, couleurs, anciens }),
    });
  }
  if (!pieces.length) return null;
  const fiche: FicheInstalle = { figeeLe: new Date().toISOString(), par: opts.par, pieces };
  await db.project.update({ where: { id: projectId }, data: { installe: fiche as unknown as Prisma.InputJsonValue } });
  return fiche;
}

/** Complète un poste à la main (lot, code, fournisseur, note). La fiche doit être figée. */
export async function modifierPosteInstalle(projectId: string, configurateurId: string | null, cle: string, modif: Partial<Record<ChampSaisi, string | null>>): Promise<FicheInstalle> {
  const fiche = await lireInstalle(projectId);
  if (!fiche) throw new ErreurConfigurateur("Fiche « installé » pas encore figée pour ce projet (bouton « Figer la fiche installé » ou fin du projet).");
  let modifiee: FicheInstalle;
  try {
    modifiee = modifierPoste(fiche, configurateurId ?? fiche.pieces[0]?.configurateurId ?? "", cle, modif);
  } catch (e) {
    throw new ErreurConfigurateur((e as Error).message);
  }
  const { db } = await prismaOrg();
  await db.project.update({ where: { id: projectId }, data: { installe: modifiee as unknown as Prisma.InputJsonValue } });
  return modifiee;
}
