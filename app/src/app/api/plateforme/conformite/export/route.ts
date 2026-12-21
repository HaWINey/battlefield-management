import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { adminConsoleOuNull } from "@/lib/console/garde";
import { COOKIE_CONFORMITE, ConformiteRefusee, consulter, estRessource, versCsv } from "@/lib/console/conformite";

export const dynamic = "force-dynamic";

/** Mode Conformité (R5) : export CSV d'une ressource d'une entreprise — motif obligatoire, journalisé (immuable). */
export async function GET(request: Request) {
  const admin = await adminConsoleOuNull();
  if (!admin) return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  const url = new URL(request.url);
  const org = url.searchParams.get("org") ?? "";
  const ressource = url.searchParams.get("ressource");
  if (!estRessource(ressource)) return NextResponse.json({ error: "Ressource inconnue." }, { status: 400 });
  try {
    const t = await consulter(admin, cookies().get(COOKIE_CONFORMITE)?.value, org, ressource, { action: "EXPORT", motif: url.searchParams.get("motif"), take: 5000 });
    return new NextResponse(`﻿${versCsv(t)}`, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="conformite-${ressource}-${org}.csv"`,
        "cache-control": "no-store",
      },
    });
  } catch (e) {
    if (e instanceof ConformiteRefusee) return NextResponse.json({ error: e.message }, { status: 403 });
    throw e;
  }
}
