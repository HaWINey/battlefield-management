import { NextResponse } from "next/server";
import { appelInterneValide } from "@/lib/securite/secret";
import { catalogue } from "@/lib/visualiseur/config";
import { renduExistant } from "@/lib/visualiseur/rendu";
import { appareil, repondre } from "@/lib/visualiseur/requete";
import { visualiseurActif } from "@/lib/visualiseur/interrupteur";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { orgDuSiteWeb } from "@/lib/organisation/canaux";

export const dynamic = "force-dynamic";

/** Ce que la page du site affiche : pièces activées, noms des styles (jamais les consignes), rendu déjà fait par l'appareil. */
async function _GET(request: Request) {
  if (!appelInterneValide(request, "x-intake-secret")) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  // Interrupteur lu en base à chaque requête (repli : VISUALISEUR_ENABLED) ; sans clé OpenRouter dédiée = coupé.
  const actif = await visualiseurActif();
  const a = appareil(request);
  const existant = actif && !a.nouveau ? await renduExistant(a.id) : null;
  return repondre({ actif, pieces: actif ? catalogue() : [], cleTurnstile: process.env.TURNSTILE_SITE_KEY ?? "", existant }, 200, null);
}

export async function GET(a0: Parameters<typeof _GET>[0]) {
  return avecOrganisation(await orgDuSiteWeb(), () => _GET(a0));
}
