import { NextResponse } from "next/server";
import { journal } from "@/lib/journal";
import { RefusTeleversement, recevoirTeleversement } from "@/lib/fichiers/televersement-jeton";

export const dynamic = "force-dynamic";
/** Un bloc de 90 Mo sur une connexion lente : on laisse le temps (le tunnel coupe de toute façon vers 100 s). */
export const maxDuration = 300;

/**
 * Réception d'un téléversement par jeton (lib/fichiers/televersement-jeton.ts). SANS session : le jeton du lien, à
 * usage unique et valable 15 minutes, fait l'accès. Corps = octets bruts. `?debut=<n>` : morceau à la suite (gros fichier).
 * Lien inconnu, expiré ou déjà utilisé → 403, sans autre détail. Rien n'entre dans Fichiers ici : il faut confirmer.
 */
export async function PUT(request: Request, { params }: { params: { uploadId: string; jeton: string } }) {
  const brut = new URL(request.url).searchParams.get("debut");
  const debut = brut === null ? null : /^\d{1,12}$/.test(brut) ? Number(brut) : -1;
  const longueur = request.headers.get("content-length");
  try {
    const r = await recevoirTeleversement(params.uploadId, params.jeton, {
      debut,
      longueurAnnoncee: longueur !== null && /^\d+$/.test(longueur) ? Number(longueur) : null,
      corps: request.body,
    });
    return NextResponse.json({ ok: true, ...r, suite: r.complet ? "Fichier reçu : appeler la confirmation avec uploadId." : "Morceau reçu : envoyer le suivant." });
  } catch (e) {
    if (e instanceof RefusTeleversement) {
      return NextResponse.json({ ok: false, error: e.message, ...(e.attendu !== undefined ? { attendu: e.attendu } : {}) }, { status: e.status });
    }
    journal.error("[televersement] réception en échec :", (e as Error).message);
    return NextResponse.json({ ok: false, error: "Réception impossible : réessayer." }, { status: 500 });
  }
}
