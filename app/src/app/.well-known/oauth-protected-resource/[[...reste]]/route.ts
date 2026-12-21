import { NextResponse } from "next/server";
import { metadonneesRessource } from "@/lib/mcp/oauth";

export const dynamic = "force-dynamic";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "*" };

// RFC 9728 — aussi servi sous /.well-known/oauth-protected-resource/api/mcp.
export function GET() {
  return NextResponse.json(metadonneesRessource(), { headers: { ...CORS, "Cache-Control": "public, max-age=3600" } });
}
export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}
