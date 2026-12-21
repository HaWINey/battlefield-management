/**
 * Porte-à-porte, carte : GET /api/pap/tuiles/<fichier> — archive PMTiles de la région (plan 18, choix T-B,
 * ticket T1.5, chantier B). Requêtes Range (206), ETag, cache long privé. Réservé à un utilisateur connecté
 * (gestion ET vendeurs) dont l'organisation a la fonction porte_a_porte. Liste blanche des noms : `FICHIERS_TUILES` (lib/pap/carte/servir-tuiles.ts).
 */
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { refusFonction } from "@/lib/acces/garde";
import { cheminPmtiles, servirFichierTuiles } from "@/lib/pap/carte/servir-tuiles";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function servir(request: Request, fichier: string): Promise<Response> {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const refus = await refusFonction("porte_a_porte", request);
  if (refus) return refus;
  const relatif = cheminPmtiles(fichier);
  if (!relatif) return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  return servirFichierTuiles(request, relatif, "application/vnd.pmtiles");
}

export async function GET(request: Request, { params }: { params: { fichier: string } }) {
  return servir(request, params.fichier);
}

export async function HEAD(request: Request, { params }: { params: { fichier: string } }) {
  return servir(request, params.fichier);
}
