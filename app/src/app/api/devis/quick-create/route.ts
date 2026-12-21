import { refusFonction } from "@/lib/acces/garde";
import { journal } from "@/lib/journal";
import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { auth } from "@/auth";
import { prismaOrg } from "@/lib/organisation/db";
import { nouvelleCle, stockage } from "@/lib/storage";
import { extractFromPdf } from "@/lib/pdf-extract";
import { avecNumeroDevis, messageEchecCreationDevis } from "@/lib/devis-numero";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const D = (v: number) => new Prisma.Decimal(v);

/** Crée un devis lié à un lead ou à un projet. Si un PDF est fourni (multipart), on extrait les montants. */
export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }
  const refusAcces = await refusFonction("soumissions", request); // module 13 R6
  if (refusAcces) return refusAcces;
  if (!["SUPERADMIN", "ADMIN", "OFFICE"].includes(session.user.role as string)) {
    return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
  }

  const contentType = request.headers.get("content-type") ?? "";
  let leadId: string;
  let projectId: string;
  let pdfBuffer: Buffer | null = null;
  let pdfFileName: string | null = null;

  if (contentType.includes("multipart/form-data")) {
    const fd = await request.formData();
    leadId = (fd.get("leadId") as string) ?? "";
    projectId = (fd.get("projectId") as string) ?? "";
    const file = fd.get("file");
    if (file instanceof File && file.size > 0) {
      pdfBuffer = Buffer.from(await file.arrayBuffer());
      pdfFileName = file.name;
    }
  } else {
    const body = await request.json();
    leadId = body.leadId ?? "";
    projectId = body.projectId ?? "";
  }

  if (!leadId && !projectId) {
    return NextResponse.json({ error: "leadId ou projectId requis" }, { status: 400 });
  }

  let clientId: string | null = null;
  if (leadId) {
    const lead = await (await prismaOrg()).db.lead.findUnique({ where: { id: leadId } });
    if (!lead) {
      return NextResponse.json({ error: "Lead introuvable" }, { status: 404 });
    }
    clientId = lead.clientId;
  } else {
    const project = await (await prismaOrg()).db.project.findUnique({ where: { id: projectId } });
    if (!project) {
      return NextResponse.json({ error: "Projet introuvable" }, { status: 404 });
    }
    clientId = project.clientId;
  }

  // Extraire les montants du PDF si fourni
  let extracted: Awaited<ReturnType<typeof extractFromPdf>> = null;
  let storedPdf: string | null = null;

  if (pdfBuffer) {
    // Sauvegarder le PDF
    storedPdf = await nouvelleCle(`${randomUUID()}.pdf`);
    await stockage().put(storedPdf, pdfBuffer, "application/pdf");

    // Extraction IA (non bloquant si échec)
    extracted = await extractFromPdf(pdfBuffer);
  }

  // Créer le devis : numéro (plus grand de l'année + 1) attribué dans la même transaction.
  // Échec → fichier PDF effacé, message en français, rien en base.
  let quote;
  try {
    quote = await avecNumeroDevis((tx, numero, organizationId) => tx.quote.create({
    data: {
      organizationId,
      numero,
      leadId: leadId || null,
      projectId: projectId || null,
      clientId,
      status: "ENVOYE",
      notes: extracted?.notes ?? "Soumission PDF jointe",
      sousTotal: D(extracted?.sousTotal ?? 0),
      tps: D(extracted?.tps ?? 0),
      tvq: D(extracted?.tvq ?? 0),
      total: D(extracted?.total ?? 0),
      pdfCustomPath: storedPdf,
      lignes: extracted?.lignes?.length
        ? {
            create: extracted.lignes.map((l, i) => ({
              organizationId,
              description: l.description,
              quantite: new Prisma.Decimal(l.quantite || 1),
              prixUnitaire: new Prisma.Decimal(l.prixUnitaire || 0),
              montant: new Prisma.Decimal(l.montant || 0),
              ordre: i,
            })),
          }
        : undefined,
    },
    }));
  } catch (e) {
    if (storedPdf) {
      await stockage().delete(storedPdf).catch(() => undefined);
    }
    journal.error("[devis] création par PDF téléversé échouée :", e);
    return NextResponse.json({ error: messageEchecCreationDevis(e) }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    id: quote.id,
    numero: quote.numero,
    extracted: !!extracted,
    total: extracted?.total ?? 0,
  });
}
