import { refusFonction } from "@/lib/acces/garde";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { lancerRendu } from "@/lib/rendus/ia";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

/**
 * Lance un rendu IA à partir d'une photo (cuisine, salle de bain…) + un prompt.
 * multipart : file (photo), prompt (critères), tache?, qualite?. La logique (catalogue, garde-fous de budget,
 * Replicate / OpenRouter) est dans lib/rendus/ia.ts, partagée avec le connecteur.
 *   - Replicate  → retourne l'id de prédiction ; le client sonde /api/ai/rendu/status.
 *   - OpenRouter → appel synchrone ; retourne directement `output` (URL locale du JPEG, servie par
 *     /api/ai/rendu/fichier/[nom]) et le coût réel.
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
    const fd = await request.formData();
    const file = fd.get("file");
    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json({ error: "Photo manquante." }, { status: 400 });
    }
    const r = await lancerRendu(session.user, {
      photo: Buffer.from(await file.arrayBuffer()),
      prompt: String(fd.get("prompt") ?? ""),
      tache: String(fd.get("tache") ?? ""),
      qualite: String(fd.get("qualite") ?? ""),
    });
    return r.ok ? NextResponse.json(r.reponse) : NextResponse.json({ error: r.error }, { status: r.status });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
