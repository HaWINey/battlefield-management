import { NextResponse } from "next/server";
import { estOperateurSession } from "@/lib/session";
import { auth } from "@/auth";

export const dynamic = "force-dynamic";

/** Défilement de l'historique du terminal (tmux, côté hôte) — SUPERADMIN uniquement. */
export async function POST(request: Request) {
  const session = await auth();
  if (session?.user?.role !== "SUPERADMIN" || !estOperateurSession(session.user as { orgId?: string })) {
    return NextResponse.json({ error: "Réservé au super-admin" }, { status: 403 });
  }
  const base = process.env.TERMINAL_BRIDGE_URL;
  const token = process.env.TERMINAL_BRIDGE_TOKEN;
  if (!base || !token) return NextResponse.json({ error: "Pont terminal non configuré" }, { status: 503 });
  const corps = await request.text();
  if (corps.length > 200) return NextResponse.json({ error: "Requête invalide" }, { status: 400 });
  const r = await fetch(`${base}/defiler`, {
    method: "POST",
    headers: { "x-terminal-token": token, "Content-Type": "application/json" },
    body: corps,
    cache: "no-store",
  }).catch((e: Error) => e);
  if (r instanceof Error) return NextResponse.json({ error: "Pont terminal injoignable" }, { status: 502 });
  return new Response(await r.text(), { status: r.status, headers: { "Content-Type": "application/json" } });
}
