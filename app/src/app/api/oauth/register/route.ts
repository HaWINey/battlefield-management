import { NextResponse } from "next/server";
import { inscrireClient } from "@/lib/mcp/oauth";

export const dynamic = "force-dynamic";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "*" };

/** Inscription dynamique (RFC 7591). Sans état : le client_id signé contient ses adresses de retour (Claude seulement). */
export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "invalid_client_metadata", error_description: "JSON invalide" }, { status: 400, headers: CORS });
  }
  const r = inscrireClient(body ?? {});
  if (!r.ok) return NextResponse.json({ error: r.erreur, error_description: r.description }, { status: 400, headers: CORS });
  return NextResponse.json(r.client, { status: 201, headers: CORS });
}
export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}
