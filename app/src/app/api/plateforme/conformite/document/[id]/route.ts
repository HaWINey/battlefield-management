import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { adminConsoleOuNull } from "@/lib/console/garde";
import { COOKIE_CONFORMITE, ConformiteRefusee, documentPourTelechargement } from "@/lib/console/conformite";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { cleTeleversement } from "@/lib/storage";
import { servirFichier } from "@/lib/file-serve";

export const dynamic = "force-dynamic";

/** Mode Conformité (R5) : téléchargement d'un document d'une entreprise — motif obligatoire, journalisé (immuable). */
export async function GET(request: Request, { params }: { params: { id: string } }) {
  const admin = await adminConsoleOuNull();
  if (!admin) return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  const url = new URL(request.url);
  const org = url.searchParams.get("org") ?? "";
  try {
    const doc = await documentPourTelechargement(admin, cookies().get(COOKIE_CONFORMITE)?.value, org, params.id, url.searchParams.get("motif"));
    return await avecOrganisation(org, () =>
      servirFichier(cleTeleversement(doc.cheminFichier), { type: doc.type || "application/octet-stream", filename: doc.nom, download: true }),
    );
  } catch (e) {
    if (e instanceof ConformiteRefusee) return NextResponse.json({ error: e.message }, { status: 403 });
    throw e;
  }
}
