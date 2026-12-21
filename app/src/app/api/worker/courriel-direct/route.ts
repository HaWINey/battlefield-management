import { journal } from "@/lib/journal";
import { NextResponse } from "next/server";
import { verifierCourrielsDirects } from "@/lib/courriel-direct";
import { appelInterneValide } from "@/lib/securite/secret";
import { tacheOperatrice } from "@/lib/organisation/taches";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Cron hôte (toutes les 5 min) : demandes de clients écrites directement à la boîte de l'entreprise → leads. */
export async function POST(request: Request) {
  if (!appelInterneValide(request)) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }
  try {
    // Boîte info@ de Exemple : organisation opératrice seulement (module 13 R1).
    const r = await tacheOperatrice(() => verifierCourrielsDirects());
    if (r.leads.length || r.erreurs) journal.info("[courriel-direct]", JSON.stringify(r));
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    journal.error("[courriel-direct] Erreur:", (e as Error).message);
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
}
