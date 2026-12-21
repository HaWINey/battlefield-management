import { journal } from "@/lib/journal";
import { NextResponse } from "next/server";
import { enregistrerSignal } from "@/server/site-stats";
import { appelInterneValide } from "@/lib/securite/secret";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { journaliserCanalInconnu, orgDuSiteWeb } from "@/lib/organisation/canaux";

export const dynamic = "force-dynamic";

/**
 * Statistiques anonymes du site public : /js/stats.js → nginx (/api/t, ajoute x-intake-secret)
 * → ici. Corps JSON (envoyé par navigator.sendBeacon, parfois en text/plain) ≤ 2 Ko.
 */
async function _POST(request: Request) {
  if (!appelInterneValide(request, "x-intake-secret")) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }
  const texte = await request.text();
  if (texte.length > 2048) return new NextResponse(null, { status: 413 });
  let corps: unknown;
  try {
    corps = JSON.parse(texte);
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  const ip =
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-real-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    null;
  try {
    const r = await enregistrerSignal(corps, ip, request.headers.get("user-agent"));
    return new NextResponse(null, { status: r === "invalide" ? 400 : 204 });
  } catch (e) {
    journal.error("[site-stats] collecte", e);
    return new NextResponse(null, { status: 500 });
  }
}

export async function POST(a0: Parameters<typeof _POST>[0]) {
  // Lot 11 : statistiques du SITE qui a posté (Origin) ; site inconnu = rien enregistré (réponse neutre 204).
  const org = await orgDuSiteWeb(a0);
  if (!org) {
    journaliserCanalInconnu("SITE_ORIGINE", a0.headers.get("origin") || a0.headers.get("x-forwarded-host"), "site-collect");
    return new NextResponse(null, { status: 204 });
  }
  return avecOrganisation(org, () => _POST(a0));
}
