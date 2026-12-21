import { createElement } from "react";
import { NextResponse } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { refusFonction } from "@/lib/acces/garde";
import { currentUser } from "@/lib/session";
import { prismaOrg } from "@/lib/organisation/db";
import { entreprisePdf } from "@/lib/marque/serveur";
import { recordAudit } from "@/lib/audit";
import { estResponsableSst } from "@/lib/sst/regles";
import { compteurs, csvRegistre, dateHeureLisible, dateLisible, ligneRegistre, registre } from "@/lib/sst/lecture";
import { RegistreSstPdf, type RegistrePdfData } from "@/lib/sst/pdf";
import { jourQuebec } from "@/lib/projects/calendrier";

export const dynamic = "force-dynamic";

const JOUR = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Export du registre de santé-sécurité sur une période, pour un inspecteur (étape d). Responsables seulement
 * (SUPERADMIN / ADMIN / OFFICE), détails de santé compris.
 *   ?du=AAAA-MM-JJ&au=AAAA-MM-JJ&format=csv|pdf
 */
export async function GET(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const refus = await refusFonction("securite", request); // module 13 R6
  if (refus) return refus;
  if (!estResponsableSst(user.role)) return NextResponse.json({ error: "Réservé aux responsables" }, { status: 403 });

  const url = new URL(request.url);
  const du = url.searchParams.get("du") ?? "";
  const au = url.searchParams.get("au") ?? jourQuebec(new Date());
  if (!JOUR.test(du) || !JOUR.test(au) || du > au) return NextResponse.json({ error: "Période invalide (du et au, AAAA-MM-JJ)." }, { status: 400 });
  const format = url.searchParams.get("format") === "pdf" ? "pdf" : "csv";

  const lignes = (await registre(user, { du, au }, 5000)).sort((a, b) => a.numero - b.numero);
  await recordAudit({ entityType: "ORGANISATION", entityId: "registre-sst", action: "UPDATE", user, summary: `Registre SST exporté (${format.toUpperCase()}, ${du} au ${au}, ${lignes.length} entrées)` });
  const nom = `registre-sst-${du}-au-${au}`;

  if (format === "csv") {
    return new Response(csvRegistre(lignes.map((e) => ligneRegistre(e, true))), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${nom}.csv"`, "Cache-Control": "private, no-store" },
    });
  }

  const { db } = await prismaOrg();
  const notes = await db.registreSstNote.findMany({ where: { registreId: { in: lignes.map((e) => e.id) } }, orderBy: { createdAt: "asc" } });
  const c = compteurs(lignes);
  const data: RegistrePdfData = {
    entreprise: await entreprisePdf(undefined, "soumission"),
    periode: `${dateLisible(new Date(`${du}T12:00:00Z`))} au ${dateLisible(new Date(`${au}T12:00:00Z`))}`,
    imprimeLe: dateLisible(new Date()),
    compteurs: c,
    entrees: lignes.map((e) => {
      const l = ligneRegistre(e, true);
      return {
        ...l,
        signeeLe: e.signedAt ? dateHeureLisible(e.signedAt) : null,
        notes: notes.filter((n) => n.registreId === e.id).map((n) => ({ date: dateHeureLisible(n.createdAt), texte: n.texte })),
      };
    }),
  };
  const pdf = await renderToBuffer(createElement(RegistreSstPdf, { data }) as unknown as Parameters<typeof renderToBuffer>[0]);
  return new Response(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${nom}.pdf"`, "Cache-Control": "private, no-store" },
  });
}
