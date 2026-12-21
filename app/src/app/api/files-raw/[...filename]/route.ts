import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { cleAppartientA, cleTeleversement } from "@/lib/storage";
import { servirFichier } from "@/lib/file-serve";
import { getOrgId } from "@/lib/organisation/contexte";
import { accesFichierPermis, organisationsDuFichier } from "@/lib/fichiers/appartenance";

/** Segment d'adresse décodé (« %2F » d'un nom encodé) ; malformé → tel quel. */
function decoder(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

export const dynamic = "force-dynamic";

const TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  mp4: "video/mp4",
  mov: "video/quicktime",
  pdf: "application/pdf",
};

/**
 * Sert un fichier stocké par son nom interne (streaming + Range). Attrape-tout : « /api/files-raw/<nom> »
 * (Exemple, inchangé) et « /api/files-raw/<organizationId>/<nom> » (autre organisation, étape 7 R7), encodé
 * ou non.
 */
export async function GET(
  request: Request,
  { params }: { params: { filename: string[] } },
) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }

  // Étape 7 (R7) : la clé doit être dans l'espace de l'organisation active (préfixe d'une autre → refus)
  // ET le fichier doit appartenir (par la ligne qui le référence) à l'organisation active.
  const nom = params.filename.map(decoder).join("/");
  let cle: string;
  try {
    cle = cleTeleversement(nom);
  } catch {
    return NextResponse.json({ error: "Fichier introuvable" }, { status: 404 });
  }
  const org = await getOrgId();
  if (!cleAppartientA(cle, org) || !accesFichierPermis(await organisationsDuFichier(cle), org)) {
    return NextResponse.json({ error: "Fichier introuvable" }, { status: 404 });
  }
  const filename = cle.split("/").pop() ?? cle;
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  return servirFichier(cle, {
    type: TYPES[ext] ?? "application/octet-stream",
    filename,
    rangeHeader: request.headers.get("range"),
  });
}
