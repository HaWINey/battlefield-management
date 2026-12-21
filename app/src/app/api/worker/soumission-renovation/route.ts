import { journal } from "@/lib/journal";
import { NextResponse } from "next/server";
import { importerAchatsSoumissionRenovation } from "@/lib/soumission-renovation";
import { appelInterneValide } from "@/lib/securite/secret";
import { tacheOperatrice } from "@/lib/organisation/taches";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Cron hôte (toutes les 5 min) : leads achetés sur SoumissionRénovation → nouveaux leads. */
export async function POST(request: Request) {
  if (!appelInterneValide(request)) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }
  try {
    // Leads achetés par Exemple (boîte info@) : organisation opératrice seulement (module 13 R1).
    const r = await tacheOperatrice(() => importerAchatsSoumissionRenovation());
    if (r.crees.length || r.illisibles.length) journal.info("[soumission-renovation]", JSON.stringify(r));
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    journal.error("[soumission-renovation] Erreur:", (e as Error).message);
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
}
