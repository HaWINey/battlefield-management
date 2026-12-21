/**
 * Porte-à-porte, carte : GET /api/pap/tuiles/polices/<police>/<a>-<b>.pbf — glyphes des étiquettes de la carte
 * (Noto Sans des « basemaps-assets » de Protomaps, licence OFL), servis sur place pour que rien ne sorte du serveur
 * (plan 18, choix T-B, ticket T1.5, chantier B). Liste blanche des polices et des plages (lib/pap/carte/servir-tuiles.ts).
 */
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { refusFonction } from "@/lib/acces/garde";
import { cheminGlyphes, servirFichierTuiles } from "@/lib/pap/carte/servir-tuiles";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function decoder(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return "";
  }
}

export async function GET(request: Request, { params }: { params: { police: string; plage: string } }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const refus = await refusFonction("porte_a_porte", request);
  if (refus) return refus;
  const relatif = cheminGlyphes(decoder(params.police), decoder(params.plage));
  if (!relatif) return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  return servirFichierTuiles(request, relatif, "application/x-protobuf");
}
