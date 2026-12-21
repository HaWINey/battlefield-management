import { NextResponse } from "next/server";
import { estOperateurSession } from "@/lib/session";
import { auth } from "@/auth";

export const dynamic = "force-dynamic";

/** Relaye le redimensionnement du terminal vers le pont — SUPERADMIN uniquement. */
export async function POST(request: Request) {
  const session = await auth();
  if (session?.user?.role !== "SUPERADMIN" || !estOperateurSession(session.user as { orgId?: string })) {
    return NextResponse.json({ error: "Réservé au super-admin" }, { status: 403 });
  }
  const base = process.env.TERMINAL_BRIDGE_URL;
  const token = process.env.TERMINAL_BRIDGE_TOKEN;
  if (!base || !token) return NextResponse.json({ error: "Pont non configuré" }, { status: 503 });
  const id = new URL(request.url).searchParams.get("id") ?? "";
  const upstream = await fetch(`${base}/resize?id=${encodeURIComponent(id)}`, {
    method: "POST",
    headers: { "x-terminal-token": token, "Content-Type": "application/json" },
    body: await request.text(),
    cache: "no-store",
  }).catch(() => null);
  if (!upstream) return NextResponse.json({ error: "Pont injoignable" }, { status: 502 });
  return NextResponse.json(await upstream.json().catch(() => ({})), { status: upstream.status });
}
