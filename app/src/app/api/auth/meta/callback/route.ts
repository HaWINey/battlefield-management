import { NextResponse } from "next/server";
import { exchangeMetaCode } from "@/lib/marketing/meta-ads";

import { requireRole } from "@/lib/session";
import { getOrgId } from "@/lib/organisation/contexte";
import { estOrganisationOperatrice } from "@/lib/organisation/integrations";
import { effacerEtatOAuth, etatOAuthValide } from "@/lib/securite/oauth-etat";
import { urlApp } from "@/lib/config/url-app";

export const dynamic = "force-dynamic";

const BASE = () => `${urlApp()}/marketing`;

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const error = searchParams.get("error_description") ?? searchParams.get("error");

  if (error || !code) {
    return NextResponse.redirect(`${BASE()}?error=${encodeURIComponent(error ?? "Code manquant")}`);
  }
  // Retour OAuth : admin connecté + `state` identique au cookie posé au départ (anti-CSRF).
  await requireRole("ADMIN");
  // Accès partenaire (lots I3 / I4) : les autres entreprises lient leurs comptes dans Réglages → Intégrations, jamais par
  // cette connexion OAuth (elle rangerait leurs jetons à côté des comptes .env de l'opératrice).
  if (!(await estOrganisationOperatrice(await getOrgId()))) {
    return NextResponse.redirect(`${urlApp()}/reglages/integrations`);
  }
  if (!etatOAuthValide(request, "meta")) {
    return effacerEtatOAuth(NextResponse.redirect(`${BASE()}?error=${encodeURIComponent("Connexion expirée ou invalide : recommencez depuis le CRM.")}`), "meta");
  }

  try {
    await exchangeMetaCode(code);
    return effacerEtatOAuth(NextResponse.redirect(`${BASE()}?success=meta`), "meta");
  } catch (e) {
    return NextResponse.redirect(
      `${BASE()}?error=${encodeURIComponent((e as Error).message.slice(0, 300))}`,
    );
  }
}
