import { NextResponse } from "next/server";
import { currentUser } from "@/lib/session";
import { mesNotifications, typesCoupes } from "@/lib/notifications/cloche";

export const dynamic = "force-dynamic";

/**
 * Cloche des notifications (L3-03) : lecture par GET (mêmes données que l'action `notifications.lire`, qui reste pour le
 * MCP). Une action serveur appelée toutes les 2 minutes vidait le cache de préchargement des pages ; un GET non.
 * Chacun lit les SIENNES, dans l'organisation de sa session (prismaOrg). Les écritures (marquer lu, régler) restent des actions.
 */
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ erreur: "non connecté" }, { status: 401 });
  const [n, coupes] = await Promise.all([mesNotifications(user.id), typesCoupes(user.id)]);
  return NextResponse.json({ ok: true, ...n, coupes }, { headers: { "Cache-Control": "no-store" } });
}
