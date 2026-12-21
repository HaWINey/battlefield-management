import { NextResponse } from "next/server";
import { exigerPortailApi } from "@/lib/portail/garde";
import { lireCompte } from "@/lib/portail/lecture";
import { enregistrerPieceConformite } from "@/lib/portail/ecriture";
import { preparerPiece, TAILLE_MAX_PIECE } from "@/lib/portail/photos";
import { verifierLimite } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const TYPES = new Set(["RBQ", "CNESST", "ASSURANCE"]);

/**
 * Pièce de conformité envoyée par le sous-traitant LUI-MÊME (décision de l'admin : oui, « à vérifier »).
 *   1-2. exigerPortailApi() : connecté, SOUS_TRAITANT, compte actif ;
 *   3. rattachement : la pièce est TOUJOURS celle de SON sous-traitant (pris du compte, jamais du formulaire).
 * PDF gardé tel quel (signature %PDF vérifiée), image ré-encodée ; 15 Mo ; statut « à vérifier » :
 * aucun effet sur le voyant tant que Exemple ne l'a pas validée et n'a pas saisi l'échéance elle-même.
 */
export async function POST(request: Request) {
  const compte = await exigerPortailApi();
  if (compte instanceof NextResponse) return compte;
  if (!verifierLimite(`portail:conformite:${compte.id}`, 10, 3600_000).ok) {
    return NextResponse.json({ error: "Trop d'envois en peu de temps. Réessayez plus tard." }, { status: 429 });
  }
  if (Number(request.headers.get("content-length") ?? 0) > TAILLE_MAX_PIECE + 64 * 1024) {
    return NextResponse.json({ error: "Fichier trop lourd (15 Mo au plus)." }, { status: 413 });
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Envoi illisible." }, { status: 400 });
  }
  const type = form.get("type");
  const fichier = form.get("fichier");
  if (typeof type !== "string" || !TYPES.has(type) || !(fichier instanceof File)) {
    return NextResponse.json({ error: "Choisissez le type de pièce et le fichier." }, { status: 400 });
  }
  const texte = (k: string) => {
    const v = form.get(k);
    return typeof v === "string" && v.trim() ? v.trim() : null;
  };
  const dateBrute = texte("expireLe");
  const expireLe = dateBrute && /^\d{4}-\d{2}-\d{2}$/.test(dateBrute) ? new Date(`${dateBrute}T12:00:00Z`) : null;
  if (dateBrute && (!expireLe || Number.isNaN(expireLe.getTime()))) return NextResponse.json({ error: "Date d'échéance invalide." }, { status: 400 });

  const piece = await preparerPiece(Buffer.from(await fichier.arrayBuffer()));
  if (!piece.ok) return NextResponse.json({ error: piece.erreur }, { status: 415 });
  // Le compte est relu juste avant d'écrire (désactivation entre-temps = refus).
  const frais = await lireCompte(compte.id);
  if (!frais) return NextResponse.json({ error: "Votre accès a été désactivé." }, { status: 403 });
  await enregistrerPieceConformite(frais, {
    type: type as "RBQ" | "CNESST" | "ASSURANCE",
    numero: texte("numero"),
    assureur: texte("assureur"),
    expireLe,
    nomOriginal: fichier.name,
    contenu: piece.contenu,
    mime: piece.type,
    extension: piece.extension,
  });
  return NextResponse.json({ ok: true });
}
