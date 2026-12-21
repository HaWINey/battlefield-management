import { NextResponse } from "next/server";
import { getOAuth2Client, type GmailTokens } from "@/lib/gmail";
import { google } from "googleapis";

import { requireRole } from "@/lib/session";
import { effacerEtatOAuth, etatOAuthValide } from "@/lib/securite/oauth-etat";
import { getOrgId } from "@/lib/organisation/contexte";
import { enregistrerBoite, estOperatrice, lireBoite } from "@/lib/courriel/boite";
import { memeAdresse, organisationDeLEtat } from "@/lib/courriel/oauth";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { chiffrementDisponible } from "@/lib/securite/chiffrement";
import { CIBLE_PLATEFORME } from "@/lib/courriel/boite";
import { exigerConsole } from "@/lib/console/garde";
import { urlApp } from "@/lib/config/url-app";

export const dynamic = "force-dynamic";

// Boîte de l'ENTREPRISE : retour dans l'onglet Courriel des Réglages (pleine page après la redirection de Google).
// /admin/gmail redirige aussi vers cet onglet (next.config.mjs) pour les anciens liens.
const PAGE = () => `${urlApp()}/reglages/courriel`;
const erreur = (msg: string) => effacerEtatOAuth(NextResponse.redirect(`${PAGE()}?error=${encodeURIComponent(msg)}`), "gmail");

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const error = searchParams.get("error");

  if (error || !code) {
    const msg = error ?? "Code manquant";
    // Annulé chez Google pendant la connexion de la boîte de la PLATEFORME : retour à la console (pas /reglages/courriel).
    const page = organisationDeLEtat(searchParams.get("state")) === CIBLE_PLATEFORME ? `${urlApp()}/admin/courriel` : PAGE();
    return effacerEtatOAuth(NextResponse.redirect(`${page}?error=${encodeURIComponent(msg)}`), "gmail");
  }

  // Boîte de la PLATEFORME (console) : SUPER_ADMIN de la plateforme + `state` identique au cookie.
  if (organisationDeLEtat(searchParams.get("state")) === CIBLE_PLATEFORME) {
    const PAGE_P = `${urlApp()}/admin/courriel`;
    const erreurP = (msg: string) => effacerEtatOAuth(NextResponse.redirect(`${PAGE_P}?error=${encodeURIComponent(msg)}`), "gmail");
    await exigerConsole();
    if (!etatOAuthValide(request, "gmail")) return erreurP("Connexion expirée ou invalide : recommencez depuis la console.");
    if (!chiffrementDisponible()) return erreurP("Chiffrement des secrets indisponible sur le serveur (APP_ENCRYPTION_KEY).");
    try {
      const auth = getOAuth2Client();
      const { tokens } = await auth.getToken(code);
      if (!tokens.access_token || !tokens.refresh_token) throw new Error("Tokens incomplets reçus de Google.");
      auth.setCredentials(tokens);
      const email = (await google.oauth2({ version: "v2", auth }).userinfo.get()).data.email ?? undefined;
      await enregistrerBoite(CIBLE_PLATEFORME, { access_token: tokens.access_token, refresh_token: tokens.refresh_token, expiry_date: tokens.expiry_date ?? Date.now() + 3600 * 1000, email });
      return effacerEtatOAuth(NextResponse.redirect(`${PAGE_P}?success=1`), "gmail");
    } catch (e) {
      return erreurP((e as Error).message);
    }
  }

  // Retour OAuth : admin connecté + `state` identique au cookie posé au départ (anti-CSRF).
  await requireRole("ADMIN");
  if (!etatOAuthValide(request, "gmail")) return erreur("Connexion expirée ou invalide : recommencez depuis le CRM.");
  // Organisation de la boîte : celle qui a lancé la connexion, qui doit être l'organisation active au retour.
  const orgId = await getOrgId();
  const orgEtat = organisationDeLEtat(searchParams.get("state"));
  if (orgEtat !== orgId) return erreur("L'entreprise active a changé pendant la connexion : recommencez depuis le CRM.");
  if (!estOperatrice(orgId) && !chiffrementDisponible()) return erreur("Chiffrement des secrets indisponible sur le serveur (APP_ENCRYPTION_KEY) : contactez le soutien.");
  try {
    const auth = getOAuth2Client();
    const { tokens } = await auth.getToken(code);

    if (!tokens.access_token || !tokens.refresh_token) {
      throw new Error("Tokens incomplets reçus de Google.");
    }

    // Fetch the email address of the authorized account
    auth.setCredentials(tokens);
    const oauth2 = google.oauth2({ version: "v2", auth });
    const userInfo = await oauth2.userinfo.get();
    const email = userInfo.data.email ?? undefined;

    // Une autre entreprise ne peut pas brancher la boîte de l'opératrice (elle enverrait au nom de Exemple).
    if (!estOperatrice(orgId) && memeAdresse(email, (await lireBoite(ORG_OPERATEUR_ID))?.email)) {
      return erreur("Cette boîte appartient à une autre entreprise : connectez la boîte de votre entreprise.");
    }

    const toSave: GmailTokens = {
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      expiry_date: tokens.expiry_date ?? Date.now() + 3600 * 1000,
      email,
    };

    await enregistrerBoite(orgId, toSave);

    return effacerEtatOAuth(NextResponse.redirect(`${PAGE()}?success=1`), "gmail");
  } catch (e) {
    const msg = (e as Error).message;
    return NextResponse.redirect(`${PAGE()}?error=${encodeURIComponent(msg)}`);
  }
}
