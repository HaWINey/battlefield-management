/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T2.12) — GET /api/pap/photos/<documentId> : photo RÉDUITE (webp 800 px,
 * métadonnées retirées, donc sans position GPS) d'un chantier « Près d'ici », pour l'appli vendeur.
 * Servie SEULEMENT si le document est une image liée à un PROJET dont le client a accepté que ses photos servent de
 * référence (Client.photosReference). Jamais le nom du fichier, du client ni l'adresse. Vendeur : seulement un chantier
 * à 1,5 km au plus d'un de SES territoires. Gardes : contextePap + fonction porte_a_porte, comme les autres routes.
 */
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { refusFonction } from "@/lib/acces/garde";
import { contextePap, erreur } from "@/lib/pap/api";
import { listerTerritoires } from "@/lib/pap/territoires";
import { boitePolygone } from "@/lib/pap/position";
import { cleTeleversement } from "@/lib/storage";
import { miniature, servirFichier } from "@/lib/file-serve";
import { estHeic, versionAffichable } from "@/lib/images/heic";
import { journal } from "@/lib/journal";

export const dynamic = "force-dynamic";
/** Marge autour d'un territoire (≈ 1,5 km) pour les chantiers « Près d'ici ». */
const MARGE_LAT = 0.0135;
const MARGE_LNG = 0.02;
const LARGEUR = 800;

export async function GET(req: Request, { params }: { params: { id: string } }) {
  const ctx = await contextePap("terrain");
  if (ctx instanceof Response) return ctx;
  const refus = await refusFonction("porte_a_porte", req, ctx.orgId);
  if (refus) return refus;
  const id = params.id ?? "";
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return erreur("Identifiant invalide.");
  const doc = await prismaPourOrg(prisma, ctx.orgId).document.findFirst({
    where: { id, organizationId: ctx.orgId, type: { startsWith: "image/" }, projectId: { not: null }, project: { client: { photosReference: true } } },
    select: { id: true, type: true, cheminFichier: true, project: { select: { lat: true, lng: true } } },
  });
  if (!doc) return erreur("Photo introuvable.", 404);
  if (!ctx.gestion) {
    const { lat, lng } = doc.project ?? {};
    if (typeof lat !== "number" || typeof lng !== "number") return erreur("Photo introuvable.", 404);
    const territoires = await listerTerritoires(ctx.orgId, { vendeurId: ctx.user.id });
    const proche = territoires.some((t) => {
      const b = boitePolygone(t.polygone);
      return lat >= b.minLat - MARGE_LAT && lat <= b.maxLat + MARGE_LAT && lng >= b.minLng - MARGE_LNG && lng <= b.maxLng + MARGE_LNG;
    });
    if (!proche) return erreur("Photo introuvable.", 404);
  }
  try {
    let cle = cleTeleversement(doc.cheminFichier);
    if (estHeic(doc.type, doc.cheminFichier)) cle = await versionAffichable(doc.cheminFichier);
    const reduite = await miniature(cle, doc.id, LARGEUR);
    const r = await servirFichier(reduite, { type: "image/webp", filename: "chantier.webp" });
    r.headers.set("cache-control", "private, max-age=86400");
    return r;
  } catch (e) {
    journal.warn(`[pap] photo « près d'ici » ${doc.id} illisible`, e);
    return erreur("Photo illisible.", 422);
  }
}
