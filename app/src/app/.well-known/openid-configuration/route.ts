import { NextResponse } from "next/server";
import { metadonneesServeur } from "@/lib/mcp/oauth";

export const dynamic = "force-dynamic";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "*" };

// RFC 8414 — métadonnées du serveur d'autorisation du connecteur MCP.
export function GET() {
  return NextResponse.json(metadonneesServeur(), { headers: { ...CORS, "Cache-Control": "public, max-age=3600" } });
}
export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}
