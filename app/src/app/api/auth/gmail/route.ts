import { NextResponse } from "next/server";
import { getOAuth2Client } from "@/lib/gmail";
import { requireRole } from "@/lib/session";
import { nouvelEtatOAuth, redirigerVersOAuth } from "@/lib/securite/oauth-etat";
import { getOrgId } from "@/lib/organisation/contexte";
import { etatAvecOrganisation } from "@/lib/courriel/oauth";
import { CIBLE_PLATEFORME } from "@/lib/courriel/boite";
import { exigerConsole } from "@/lib/console/garde";

export const dynamic = "force-dynamic";

const SCOPES = [
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/calendar",
];

/** Boîte de la PLATEFORME : envoi seulement (portées non restreintes ; la plateforme ne lit rien). */
const SCOPES_PLATEFORME = ["https://www.googleapis.com/auth/gmail.send", "https://www.googleapis.com/auth/userinfo.email"];

export async function GET(request: Request) {
  // ?cible=plateforme : boîte de la plateforme (console, SUPER_ADMIN) ; sinon boîte de l'organisation active (ADMIN).
  if (new URL(request.url).searchParams.get("cible") === CIBLE_PLATEFORME) {
    await exigerConsole();
    const auth = getOAuth2Client();
    const state = etatAvecOrganisation(CIBLE_PLATEFORME, nouvelEtatOAuth());
    const url = auth.generateAuthUrl({ access_type: "offline", prompt: "consent", scope: SCOPES_PLATEFORME, state });
    return redirigerVersOAuth("gmail", url, state);
  }
  // Require admin to initiate OAuth
  const u = await requireRole("ADMIN");
  // Compte de la plateforme : aucune boîte d'entreprise à connecter → sa propre page.
  if (u.plateforme) return NextResponse.redirect(new URL("/admin/courriel", request.url));

  const auth = getOAuth2Client();
  // Boîte de l'organisation ACTIVE (même application Google pour toutes les entreprises) : l'organisation est
  // inscrite dans le `state` (cookie anti-CSRF) et revérifiée au retour.
  const state = etatAvecOrganisation(await getOrgId(), nouvelEtatOAuth());

  const url = auth.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: SCOPES,
    state,
  });

  return redirigerVersOAuth("gmail", url, state);
}
