import { NextResponse } from "next/server";
import { echangerJeton } from "@/lib/mcp/oauth";

export const dynamic = "force-dynamic";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "*" };
const PAS_DE_CACHE = { "Cache-Control": "no-store", Pragma: "no-cache" };

/** Échange code → jetons, et renouvellement (OAuth 2.1, client public + PKCE). */
export async function POST(req: Request) {
  const f: Record<string, string> = {};
  const type = req.headers.get("content-type") ?? "";
  try {
    if (type.includes("application/json")) {
      for (const [k, v] of Object.entries((await req.json()) as Record<string, unknown>)) if (typeof v === "string") f[k] = v;
    } else {
      for (const [k, v] of new URLSearchParams(await req.text())) f[k] = v;
    }
  } catch {
    return NextResponse.json({ error: "invalid_request" }, { status: 400, headers: { ...CORS, ...PAS_DE_CACHE } });
  }
  // client_id peut aussi venir en Basic (client_secret vide ou ignoré : client public).
  const basic = req.headers.get("authorization") ?? "";
  if (!f.client_id && basic.toLowerCase().startsWith("basic ")) {
    const [id] = Buffer.from(basic.slice(6).trim(), "base64").toString("utf8").split(":");
    if (id) f.client_id = decodeURIComponent(id);
  }
  const r = await echangerJeton(f);
  if (!r.ok) {
    return NextResponse.json({ error: r.erreur, error_description: r.description }, { status: r.erreur === "invalid_client" ? 401 : 400, headers: { ...CORS, ...PAS_DE_CACHE } });
  }
  return NextResponse.json(r.corps, { headers: { ...CORS, ...PAS_DE_CACHE } });
}
export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}
