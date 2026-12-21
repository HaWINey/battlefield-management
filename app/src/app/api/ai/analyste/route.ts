import { refusFonction } from "@/lib/acces/garde";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { askAnalyst, type AnalystTurn } from "@/lib/analyst";
import { messageErreurIa } from "@/lib/llm";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

/** Analyste d'affaires IA (OpenRouter) — rôles bureau seulement. */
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

  let body: { question?: string; history?: AnalystTurn[] };
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const history = Array.isArray(body.history)
    ? body.history
        .filter((t) => (t.role === "user" || t.role === "assistant") && typeof t.content === "string")
        .slice(-8)
    : [];

  try {
    const answer = await askAnalyst(body.question ?? "", history);
    return NextResponse.json({ ok: true, answer });
  } catch (e) {
    return NextResponse.json({ error: messageErreurIa(e, "l'analyste d'affaires IA").slice(0, 300) }, { status: 502 });
  }
}
