import { NextResponse } from "next/server";
import { appelInterneValide } from "@/lib/securite/secret";
import { debloquerRendu } from "@/lib/visualiseur/deblocage";
import { ErreurVisualiseur } from "@/lib/visualiseur/rendu";
import { appareil, ipVisiteur, repondre, repondreErreur, turnstileValide } from "@/lib/visualiseur/requete";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { orgDuSiteWeb } from "@/lib/organisation/canaux";

export const dynamic = "force-dynamic";

interface Corps {
  id?: string; nom?: string; telephone?: string; ville?: string; proprietaire?: string; courriel?: string;
  consent_traitement?: boolean; consent_communications?: boolean; entreprise?: string;
  "cf-turnstile-response"?: string;
  meta?: { event_id?: string; fbp?: string; fbc?: string; url?: string };
}

/** Coordonnées + consentements → lead dans le CRM, rendu net (URL signée 30 jours) et liens de rendez-vous. */
async function _POST(request: Request) {
  if (!appelInterneValide(request, "x-intake-secret")) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const a = appareil(request);
  try {
    let b: Corps;
    try {
      b = await request.json();
    } catch {
      throw new ErreurVisualiseur(400, "requete", "Envoi invalide. Rechargez la page et réessayez.");
    }
    // Sans témoin d'appareil valide, ce n'est pas le navigateur qui a fait le rendu.
    if (a.nouveau) throw new ErreurVisualiseur(404, "introuvable", "Ce rendu n'est plus disponible.");
    if (b.entreprise) throw new ErreurVisualiseur(400, "requete", "Envoi invalide."); // piège à robots
    const ip = ipVisiteur(request);
    if (!(await turnstileValide(b["cf-turnstile-response"], ip))) {
      throw new ErreurVisualiseur(403, "turnstile", "La vérification anti-robot a échoué. Rechargez la page et réessayez.");
    }
    const r = await debloquerRendu({
      id: String(b.id ?? ""), deviceId: a.id, nom: String(b.nom ?? ""), telephone: String(b.telephone ?? ""), ville: String(b.ville ?? ""),
      proprietaire: String(b.proprietaire ?? ""), courriel: b.courriel ?? null,
      consentTraitement: b.consent_traitement === true, consentCommunications: b.consent_communications === true,
      metaWeb: b.meta ? { event_id: b.meta.event_id, fbp: b.meta.fbp, fbc: b.meta.fbc, url: b.meta.url, ip, user_agent: request.headers.get("user-agent") ?? undefined } : null,
    });
    return repondre(r, 200, null);
  } catch (e) {
    return repondreErreur(e, null);
  }
}

export async function POST(a0: Parameters<typeof _POST>[0]) {
  return avecOrganisation(await orgDuSiteWeb(), () => _POST(a0));
}
