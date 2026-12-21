import { refusFonction } from "@/lib/acces/garde";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { cleRendu } from "@/lib/rendu-fichiers";
import { servirFichier } from "@/lib/file-serve";

export const dynamic = "force-dynamic";

/** Sert un rendu OpenRouter temporaire (JPEG) — mêmes rôles que la génération. */
export async function GET(_request: Request, { params }: { params: { nom: string } }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const refusAcces = await refusFonction("ia_visualiseur", _request); // module 13 R6
  if (refusAcces) return refusAcces;
  const role = session?.user?.role;
  if (!session?.user || !role || !["SUPERADMIN", "ADMIN", "OFFICE"].includes(role)) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }
  const cle = await cleRendu(params.nom);
  if (!cle) return NextResponse.json({ error: "Rendu introuvable" }, { status: 404 });
  // Fichier purgé (> 7 jours) → 404 géré par servirFichier.
  return servirFichier(cle, { type: "image/jpeg", filename: `rendu-${params.nom}` });
}
