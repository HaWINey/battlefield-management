import { NextResponse } from "next/server";
import { buildGoogleAdsAuthUrl, googleAdsConfigured } from "@/lib/marketing/google-ads";
import { requireRole } from "@/lib/session";
import { getOrgId } from "@/lib/organisation/contexte";
import { estOrganisationOperatrice } from "@/lib/organisation/integrations";
import { nouvelEtatOAuth, redirigerVersOAuth } from "@/lib/securite/oauth-etat";
import { urlApp } from "@/lib/config/url-app";

export const dynamic = "force-dynamic";

export async function GET() {
  await requireRole("ADMIN");
  // Accès partenaire (lots I3 / I4) : les autres entreprises lient leurs comptes dans Réglages → Intégrations, jamais par
  // cette connexion OAuth (elle rangerait leurs jetons à côté des comptes .env de l'opératrice).
  if (!(await estOrganisationOperatrice(await getOrgId()))) {
    return NextResponse.redirect(`${urlApp()}/reglages/integrations`);
  }

  if (!googleAdsConfigured()) {
    return NextResponse.redirect(
      `${urlApp()}/marketing?error=` +
        encodeURIComponent("GOOGLE_ADS_CUSTOMER_ID (et identifiants OAuth) manquants dans .env"),
    );
  }

  const state = nouvelEtatOAuth();
  return redirigerVersOAuth("google-ads", buildGoogleAdsAuthUrl(state), state);
}
