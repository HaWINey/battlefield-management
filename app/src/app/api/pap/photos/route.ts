/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T2.2, T2.5) — POST /api/pap/photos (multipart : leadId, photo) → { ok, id } :
 * photo du terrain prise par le vendeur, jointe à un de SES leads (gestion : tout lead). Le vendeur n'a pas accès à
 * /api/upload : cette route est sa seule porte d'envoi. La photo est RÉ-ENCODÉE en JPEG (lib/portail/photos.ts :
 * type reconnu sur le contenu, métadonnées et position GPS retirées). 10 photos au plus par lead.
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { refusFonction } from "@/lib/acces/garde";
import { contextePap, erreur } from "@/lib/pap/api";
import { preparerPhoto, TAILLE_MAX_PHOTO } from "@/lib/portail/photos";
import { nouvelleCle, stockage } from "@/lib/storage";
import { creerDocumentTeleverse, nomInterne } from "@/lib/fichiers/televersement";

export const dynamic = "force-dynamic";
const MAX_PAR_LEAD = 10;

export async function POST(req: Request) {
  const ctx = await contextePap("terrain");
  if (ctx instanceof Response) return ctx;
  const refus = await refusFonction("porte_a_porte", req, ctx.orgId);
  if (refus) return refus;
  if ((Number(req.headers.get("content-length")) || 0) > TAILLE_MAX_PHOTO + 100_000) return erreur("Photo trop lourde (15 Mo au plus).", 413);
  const form = await req.formData().catch(() => null);
  const leadId = form?.get("leadId");
  const photo = form?.get("photo");
  if (typeof leadId !== "string" || !leadId || !(photo instanceof Blob)) return erreur("Champs attendus : leadId, photo.");
  const db = prismaPourOrg(prisma, ctx.orgId);
  const lead = await db.lead.findFirst({ where: { id: leadId, organizationId: ctx.orgId }, select: { id: true, vendeurPapId: true } });
  if (!lead || (!ctx.gestion && lead.vendeurPapId !== ctx.user.id)) return erreur("Lead introuvable.", 404);
  if ((await db.document.count({ where: { leadId, uploadedById: ctx.user.id } })) >= MAX_PAR_LEAD) return erreur(`Au plus ${MAX_PAR_LEAD} photos par lead.`, 429);
  const p = await preparerPhoto(Buffer.from(await photo.arrayBuffer()));
  if (!p.ok) return erreur(p.erreur);
  const storedName = await nouvelleCle(nomInterne("terrain.jpg"), ctx.orgId);
  await stockage(ctx.orgId).put(storedName, p.jpeg, "image/jpeg");
  const doc = await creerDocumentTeleverse({
    storedName,
    nom: "Photo du terrain (porte-à-porte).jpg",
    type: "image/jpeg",
    taille: p.jpeg.length,
    liens: { clientId: null, projectId: null, scheduleTaskId: null, dailyLogId: null, folderId: null, leadId, categorie: "PHOTO" },
    userId: ctx.user.id,
    prisLe: p.prisLe,
    orgId: ctx.orgId,
  });
  return NextResponse.json({ ok: true, id: doc.id });
}
