import { NextResponse } from "next/server";
import { adminConsoleOuNull } from "@/lib/console/garde";
import { journaliserPlateforme } from "@/lib/console/journal";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { exportTelechargeable } from "@/lib/organisation/export";
import { estIdOrganisation } from "@/lib/storage";
import { servirFichier } from "@/lib/file-serve";

export const dynamic = "force-dynamic";

/** Console (module 13 R17) : téléchargement de l'export complet d'une entreprise — SUPER_ADMIN, journalisé (immuable). */
export async function GET(_request: Request, { params }: { params: { org: string; id: string } }) {
  const admin = await adminConsoleOuNull();
  if (!admin || admin.platformRole !== "SUPER_ADMIN") return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  if (!estIdOrganisation(params.org)) return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  const e = await exportTelechargeable(params.org, params.id);
  if (!e?.cle) return NextResponse.json({ error: "Export introuvable ou expiré" }, { status: 404 });
  await journaliserPlateforme({ admin, orgCibleId: params.org, ressource: "export", ressourceId: e.id, action: "TELECHARGEMENT", details: "Export complet téléchargé (console)" });
  return avecOrganisation(params.org, () => servirFichier(e.cle!, { type: "application/zip", filename: `export-${params.org}-${e.createdAt.toISOString().slice(0, 10)}.zip`, download: true }));
}
