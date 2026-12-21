import { NextResponse } from "next/server";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { organisationDisponible, reponseIndisponible } from "@/lib/organisation/statut";
import { estFichierMarque, estOrgValide, lireFichierMarque } from "@/lib/marque/serveur";

export const dynamic = "force-dynamic";

/**
 * Fichiers PUBLICS de l'image de marque d'une organisation (module 13 §7) : logo, logo pour fond sombre, icône
 * (manifeste PWA), polices .woff2 — lus par les courriels, les pages publiques et le thème. Rien d'autre n'est
 * servi : seuls les documents désignés par le BrandKit de CETTE organisation (stockage gardé par organisation).
 */
export async function GET(_req: Request, { params }: { params: { org: string; fichier: string } }) {
  if (!estOrgValide(params.org) || !estFichierMarque(params.fichier)) return new NextResponse("Introuvable", { status: 404 });
  if (!(await organisationDisponible(params.org))) return reponseIndisponible(); // module 13 R15/R17
  const f = await avecOrganisation(params.org, () => lireFichierMarque(params.org, params.fichier as never)).catch(() => null);
  if (!f) return new NextResponse("Introuvable", { status: 404 });
  return new NextResponse(new Uint8Array(f.contenu), {
    headers: {
      "content-type": f.type,
      "cache-control": "public, max-age=86400",
      "x-content-type-options": "nosniff",
      ...(params.fichier.startsWith("police") ? { "access-control-allow-origin": "*" } : {}),
    },
  });
}
