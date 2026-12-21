import { NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { auth } from "@/auth";
import { chercherPartout } from "@/lib/recherche/globale";

export const dynamic = "force-dynamic";

/**
 * Palette ⌘K (L3-06) : coquille. Session → chercherPartout (lib/recherche/globale.ts : téléphone, courriel, adresse,
 * numéros SOU-/FAC-, sans accents ; résultats filtrés par rôle, chargé de projet = ses projets).
 */
export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ results: [] }, { status: 401 });
  }
  const q = new URL(request.url).searchParams.get("q");
  const results = await chercherPartout({ id: session.user.id, role: (session.user.role ?? "") as Role }, q);
  return NextResponse.json({ results });
}
