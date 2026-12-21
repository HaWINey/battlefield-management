import { NextResponse } from "next/server";
import { etatSante } from "@/lib/sante";
import { appelInterneValide } from "@/lib/securite/secret";

export const dynamic = "force-dynamic";

/**
 * Santé du CRM.
 *  - public (healthcheck Docker, Cloudflare) : { ok } seulement — 200 si la base répond, 503 sinon ;
 *  - avec x-worker-secret (surveillance, scripts/surveillance-crm.sh) : détail complet
 *    (file de tâches, intégrations) ; `ok` = aucun problème détecté.
 */
export async function GET(request: Request) {
  const etat = await etatSante();
  if (!appelInterneValide(request)) {
    return NextResponse.json({ ok: etat.base }, { status: etat.base ? 200 : 503 });
  }
  return NextResponse.json(etat, { status: etat.base ? 200 : 503 });
}
