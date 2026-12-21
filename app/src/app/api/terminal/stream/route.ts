import { NextResponse } from "next/server";
import { estOperateurSession } from "@/lib/session";
import { auth } from "@/auth";

export const dynamic = "force-dynamic";
export const maxDuration = 3600;

/** Relaye le flux SSE du pont terminal (hôte) — SUPERADMIN uniquement. */
export async function GET(request: Request) {
  const session = await auth();
  if (session?.user?.role !== "SUPERADMIN" || !estOperateurSession(session.user as { orgId?: string })) {
    return NextResponse.json({ error: "Réservé au super-admin" }, { status: 403 });
  }
  const base = process.env.TERMINAL_BRIDGE_URL;
  const token = process.env.TERMINAL_BRIDGE_TOKEN;
  if (!base || !token) {
    return NextResponse.json({ error: "Pont terminal non configuré (TERMINAL_BRIDGE_URL/TOKEN)" }, { status: 503 });
  }
  const q = new URL(request.url).searchParams;
  const upstream = await fetch(
    `${base}/stream?cols=${encodeURIComponent(q.get("cols") ?? "")}&rows=${encodeURIComponent(q.get("rows") ?? "")}`,
    { headers: { "x-terminal-token": token }, signal: request.signal, cache: "no-store" },
  ).catch((e: Error) => e);
  if (upstream instanceof Error || !upstream.ok || !upstream.body) {
    return NextResponse.json(
      { error: "Pont terminal injoignable — le service crm-terminal-bridge tourne-t-il sur l'hôte?" },
      { status: 502 },
    );
  }
  return new Response(upstream.body, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
