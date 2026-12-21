/**
 * Changement après signature → avenant (I6, plan suite 2026-12-03), côté serveur. Organisation de la session
 * (prismaOrg) ; l'appelant contrôle le rôle (action de l'éditeur, entrée MCP, signature publique de l'avenant).
 *
 * 1. `changementsApresSignature` : référence (dernière ligne ConfigurateurSignature : soumission signée, ou avenant
 *    signé) comparée à la version courante et aux choix courants (dernier envoi du client APRÈS la référence, sinon les
 *    choix figés reportés sur la version courante) : scène, choix lisibles, écarts du métré.
 * 2. `preparerAvenantConfigurateur` : crée (ou met à jour) un BROUILLON d'avenant dans le module d'avenant du projet
 *    (ChangeOrder, montant 0, lignes à chiffrer par l'admin dans la description) + une tâche « Chiffrer ». Rien n'est envoyé
 *    au client, aucun prix n'est inventé. La préparation (configurateur, version, choix, récap) est gardée sur l'avenant
 *    (ChangeOrder.configurateur3d).
 * 3. `referenceApresAvenant` : quand l'avenant est ACCEPTÉ (signé en ligne par le client, ou passé à « Accepté » par le
 *    bureau), la version préparée devient la nouvelle référence : nouvelle ligne ConfigurateurSignature reliée à
 *    l'avenant (changeOrderId), plan coté au dossier du projet. Idempotent.
 */
import { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { journal, ignorerErreur } from "@/lib/journal";
import { calculerMetre, type Metre, type Pertes } from "../metre";
import { changementsSignature, descriptionAvenant, type ChangementsSignature } from "../avenant";
import { comparerScenes } from "../scene/diff";
import { completerChoix, configSceneSchema, type Choix, type ConfigScene } from "../scene/schema";
import { texteChoix } from "../scene/client";
import type { FiniCatalogueEntree } from "../materials/catalogue";
import { planSvg } from "../plan-svg";
import { cleAvenant, libelleConceptionSignee } from "../signee";
import { catalogueOrg, chargerConfigurateur, choixDeLigne, ErreurConfigurateur } from "./service";
import { garderImage, lienConceptionSignee, signatureDeConfigurateur } from "./signature";
import { pertesOrg } from "./estimation";


/** Ce que l'avenant préparé fera devenir la référence une fois accepté. */
export interface LienAvenant {
  configurateurId: string;
  version: number;
  depuisVersion: number;
  choix: Choix;
  recap: string[];
  prepareLe: string;
}

function lireLien(v: unknown): LienAvenant | null {
  const l = v as LienAvenant | null;
  return l && typeof l === "object" && typeof l.configurateurId === "string" && Number.isInteger(l.version) ? l : null;
}

function metreOuNull(scene: ConfigScene, choix: Choix, catalogue: FiniCatalogueEntree[], pertes: Pertes): Metre | null {
  try {
    return calculerMetre(scene, choix, catalogue, pertes);
  } catch (e) {
    journal.warn(`[configurateur] métré impossible (avenant) : ${(e as Error).message}`);
    return null;
  }
}

export interface EtatApresSignature {
  versionSignee: number;
  versionCourante: number;
  /** Source de la référence : « SOU-… » ou « AV-… ». */
  reference: { numero: string | null; avenant: boolean; lien: string };
  /** D'où viennent les choix courants. */
  choixCourants: { genre: "client" | "reference"; le?: string };
  changements: ChangementsSignature;
  /** Avenants préparés depuis ce configurateur (le plus récent d'abord). */
  avenants: { id: string; numero: string; statut: string; version: number; signe: boolean }[];
  projectId: string | null;
}

async function avenantsDe(configurateurId: string) {
  const { db } = await prismaOrg();
  const cos = await db.changeOrder.findMany({
    where: { configurateur3d: { path: ["configurateurId"], equals: configurateurId } },
    orderBy: { createdAt: "desc" },
    select: { id: true, numero: true, status: true, signedAt: true, configurateur3d: true },
  });
  return cos
    .map((c) => ({ c, lien: lireLien(c.configurateur3d) }))
    .filter((x) => x.lien?.configurateurId === configurateurId)
    .map(({ c, lien }) => ({ id: c.id, numero: c.numero, statut: c.status as string, version: lien!.version, signe: !!c.signedAt }));
}

/** Changements depuis la référence signée. null = jamais signée (rien à montrer). */
export async function changementsApresSignature(configurateurId: string): Promise<EtatApresSignature | null> {
  const signee = await signatureDeConfigurateur(configurateurId);
  if (!signee) return null;
  const c = await chargerConfigurateur(configurateurId);
  if (!c) throw new ErreurConfigurateur("Configurateur introuvable.");
  const { db } = await prismaOrg();
  const [v, catalogue, pertes, envoi, avenants] = await Promise.all([
    db.configurateurVersion.findUnique({ where: { configurateurId_version: { configurateurId, version: signee.version } }, select: { scene: true } }),
    catalogueOrg({ inclureInactifs: true }),
    pertesOrg(),
    db.configurateurChoix.findFirst({ where: { configurateurId, createdAt: { gt: signee.createdAt } }, orderBy: { createdAt: "desc" } }),
    avenantsDe(configurateurId),
  ]);
  if (!v) throw new ErreurConfigurateur(`Version signée ${signee.version} introuvable dans l'historique.`);
  const sceneSignee = configSceneSchema.parse(v.scene);
  const choixSignes = completerChoix(sceneSignee, signee.choix);
  const choixCourants = envoi ? choixDeLigne(c.scene, envoi) : completerChoix(c.scene, signee.choix);
  const changements = changementsSignature({
    scene: signee.version === c.version ? [] : comparerScenes(sceneSignee, c.scene),
    recapAvant: texteChoix(sceneSignee, catalogue, choixSignes),
    recapApres: texteChoix(c.scene, catalogue, choixCourants),
    metreAvant: metreOuNull(sceneSignee, choixSignes, catalogue, pertes),
    metreApres: metreOuNull(c.scene, choixCourants, catalogue, pertes),
  });
  return {
    versionSignee: signee.version, versionCourante: c.version,
    reference: { numero: signee.numero, avenant: !!signee.avenantId, lien: signee.lien },
    choixCourants: envoi ? { genre: "client", le: envoi.createdAt.toISOString() } : { genre: "reference" },
    changements, avenants, projectId: signee.projectId ?? c.projectId ?? null,
  };
}

export interface ResultatAvenant {
  avenantId: string;
  numero: string;
  projectId: string;
  nouveau: boolean;
  description: string;
  version: number;
  depuisVersion: number;
}

/**
 * Crée le BROUILLON d'avenant (ou met à jour le brouillon déjà préparé depuis ce configurateur). Refusé sans
 * changement, sans projet, ou si l'avenant préparé est déjà envoyé / accepté (alors : nouveau brouillon).
 */
export async function preparerAvenantConfigurateur(configurateurId: string, acteur: { id: string; nom: string }): Promise<ResultatAvenant> {
  const etat = await changementsApresSignature(configurateurId);
  if (!etat) throw new ErreurConfigurateur("Ce configurateur n'a pas de version signée : rien à mettre en avenant.");
  if (etat.changements.aucun) throw new ErreurConfigurateur("Aucun changement depuis la version signée.");
  if (!etat.projectId) throw new ErreurConfigurateur("Aucun projet relié à la version signée : impossible de créer l'avenant.");
  const c = (await chargerConfigurateur(configurateurId))!;
  const { db, orgId } = await prismaOrg();
  const projet = await db.project.findUnique({ where: { id: etat.projectId }, select: { id: true, name: true, numero: true, responsableId: true } });
  if (!projet) throw new ErreurConfigurateur("Projet introuvable.");
  const description = descriptionAvenant(etat.changements, { titre: c.titre, versionSignee: etat.versionSignee, versionNouvelle: c.version });
  const catalogue = await catalogueOrg({ inclureInactifs: true });
  const envoi = etat.choixCourants.genre === "client"
    ? await db.configurateurChoix.findFirst({ where: { configurateurId }, orderBy: { createdAt: "desc" } })
    : null;
  const signee = (await signatureDeConfigurateur(configurateurId))!;
  const choix = envoi ? choixDeLigne(c.scene, envoi) : completerChoix(c.scene, signee.choix);
  const lien: LienAvenant = { configurateurId, version: c.version, depuisVersion: etat.versionSignee, choix, recap: texteChoix(c.scene, catalogue, choix), prepareLe: new Date().toISOString() };

  const brouillon = etat.avenants.find((a) => a.statut === "BROUILLON" && !a.signe);
  let id: string, numero: string;
  const prepa = lien as unknown as Prisma.InputJsonValue;
  if (brouillon) {
    await db.changeOrder.update({ where: { id: brouillon.id }, data: { description, configurateur3d: prepa } });
    ({ id, numero } = brouillon);
  } else {
    const { numeroAvenant } = await import("@/lib/projects/terrain");
    const existants = (await db.changeOrder.findMany({ where: { projectId: projet.id }, select: { numero: true } })).map((x) => x.numero);
    numero = numeroAvenant(projet.numero, existants);
    const av = await db.changeOrder.create({
      data: { organizationId: orgId, projectId: projet.id, numero, description, montant: new Prisma.Decimal(0), impactEcheancierJours: 0, status: "BROUILLON", creeParId: acteur.id, configurateur3d: prepa },
      select: { id: true },
    });
    id = av.id;
    await db.todo.create({
      data: {
        organizationId: orgId, projectId: projet.id, titre: `Chiffrer l'avenant ${numero} (changements à la conception 3D) — ${projet.name}`,
        description: `Préparé depuis le configurateur « ${c.titre} » par ${acteur.nom} (version signée ${etat.versionSignee} → version ${c.version}).\n\nChiffrer chaque ligne (montant avant taxes, fiche du projet, Avenants), puis l'envoyer au client pour signature. Une fois l'avenant accepté, la version ${c.version} devient la conception de référence.`,
        priorite: "HAUTE", statut: "A_FAIRE", echeance: new Date(Date.now() + 48 * 3_600_000), createdById: acteur.id,
        ...(projet.responsableId ? { assignedToId: projet.responsableId, assignations: { create: [{ organizationId: orgId, userId: projet.responsableId }] } } : {}),
      },
    }).catch(ignorerErreur("configurateur-avenant"));
  }
  await db.activity.create({
    data: { organizationId: orgId, type: "NOTE", contenu: `Avenant ${numero} ${brouillon ? "mis à jour" : "préparé"} (brouillon, à chiffrer) depuis le configurateur « ${c.titre} » : version signée ${etat.versionSignee} → version ${c.version}.`, projectId: projet.id },
  }).catch(ignorerErreur("configurateur-avenant"));
  journal.info(`[configurateur] ${configurateurId} : avenant ${numero} ${brouillon ? "mis à jour" : "créé"} (v${etat.versionSignee} → v${c.version})`);
  return { avenantId: id, numero, projectId: projet.id, nouveau: !brouillon, description, version: c.version, depuisVersion: etat.versionSignee };
}

export interface ResultatReference { id: string; configurateurId: string; version: number; numero: string; deja: boolean; lien: string }

/**
 * L'avenant est accepté : la version préparée devient la nouvelle conception de référence. null = avenant non préparé
 * depuis le configurateur, ou pas (encore) accepté. Idempotent. Plan coté au dossier du projet (au mieux).
 */
export async function referenceApresAvenant(changeOrderId: string): Promise<ResultatReference | null> {
  const { db, orgId } = await prismaOrg();
  const co = await db.changeOrder.findUnique({ where: { id: changeOrderId }, select: { id: true, numero: true, status: true, signedAt: true, projectId: true, configurateur3d: true } });
  const lien = lireLien(co?.configurateur3d);
  if (!co || !lien || (co.status !== "ACCEPTE" && !co.signedAt)) return null;
  const cle = cleAvenant(co.id);
  const deja = await db.configurateurSignature.findUnique({ where: { changeOrderId: co.id } });
  if (deja) return { id: deja.id, configurateurId: deja.configurateurId, version: deja.version, numero: co.numero, deja: true, lien: lienConceptionSignee(cle) };
  const v = await db.configurateurVersion.findUnique({ where: { configurateurId_version: { configurateurId: lien.configurateurId, version: lien.version } }, select: { scene: true } });
  if (!v) return null;
  const scene = configSceneSchema.parse(v.scene);
  const choix = completerChoix(scene, lien.choix);
  const c = await db.configurateur.findUnique({ where: { id: lien.configurateurId }, select: { titre: true, leadId: true, clientId: true } });
  let planDocumentId: string | null = null;
  try {
    const catalogue = await catalogueOrg({ inclureInactifs: true });
    const svg = planSvg(scene, choix, { client: true, catalogue, largeurPx: 1600, titre: `${libelleConceptionSignee(lien.version)}, avenant ${co.numero}` });
    const sharp = (await import("sharp")).default;
    const png = await sharp(Buffer.from(svg)).flatten({ background: "#ffffff" }).png({ compressionLevel: 9 }).toBuffer();
    planDocumentId = await garderImage(png, "image/png", `Plan coté de la conception v${lien.version} (avenant ${co.numero}).png`, { leadId: c?.leadId ?? null, clientId: c?.clientId ?? null, projectId: co.projectId });
  } catch (e) {
    journal.warn(`[configurateur] plan de la référence après avenant (${co.numero}) : ${(e as Error).message}`);
  }
  const ligne = await db.configurateurSignature.create({
    data: {
      organizationId: orgId, configurateurId: lien.configurateurId, changeOrderId: co.id, projectId: co.projectId, version: lien.version, choixId: null,
      choix: choix as unknown as Prisma.InputJsonValue, recapitulatif: lien.recap.join("\n"), imageDocumentIds: [], planDocumentId,
    },
  });
  await db.activity.create({
    data: { organizationId: orgId, type: "NOTE", contenu: `${libelleConceptionSignee(lien.version)} : nouvelle référence après l'acceptation de l'avenant ${co.numero} (configurateur « ${c?.titre ?? lien.configurateurId} », avant : version ${lien.depuisVersion}).`, projectId: co.projectId },
  }).catch(ignorerErreur("configurateur-avenant"));
  journal.info(`[configurateur] avenant ${co.numero} accepté : version ${lien.version} du configurateur ${lien.configurateurId} = nouvelle référence`);
  return { id: ligne.id, configurateurId: lien.configurateurId, version: lien.version, numero: co.numero, deja: false, lien: lienConceptionSignee(cle) };
}
