/**
 * Plan 25 : images du PDF détaillé, chargées au moment de produire le PDF (rien n'est copié à part : une régénération
 * reprend les vues à jour). Tout est « au mieux » : une image introuvable est simplement absente, et le modèle ne
 * l'imprime pas (jamais de cadre vide).
 *
 * - configurateur : la vue `ref` du configurateur `configurateurId` (sinon le plus récent lié à l'estimation, au lead ou au
 *   client), avec les choix du dernier envoi du client (comme « Votre conception ») ; rendue par le service crm-rendu3d
 *   (scène seule : ni étiquettes ni menu), sinon la capture de la version.
 * - rendu / fichier : le Document du dossier.
 * - photos du dossier (annexe) quand `photosAvant` n'est pas donné : photos du lead (6 au plus, les plus anciennes = « avant »).
 */
import sharp from "sharp";
import { prismaOrg } from "@/lib/organisation/db";
import { stockage } from "@/lib/storage";
import { journal } from "@/lib/journal";
import type { SoumissionDraft } from "@/lib/soumission-ai";
import { lireContenu, type ImagePdf } from "./contenu-pdf";
import { cleImage, type ImageModele } from "./modele-detaille";

async function jpeg(octets: Buffer | Uint8Array): Promise<Buffer | null> {
  try {
    return await sharp(Buffer.from(octets)).rotate().flatten({ background: "#ffffff" }).resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
  } catch {
    return null;
  }
}

/** Vues d'un configurateur, avec les choix du dernier envoi du client (sinon ceux de départ). */
async function vuesConfigurateur(id: string, vues: string[]): Promise<Map<string, Buffer>> {
  const out = new Map<string, Buffer>();
  const { db } = await prismaOrg();
  const c = await db.configurateur.findFirst({ where: { id }, select: { id: true, version: true } });
  if (!c) return out;
  const [{ envoiAFiger }, svc, schema] = await Promise.all([import("@/lib/configurateur-3d/signee"), import("@/lib/configurateur-3d/serveur/service"), import("@/lib/configurateur-3d/scene/schema")]);
  const envois = await db.configurateurChoix.findMany({ where: { configurateurId: id }, orderBy: { createdAt: "desc" }, take: 50, include: { partage: { select: { versionFigee: true } } } });
  const envoi = envoiAFiger(envois);
  const version = envoi?.partage.versionFigee ?? c.version;
  const v = await db.configurateurVersion.findUnique({ where: { configurateurId_version: { configurateurId: id, version } }, select: { scene: true } });
  if (!v) return out;
  const scene = schema.configSceneSchema.parse(v.scene);
  const choix = envoi ? schema.completerChoix(scene, svc.choixDeLigne(scene, envoi)) : schema.choixParDefaut(scene);
  const { memesChoix } = await import("@/lib/configurateur-3d/conception-soumission");
  const defaut = memesChoix(choix, schema.choixParDefaut(scene));
  if (!defaut) {
    try {
      const { rendreSurServeur } = await import("@/lib/configurateur-3d/serveur/rendu-gpu");
      const r = await rendreSurServeur(id, vues.map((vue) => ({ vue })), { choix, scene });
      for (const im of r?.images ?? []) { const j = await jpeg(im.png); if (j) out.set(im.vue, j); }
    } catch (e) {
      journal.warn(`[soumission détaillée] vues non rendues (configurateur ${id}) : ${(e as Error).message}`);
    }
  }
  for (const vue of vues.filter((x) => !out.has(x))) {
    const cap = (await svc.captureDeVersion(id, vue, version).catch(() => null)) ?? (await svc.captureDeVersion(id, vue, c.version).catch(() => null));
    const j = cap ? await jpeg(cap.octets) : null;
    if (j) out.set(vue, j);
  }
  return out;
}

export async function chargerImagesDetaille(
  draft: SoumissionDraft,
  src: { estimateId?: string | null; leadId?: string | null; clientId?: string | null },
): Promise<{ images: Record<string, Buffer>; photosDossier: ImageModele[] }> {
  const c = lireContenu(draft.contenu ?? null);
  const images: Record<string, Buffer> = {};
  const toutes: ImagePdf[] = [
    ...(c?.soumission?.imageCouverture ? [c.soumission.imageCouverture] : []),
    ...(c?.soumission?.photosAvant ?? []),
    ...Object.values(c?.options ?? {}).flatMap((o) => o.images ?? []),
  ];
  const { db } = await prismaOrg();

  // Configurateurs : regroupés pour un seul rendu par configurateur.
  const parConfig = new Map<string, Set<string>>();
  let lie: string | null | undefined;
  for (const im of toutes.filter((x) => x.source === "configurateur")) {
    let id = im.configurateurId ?? null;
    if (!id) {
      if (lie === undefined) {
        const { configurateurLie } = await import("@/lib/configurateur-3d/serveur/conception-soumission");
        lie = (await configurateurLie(src).catch(() => null))?.id ?? null;
      }
      id = lie;
    }
    if (!id) continue;
    parConfig.set(id, new Set([...(parConfig.get(id) ?? []), im.ref]));
  }
  for (const [id, vues] of parConfig) {
    const rendues = await vuesConfigurateur(id, [...vues]).catch(() => new Map<string, Buffer>());
    for (const im of toutes.filter((x) => x.source === "configurateur" && (x.configurateurId ?? lie) === id)) {
      const b = rendues.get(im.ref);
      if (b) images[cleImage(im)] = b;
    }
  }

  // Rendus et photos du dossier.
  for (const im of toutes.filter((x) => x.source !== "configurateur")) {
    const doc = await db.document.findFirst({ where: { id: im.ref }, select: { cheminFichier: true } }).catch(() => null);
    const brut = doc ? await stockage().get(doc.cheminFichier).catch(() => null) : null;
    const j = brut ? await jpeg(brut as Buffer) : null;
    if (j) images[cleImage(im)] = j;
    else journal.warn(`[soumission détaillée] image ${im.source} ${im.ref} illisible, sautée`);
  }

  // Annexe par défaut : photos du lead.
  const photosDossier: ImageModele[] = [];
  if (!c?.soumission?.photosAvant?.length && src.leadId) {
    const docs = await db.document.findMany({ where: { leadId: src.leadId, categorie: "PHOTO", type: { startsWith: "image/" } }, orderBy: { createdAt: "asc" }, take: 6, select: { id: true, cheminFichier: true } });
    for (const d of docs) {
      const brut = await stockage().get(d.cheminFichier).catch(() => null);
      const j = brut ? await jpeg(brut as Buffer) : null;
      if (!j) continue;
      const cle = cleImage({ source: "fichier", ref: d.id });
      images[cle] = j;
      photosDossier.push({ cle, legende: null });
    }
  }
  return { images, photosDossier };
}
