import { NextResponse } from "next/server";
import { adminConsoleOuNull } from "@/lib/console/garde";
import { journaliserPlateforme } from "@/lib/console/journal";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { retroactionDe } from "@/lib/retroaction/retroaction";
import { estIdOrganisation } from "@/lib/storage";
import { servirFichier } from "@/lib/file-serve";

export const dynamic = "force-dynamic";

/** Console (module 13 R26) : capture d'écran d'un signalement — console de la plateforme seulement, journalisé. */
export async function GET(_request: Request, { params }: { params: { org: string; id: string } }) {
  const admin = await adminConsoleOuNull();
  if (!admin) return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  if (!estIdOrganisation(params.org)) return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  const f = await retroactionDe(params.org, params.id);
  if (!f?.captureCle) return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  await journaliserPlateforme({ admin, orgCibleId: params.org, ressource: "retroaction", ressourceId: f.id, action: "CONSULTATION", details: "Capture d'un signalement" });
  return avecOrganisation(params.org, () => servirFichier(f.captureCle!, { type: f.captureType ?? "image/png", filename: f.captureNom ?? "capture.png" }));
}
