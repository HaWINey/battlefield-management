/** Outils communs aux routes du visualiseur : IP du visiteur, témoin d'appareil, Turnstile, réponses d'erreur. */
import { NextResponse } from "next/server";
import { journal } from "@/lib/journal";
import { verifierTurnstile } from "@/lib/securite/turnstile";
import { NOM_TEMOIN, appelezNous, enTeteTemoin, lireTemoin, nouveauTemoin } from "./config";
import { getIdentite } from "@/lib/organisation/parametres";
import { ErreurVisualiseur } from "./rendu";

export function ipVisiteur(request: Request): string {
  // CF-Connecting-IP seulement (posé par Cloudflare) : x-real-ip / X-Forwarded-For se falsifient en accès direct.
  return request.headers.get("cf-connecting-ip")?.trim() || "inconnue";
}

/** Appareil du visiteur : témoin rv_id signé. `nouveau` = valeur à poser dans la réponse. */
export function appareil(request: Request): { id: string; nouveau: string | null } {
  const brut = request.headers.get("cookie")?.split(/;\s*/).find((c) => c.startsWith(NOM_TEMOIN + "="))?.slice(NOM_TEMOIN.length + 1);
  const id = lireTemoin(brut ? decodeURIComponent(brut) : null);
  if (id) return { id, nouveau: null };
  const t = nouveauTemoin();
  return { id: t.id, nouveau: t.valeur };
}

export function repondre(corps: unknown, statut: number, temoin: string | null): NextResponse {
  const res = NextResponse.json(corps, { status: statut, headers: { "Cache-Control": "no-store" } });
  if (temoin) res.headers.append("Set-Cookie", enTeteTemoin(temoin));
  return res;
}

export async function repondreErreur(e: unknown, temoin: string | null): Promise<NextResponse> {
  if (e instanceof ErreurVisualiseur) return repondre({ error: e.message, code: e.code }, e.statut, temoin);
  journal.error("[visualiseur] erreur inattendue :", (e as Error).message);
  const identite = await getIdentite().catch(() => null);
  const suite = identite ? ` ou ${appelezNous(identite)}` : "";
  return repondre({ error: `Un pépin est survenu. Réessayez dans un instant${suite}.`, code: "erreur" }, 500, temoin);
}

/**
 * Vérifie le jeton Turnstile auprès de Cloudflare : succès + domaine (exemple-construction.ca) + action « visualiseur ».
 * Sans clé secrète, sans jeton ou Cloudflare injoignable : refus (jamais d'appel payant sans contrôle).
 */
export async function turnstileValide(jeton: string | null | undefined, ip: string): Promise<boolean> {
  return verifierTurnstile(jeton, ip, "visualiseur");
}
