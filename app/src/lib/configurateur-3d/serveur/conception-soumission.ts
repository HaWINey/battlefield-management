/**
 * Soumission illustrée (G3), côté serveur : prépare la section « Votre conception » d'une soumission liée à un
 * configurateur (celui de l'estimation, sinon le plus récent du lead, sinon du client) et charge ses images pour le PDF.
 *
 * Version et choix : ceux du DERNIER envoi du client (le plus récent appliqué par l'équipe, sinon le plus récent, comme
 * la version signée), sinon la version courante avec ses choix de départ. Vues : captures de la version quand les choix
 * sont ceux de départ, sinon rendues par la carte du serveur avec les choix du client (serveur/rendu-gpu.ts) ; à défaut,
 * l'image envoyée par le client. Image réaliste : celle enregistrée pour la version, si elle existe. Les images sont
 * COPIÉES au stockage (JPEG 1600 px) : les captures du configurateur sont remplacées à chaque version.
 * Tout est « au mieux » : une image manquante ne bloque jamais la soumission.
 */

import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { prismaOrg } from "@/lib/organisation/db";
import { stockage, nouvelleCle } from "@/lib/storage";
import { journal } from "@/lib/journal";
import { choixParDefaut, completerChoix, configSceneSchema, type Choix } from "../scene/schema";
import { texteChoix } from "../scene/client";
import { envoiAFiger } from "../signee";
import { captureDeVersion, catalogueOrg, choixDeLigne } from "./service";
import {
  clesConception, correspondancesOptions, MAX_LIGNES_RECAP, MAX_VUES_CONCEPTION, memesChoix, type ConceptionSoumission, type ImageConception,
} from "../conception-soumission";

/** Configurateur lié : celui de l'estimation, sinon le plus récent du lead, sinon du client (jamais archivé). */
export async function configurateurLie(src: { estimateId?: string | null; leadId?: string | null; clientId?: string | null }) {
  const { db } = await prismaOrg();
  const actifs = { statut: { not: "ARCHIVE" as const } };
  for (const where of [src.estimateId ? { estimateId: src.estimateId } : null, src.leadId ? { leadId: src.leadId } : null, src.clientId ? { clientId: src.clientId } : null]) {
    if (!where) continue;
    const c = await db.configurateur.findFirst({ where: { ...where, ...actifs }, orderBy: { updatedAt: "desc" }, select: { id: true, titre: true, version: true } });
    if (c) return c;
  }
  return null;
}

async function garderJpeg(octets: Buffer, configurateurId: string, nom: string): Promise<string | null> {
  try {
    const jpeg = await sharp(octets).flatten({ background: "#ffffff" }).resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
    const cle = await nouvelleCle(`soumissions/conception/${configurateurId}-${nom}-${randomUUID()}.jpg`);
    await stockage().put(cle, jpeg, "image/jpeg");
    return cle;
  } catch (e) {
    journal.warn(`[soumission] image de conception non gardée (${nom}) : ${(e as Error).message}`);
    return null;
  }
}

/**
 * Prépare la conception d'une soumission (images copiées au stockage). null = aucun configurateur lié, ou rien à montrer.
 * `options` : options de la soumission (numéro, titre), pour la correspondance avec les combinaisons du client.
 */
