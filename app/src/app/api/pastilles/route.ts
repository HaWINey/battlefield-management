import { NextResponse } from "next/server";
import { currentUser } from "@/lib/session";
import { compterPastilles, estClePastille, marquerVu } from "@/lib/pastilles";

export const dynamic = "force-dynamic";

/** Pastilles « nouveau » de l'utilisateur connecté : { comptes: { leads: 3, … } }. */
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ erreur: "non connecté" }, { status: 401 });
  const comptes = await compterPastilles(user.id, user.role);
  return NextResponse.json({ comptes }, { headers: { "Cache-Control": "no-store" } });
}

/** Marque une clé comme vue (page ou onglet ouvert) : { cle: "leads" }. */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ erreur: "non connecté" }, { status: 401 });
  const corps = (await req.json().catch(() => null)) as { cle?: unknown } | null;
  if (!estClePastille(corps?.cle)) return NextResponse.json({ erreur: "clé inconnue" }, { status: 400 });
  await marquerVu(user.id, user.role, corps.cle);
  return NextResponse.json({ ok: true });
}
