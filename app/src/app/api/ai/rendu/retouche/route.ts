import { refusFonction } from "@/lib/acces/garde";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { retoucherRendu } from "@/lib/rendus/ia";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

/**
 * Retouche d'une version existante : l'utilisateur écrit seulement ce qu'il veut changer. Le modèle, la photo
 * d'origine et la profondeur viennent de l'AuditLog, jamais du navigateur (lib/rendus/ia.ts, partagé avec le
 * connecteur). Deux images de référence [photo d'origine, version courante] : 3× moins de dérive qu'une seule
 * (essai du 2026-10-07). Une retouche est un rendu complet et crée un NOUVEAU fichier.
 *
 * JSON : { base: "/api/ai/rendu/fichier/<uuid>.jpg", changement: "…" }
 */
export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const refusAcces = await refusFonction("ia_visualiseur", request); // module 13 R6
  if (refusAcces) return refusAcces;
  const role = session?.user?.role;
  if (!session?.user || !role || !["SUPERADMIN", "ADMIN", "OFFICE"].includes(role)) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }
  try {
    const corps = (await request.json().catch(() => null)) as { base?: unknown; changement?: unknown } | null;
    const base = typeof corps?.base === "string" ? corps.base : "";
    const r = await retoucherRendu(session.user, { base, changement: typeof corps?.changement === "string" ? corps.changement : "" });
    return r.ok ? NextResponse.json(r.reponse) : NextResponse.json({ error: r.error }, { status: r.status });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
