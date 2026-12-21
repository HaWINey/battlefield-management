import { refusFonction } from "@/lib/acces/garde";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { askMarketing, type MarketingRole, type MarketingTurn } from "@/lib/marketing-ai";
import { messageErreurIa } from "@/lib/llm";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

const ROLES: MarketingRole[] = ["pub", "contenu", "marque", "analyste"];

/** Assistants marketing IA (OpenRouter) — rôles bureau seulement. */
export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const refusAcces = await refusFonction("ia_analyse_campagnes", request); // module 13 R6
  if (refusAcces) return refusAcces;
  const role = session?.user?.role;
  if (!session?.user || !role || !["SUPERADMIN", "ADMIN", "OFFICE"].includes(role)) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }
  if (!process.env.OPENROUTER_API_KEY) {
    return NextResponse.json(
      { error: "OPENROUTER_API_KEY non configurée — ajoutez la clé dans le fichier .env puis redémarrez." },
      { status: 503 },
    );
  }

  let body: { role?: string; question?: string; history?: MarketingTurn[] };
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const aiRole = ROLES.includes(body.role as MarketingRole) ? (body.role as MarketingRole) : "analyste";
  const history = Array.isArray(body.history)
    ? body.history
        .filter((t) => (t.role === "user" || t.role === "assistant") && typeof t.content === "string")
        .slice(-8)
    : [];

  try {
    const answer = await askMarketing(aiRole, body.question ?? "", history);
    return NextResponse.json({ ok: true, answer });
  } catch (e) {
    return NextResponse.json({ error: messageErreurIa(e, "l'assistant marketing IA").slice(0, 300) }, { status: 502 });
  }
}