export async function conceptionPourSoumission(
  src: { estimateId?: string | null; leadId?: string | null; clientId?: string | null },
  options: { numero: number; titre: string }[] = [],
  opts: { rendre?: boolean } = {},
): Promise<ConceptionSoumission | null> {
  const c = await configurateurLie(src);
  if (!c) return null;
  const { db } = await prismaOrg();
  const envois = await db.configurateurChoix.findMany({ where: { configurateurId: c.id }, orderBy: { createdAt: "desc" }, take: 50, include: { partage: { select: { versionFigee: true } } } });
  const envoi = envoiAFiger(envois);
  const version = envoi?.partage.versionFigee ?? c.version;
  const v = await db.configurateurVersion.findUnique({ where: { configurateurId_version: { configurateurId: c.id, version } }, select: { scene: true } });
  if (!v) return null;
  const scene = configSceneSchema.parse(v.scene);
  const choix: Choix = envoi ? completerChoix(scene, choixDeLigne(scene, envoi)) : choixParDefaut(scene);
  const catalogue = await catalogueOrg({ inclureInactifs: true });
  const recap = texteChoix(scene, catalogue, choix).slice(0, MAX_LIGNES_RECAP);

  // combinaisons envoyées ensemble (« Option A, B, C » : même lien, à quelques secondes) → options de la soumission
  const groupe = envoi
    ? envois.filter((e) => e.partageId === envoi.partageId && Math.abs(e.createdAt.getTime() - envoi.createdAt.getTime()) < 15_000).sort((a, b) => (a.libelle ?? "").localeCompare(b.libelle ?? "") || a.createdAt.getTime() - b.createdAt.getTime())
    : [];
  const correspondances = groupe.length > 1
    ? correspondancesOptions(options, groupe.map((e) => ({ libelle: e.libelle, recap: texteChoix(scene, catalogue, completerChoix(scene, choixDeLigne(scene, e))) })))
    : [];

  // vues 3D : captures de départ si les choix sont ceux de départ, sinon rendues avec les choix du client
  const vuesScene = scene.vues.filter((x) => x.visibleClient !== false).slice(0, MAX_VUES_CONCEPTION);
  const defaut = memesChoix(choix, choixParDefaut(scene));
  const images: { vue: string; octets: Buffer }[] = [];
  if (defaut) {
    for (const x of vuesScene) {
      const cap = await captureDeVersion(c.id, x.id, version).catch(() => null);
      if (cap) images.push({ vue: x.id, octets: cap.octets });
    }
  }
  if (images.length < vuesScene.length && opts.rendre !== false && vuesScene.length) {
    try {
      const { rendreSurServeur } = await import("./rendu-gpu");
      const manquantes = vuesScene.filter((x) => !images.some((i) => i.vue === x.id));
      const r = await rendreSurServeur(c.id, manquantes.map((x) => ({ vue: x.id })), { choix, scene });
      for (const im of r?.images ?? []) images.push({ vue: im.vue, octets: im.png });
    } catch (e) {
      journal.warn(`[soumission] vues de conception non rendues (configurateur ${c.id}) : ${(e as Error).message}`);
    }
  }
  const vues: ImageConception[] = [];
  for (const x of vuesScene) {
    const im = images.find((i) => i.vue === x.id);
    if (!im) continue;
    const cle = await garderJpeg(im.octets, c.id, x.id);
    if (cle) vues.push({ cle, legende: x.titre });
  }
  // aucune vue : l'image que le client a envoyée avec ses choix
  if (!vues.length && envoi?.imageDocumentId) {
    const doc = await db.document.findUnique({ where: { id: envoi.imageDocumentId }, select: { cheminFichier: true } }).catch(() => null);
    const octets = doc ? await stockage().get(doc.cheminFichier).catch(() => null) : null;
    const cle = octets ? await garderJpeg(Buffer.from(octets), c.id, "client") : null;
    if (cle) vues.push({ cle, legende: "Vos choix" });
  }
  let realiste: ImageConception | null = null;
  const { VUE_IMAGE_REALISTE } = await import("./rendu-gpu");
  const rea = await captureDeVersion(c.id, VUE_IMAGE_REALISTE, version).catch(() => null);
  if (rea && defaut) {
    const cle = await garderJpeg(rea.octets, c.id, "realiste");
    if (cle) realiste = { cle, legende: "Image réaliste" };
  }
  if (!vues.length && !realiste && !recap.length) return null;
  return { configurateurId: c.id, version, titre: c.titre, source: envoi ? "client" : "defaut", vues, realiste, recap, correspondances };
}

/** Images d'une conception prêtes pour le PDF (JPEG réduit). Une image illisible est sautée. */
export interface ConceptionPdf {
  titre: string;
  vues: { src: Buffer; legende: string }[];
  realiste: { src: Buffer; legende: string } | null;
  recap: string[];
  correspondances: ConceptionSoumission["correspondances"];
}

export async function chargerConceptionPdf(c: ConceptionSoumission | null | undefined): Promise<ConceptionPdf | null> {
  if (!c) return null;
  type ImagePdf = { src: Buffer; legende: string };
  const lire = async (im: ImageConception): Promise<ImagePdf | null> => {
    try {
      const brut = await stockage().get(im.cle);
      return brut ? { src: Buffer.from(brut), legende: im.legende } : null;
    } catch (e) {
      journal.warn("[soumission] image de conception illisible, sautée", { cle: im.cle, erreur: (e as Error).message });
      return null;
    }
  };
  const vues = (await Promise.all(c.vues.map(lire))).filter((x): x is ImagePdf => !!x);
  const realiste = c.realiste ? await lire(c.realiste) : null;
  if (!vues.length && !realiste && !c.recap.length) return null;
  return { titre: c.titre, vues, realiste, recap: c.recap, correspondances: c.correspondances };
}

/** Efface les copies d'une ancienne conception (après une régénération réussie), sauf celles encore utilisées. */
export async function effacerConception(ancienne: ConceptionSoumission | null | undefined, nouvelle: ConceptionSoumission | null | undefined): Promise<void> {
  const garder = new Set(clesConception(nouvelle));
  for (const cle of clesConception(ancienne)) if (!garder.has(cle)) await stockage().delete(cle).catch(() => undefined);
}
