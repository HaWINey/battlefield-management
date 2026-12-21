import { NextResponse } from "next/server";
import { auth, majSession } from "@/auth";
import { terminerSupport } from "@/lib/console/support";

export const dynamic = "force-dynamic";

/**
 * Fin d'une session support (module 13 R16) : seule écriture permise en lecture seule (auth.config.ts). Inscrit la fin
 * (PlatformAccessLog + journal de l'entreprise) puis rend l'identité réelle (jeton) et retourne à la console.
 */
export async function POST(request: Request) {
  const s = await auth();
  const support = s?.user?.support;
  const base = new URL(request.url);
  if (!support) return NextResponse.redirect(new URL("/dashboard", base), 303);
  await terminerSupport(support.id, { id: support.reelUid, name: support.reelNom });
  await majSession({ finSupport: true } as never);
  return NextResponse.redirect(new URL(`/admin/entreprises/${encodeURIComponent(support.orgCibleId)}?onglet=utilisateurs`, base), 303);
}
