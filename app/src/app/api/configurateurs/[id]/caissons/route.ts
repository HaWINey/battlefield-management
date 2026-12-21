import { createElement } from "react";
import { NextResponse } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { auth } from "@/auth";
import { refusFonction } from "@/lib/acces/garde";
import { journal } from "@/lib/journal";
import { formatDate } from "@/lib/utils";
import { ErreurConfigurateur } from "@/lib/configurateur-3d/serveur/service";
import { csvCaissons } from "@/lib/configurateur-3d/caissons-ebeniste";

export const dynamic = "force-dynamic";

const ROLES_AUTORISES = ["SUPERADMIN", "ADMIN", "OFFICE"];

/**
 * Export pour l'ébéniste (H4) : liste des caissons du configurateur, équipe seulement.
 *   ?format=csv|pdf          (défaut pdf)
 *   ?variante=interne|anonyme  interne = titre et client (pour l'admin) ; anonyme = pièce et secteur seulement (ébéniste)
 *   ?version=N  ?secteur=Ville
 */
export async function GET(request: Request, { params }: { params: { id: string } }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const refus = await refusFonction("fiches", request);
  if (refus) return refus;
  if (!ROLES_AUTORISES.includes(session.user.role)) return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
  const url = new URL(request.url);
  const format = url.searchParams.get("format") === "csv" ? "csv" : "pdf";
  const variante = url.searchParams.get("variante") === "anonyme" ? "anonyme" : "interne";
  const version = Number(url.searchParams.get("version")) || null;
  try {
    const { exportEbeniste } = await import("@/lib/configurateur-3d/serveur/chantier");
    const r = await exportEbeniste(params.id, { variante, version, secteur: url.searchParams.get("secteur") });
    const nom = `caissons-v${r.version}${variante === "anonyme" ? "-ebeniste" : "-interne"}`;
    if (format === "csv") {
      return new NextResponse(csvCaissons(r.liste, r.entete), {
        headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${nom}.csv"`, "Cache-Control": "no-store" },
      });
    }
    const { CaissonsPdf } = await import("@/lib/pdf/caissons-pdf");
    const element = createElement(CaissonsPdf, { data: { entete: r.entete, liste: r.liste, imprimeLe: formatDate(new Date()) } }) as unknown as Parameters<typeof renderToBuffer>[0];
    const buffer = await renderToBuffer(element);
    return new NextResponse(new Uint8Array(buffer), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${nom}.pdf"`, "Cache-Control": "no-store" },
    });
  } catch (e) {
    if (e instanceof ErreurConfigurateur) return NextResponse.json({ error: e.message }, { status: 400 });
    journal.error("[configurateur] export des caissons :", e);
    return NextResponse.json({ error: "Export impossible." }, { status: 500 });
  }
}
