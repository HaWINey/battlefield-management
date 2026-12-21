import { NextResponse } from "next/server";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";
import { verifyProjectToken } from "@/lib/public-link";
import { ipPourLimite, limiteParFenetre } from "@/lib/securite/limite-base";
import { changerPermissionPortfolio } from "@/lib/configurateur-3d/serveur/portfolio";

export const dynamic = "force-dynamic";

const non = (erreur: string, status: number) => NextResponse.json({ erreur }, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Case « portfolio » (J3) de la page de suivi : le client permet (ou retire la permission) que l'entreprise montre les
 * photos et la 3D de son projet, sans son nom ni son adresse. Accès : jeton HMAC du PROJET ; 20 changements par adresse
 * IP et par heure. Rien n'est publié : l'équipe prépare un lot et décide.
 */
async function _POST(request: Request, { params }: { params: { id: string; sig: string } }) {
  const lim = await limiteParFenetre(`portfolio:ip:${ipPourLimite(request)}`, 20, 3_600_000);
  if (!lim.ok) return non("Trop de changements en peu de temps : réessayez plus tard.", 429);
  let body: { permis?: unknown };
  try { body = await request.json(); } catch { return non("Requête invalide", 400); }
  if (typeof body.permis !== "boolean") return non("Requête invalide", 400);
  await changerPermissionPortfolio(params.id, body.permis, { genre: "CLIENT" });
  return NextResponse.json({ ok: true, permis: body.permis }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(a0: Parameters<typeof _POST>[0], a1: Parameters<typeof _POST>[1]) {
  if (!verifyProjectToken(a1.params.id, a1.params.sig)) return non("Lien invalide", 403);
  return dansOrgDeLigne("Project", "id", a1.params.id, () => _POST(a0, a1), () => reponseIndisponible());
}
