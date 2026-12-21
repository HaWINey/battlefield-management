import { desabonnerParLien } from "@/lib/infolettre/desabonner";
import { lienDesabonnement, lienDesabonnementValide } from "@/lib/infolettre/liens";

export const dynamic = "force-dynamic";

/**
 * Désabonnement en UN CLIC (L1-10, RFC 8058) : adresse de l'en-tête List-Unsubscribe des campagnes et de l'infolettre.
 * Gmail / Outlook envoient `POST …?t=<type>&id=<id>&s=<signature>` (corps « List-Unsubscribe=One-Click ») : la
 * signature HMAC est vérifiée (403 sinon), le désabonnement est écrit, réponse 200. Organisation : celle de la ligne.
 */
function lien(req: Request) {
  const u = new URL(req.url).searchParams;
  return { type: u.get("t") ?? "", id: u.get("id") ?? "", sig: u.get("s") ?? "" };
}

export async function POST(req: Request) {
  const { type, id, sig } = lien(req);
  if (!lienDesabonnementValide(type, id, sig)) return new Response("Lien invalide.", { status: 403 });
  const r = await desabonnerParLien(type, id, sig, "un clic");
  return new Response(r.ok ? "Désabonnement enregistré." : r.error ?? "Désabonnement impossible.", { status: r.ok ? 200 : 400 });
}

/** Un GET (client de courriel ancien, clic dans le navigateur) ne désabonne JAMAIS : il mène à la page qui confirme au clic. */
export async function GET(req: Request) {
  const { type, id, sig } = lien(req);
  if (!lienDesabonnementValide(type, id, sig)) return new Response("Lien invalide.", { status: 403 });
  return Response.redirect(lienDesabonnement(type, id), 302);
}
