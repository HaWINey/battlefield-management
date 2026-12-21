/**
 * Protection CSRF des connexions OAuth (Gmail, Google Ads, Meta).
 * Au départ : `state` aléatoire, gardé dans un cookie httpOnly (10 min).
 * Au retour : le `state` reçu doit égaler le cookie, sinon le code est refusé.
 * Sans ça, n'importe qui pouvait appeler le retour avec un code obtenu sur SON compte
 * et remplacer la connexion du CRM.
 */
import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { secretValide } from "./secret";

export type FournisseurOAuth = "gmail" | "google-ads" | "meta";

const nomCookie = (f: FournisseurOAuth) => `oauth_etat_${f.replace("-", "_")}`;

export function nouvelEtatOAuth(): string {
  return randomBytes(24).toString("hex");
}

/** Redirection vers le fournisseur, avec le cookie d'état posé. */
export function redirigerVersOAuth(fournisseur: FournisseurOAuth, url: string, etat: string): NextResponse {
  const res = NextResponse.redirect(url);
  res.cookies.set(nomCookie(fournisseur), etat, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/auth",
    maxAge: 600,
  });
  return res;
}

/** Le `state` du retour correspond-il au cookie posé au départ ? */
export function etatOAuthValide(request: Request, fournisseur: FournisseurOAuth): boolean {
  const recu = new URL(request.url).searchParams.get("state");
  const cookie = request.headers.get("cookie") ?? "";
  const nom = nomCookie(fournisseur);
  const attendu = cookie
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${nom}=`))
    ?.slice(nom.length + 1);
  return secretValide(recu, attendu ? decodeURIComponent(attendu) : undefined);
}

/** Efface le cookie d'état sur la réponse de retour (usage unique). */
export function effacerEtatOAuth(res: NextResponse, fournisseur: FournisseurOAuth): NextResponse {
  res.cookies.set(nomCookie(fournisseur), "", { path: "/api/auth", maxAge: 0 });
  return res;
}
