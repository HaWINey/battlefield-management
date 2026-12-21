/**
 * Connexion par un fournisseur d'identité (Google, Microsoft, Apple…) : règles PURES (testées à côté).
 *
 * Principe (demande du propriétaire 2026-12-19, « login ou create account with Google / Microsoft / Apple ») :
 *  - le fournisseur ne fait que PROUVER la possession d'une adresse courriel VÉRIFIÉE ; il remplace le mot de passe,
 *    jamais le second facteur : la « preuve » signée ci-dessous est ensuite présentée au provider Credentials de
 *    src/auth.ts, qui applique EXACTEMENT les contrôles de la connexion par mot de passe (limites par IP et par
 *    courriel, compte actif, code TOTP, portail des sous-traitants, entreprise suspendue / fermée, LoginEvent) ;
 *  - rattachement au compte existant par courriel normalisé ; aucun compte créé sans invitation au MÊME courriel ;
 *    jamais d'organisation créée ; compte de la plateforme (User.platformRole) : mot de passe + code seulement.
 *  - aucune table Account / adaptateur : sessions JWT comme avant (le lien durable n'est pas nécessaire : le courriel
 *    vérifié EST le lien ; un identifiant `sub` gardé en base demanderait une migration, à proposer plus tard).
 *
 * Ajouter un fournisseur (« autre ») = une clé ici + une entrée du registre (fournisseurs.ts).
 */
import { createHmac } from "node:crypto";
import { secretsEgaux } from "@/lib/securite/secret";

export type CleFournisseur = "google" | "microsoft" | "apple";

/** Ordre d'affichage des boutons. */
export const ORDRE_FOURNISSEURS: readonly CleFournisseur[] = ["google", "microsoft", "apple"];

/** Identifiant du provider Auth.js (= segment de l'adresse de retour /api/auth/callback/<id>). */
export const ID_AUTHJS: Record<CleFournisseur, string> = { google: "google", microsoft: "microsoft-entra-id", apple: "apple" };
export const LIBELLE_FOURNISSEUR: Record<CleFournisseur, string> = { google: "Google", microsoft: "Microsoft", apple: "Apple" };

export function cleDeIdAuthjs(id: unknown): CleFournisseur | null {
  return ORDRE_FOURNISSEURS.find((c) => ID_AUTHJS[c] === id) ?? null;
}

/** AUTH_FOURNISSEURS_ACTIFS = « google,microsoft » ; vide ou absent = aucun (défaut : rien ne change). */
export function fournisseursDeLaListe(valeur: string | undefined | null): CleFournisseur[] {
  const voulus = new Set((valeur ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));
  return ORDRE_FOURNISSEURS.filter((c) => voulus.has(c));
}

const RE_COURRIEL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Courriel normalisé (minuscules, sans espaces) ou null s'il n'a pas la forme d'une adresse. */
export function normaliserCourriel(c: unknown): string | null {
  if (typeof c !== "string") return null;
  const n = c.replace(/\s+/g, "").toLowerCase();
  return n.length <= 200 && RE_COURRIEL.test(n) ? n : null;
}

/** Locataire Entra des comptes Microsoft PERSONNELS (Outlook, Hotmail, Live) : le courriel y est l'identifiant de connexion. */
export const LOCATAIRE_MICROSOFT_PERSONNEL = "9188040d-6c67-4c5b-b112-36a304b66dad";
export const DOMAINE_RELAIS_APPLE = "@privaterelay.appleid.com";

export type MotifRefus =
  | "courriel_non_verifie"
  | "relais_apple"
  | "inconnu"
  | "plateforme"
  | "invitation_autre_courriel"
  | "invitation_invalide"
  | "trop_essais"
  | "expire"
  | "erreur";

const vrai = (x: unknown) => x === true || x === "true";

/**
 * Courriel VÉRIFIÉ par le fournisseur (revendications du jeton d'identité), sinon le motif du refus.
 *  - Google : `email_verified === true`.
 *  - Microsoft : `email_verified` vrai, OU `xms_edov` vrai (domaine du courriel vérifié par l'organisation Entra), OU
 *    compte PERSONNEL (locataire des comptes Microsoft, où le courriel est l'identifiant de connexion). Un compte
 *    professionnel sans ces revendications est REFUSÉ : le courriel d'Entra peut y être modifié par l'administrateur du
 *    locataire (faille « nOAuth ») ; `preferred_username` n'est JAMAIS utilisé.
 *  - Apple : `email_verified` vrai (booléen ou « true ») ; adresse de relais privée = refus explicite (elle ne
 *    correspond à aucun compte ni invitation).
 */
export function courrielVerifie(cle: CleFournisseur, profil: unknown): { ok: true; courriel: string } | { ok: false; motif: MotifRefus } {
  const p = (profil && typeof profil === "object" ? profil : {}) as Record<string, unknown>;
  const courriel = normaliserCourriel(p.email);
  if (!courriel) return { ok: false, motif: "courriel_non_verifie" };
  let verifie = false;
  if (cle === "google") verifie = p.email_verified === true;
  else if (cle === "microsoft") verifie = vrai(p.email_verified) || vrai(p.xms_edov) || p.tid === LOCATAIRE_MICROSOFT_PERSONNEL;
  else if (cle === "apple") verifie = vrai(p.email_verified);
  if (!verifie) return { ok: false, motif: "courriel_non_verifie" };
  if (cle === "apple" && courriel.endsWith(DOMAINE_RELAIS_APPLE)) return { ok: false, motif: "relais_apple" };
  return { ok: true, courriel };
}

export interface CompteTrouve {
  id: string;
  active: boolean;
  role: string;
  platformRole: string | null;
}

/**
 * Compte rattaché au courriel vérifié. Inconnu ou désactivé = même refus (aucune fuite d'existence). Compte de la
 * plateforme = refus (mot de passe + code seulement). Sous-traitant : permis, le provider Credentials l'envoie au portail.
 */
export function decisionCompte(c: CompteTrouve | null): { ok: true; userId: string } | { ok: false; motif: "inconnu" | "plateforme" } {
  if (!c || !c.active) return { ok: false, motif: "inconnu" };
  if (c.platformRole) return { ok: false, motif: "plateforme" };
  return { ok: true, userId: c.id };
}

/**
 * Invitation (nouveau compte ou compte existant) acceptée par un fournisseur : le courriel vérifié doit être EXACTEMENT
 * celui de l'invitation (après normalisation). Invitation absente / expirée / utilisée = refus.
 */
export function decisionInvitation(
  inv: { userId: string; courriel: string; compteExistant: boolean } | null,
  courrielVerifieFournisseur: string,
): { ok: true; mode: "nouveau" | "existant"; userId: string } | { ok: false; motif: "invitation_invalide" | "invitation_autre_courriel" } {
  if (!inv) return { ok: false, motif: "invitation_invalide" };
  const attendu = normaliserCourriel(inv.courriel);
  if (!attendu || attendu !== normaliserCourriel(courrielVerifieFournisseur)) return { ok: false, motif: "invitation_autre_courriel" };
  return { ok: true, mode: inv.compteExistant ? "existant" : "nouveau", userId: inv.userId };
}

/**
 * Étape suivante sur /login après le retour du fournisseur. « code » : le compte a la 2FA ACTIVE → champ du code
 * affiché d'emblée. « auto » : envoi automatique de la preuve (un rôle à 2FA obligatoire pas encore inscrit est,
 * comme avec le mot de passe, renvoyé vers /securite). Dans les deux cas le provider Credentials revérifie le code :
 * cette fonction ne sert qu'à l'affichage, jamais à sauter le second facteur.
 */
export function etapeApresFournisseur(totpActif: boolean): "code" | "auto" {
  return totpActif ? "code" : "auto";
}

// ── Preuve signée (fournisseur → provider Credentials) ─────────────────────────────────────────────────────────────

/** 5 minutes : le temps de taper le code 2FA. */
export const DUREE_PREUVE_MS = 5 * 60_000;

export interface PreuveExterne {
  userId: string;
  courriel: string;
  fournisseur: CleFournisseur;
  /** Expiration (ms depuis l'époque). */
  exp: number;
}

const hmac = (charge: string, secret: string) => createHmac("sha256", `${secret}:connexion-externe:v1`).update(charge).digest("base64url");

export function signerPreuve(p: PreuveExterne, secret: string): string {
  if (!secret) throw new Error("Secret de signature absent.");
  const charge = Buffer.from(JSON.stringify({ u: p.userId, c: p.courriel, f: p.fournisseur, e: p.exp }), "utf8").toString("base64url");
  return `${charge}.${hmac(charge, secret)}`;
}

/** Preuve valide (signature, forme, non expirée) ou null. */
export function lirePreuve(jeton: unknown, secret: string | undefined, maintenant = Date.now()): PreuveExterne | null {
  if (typeof jeton !== "string" || !secret || jeton.length > 1000) return null;
  const [charge, sig, reste] = jeton.split(".");
  if (!charge || !sig || reste !== undefined) return null;
  if (!secretsEgaux(sig, hmac(charge, secret))) return null;
  try {
    const o = JSON.parse(Buffer.from(charge, "base64url").toString("utf8")) as { u?: unknown; c?: unknown; f?: unknown; e?: unknown };
    const courriel = normaliserCourriel(o.c);
    const fournisseur = ORDRE_FOURNISSEURS.find((c) => c === o.f);
    if (typeof o.u !== "string" || !o.u || !courriel || !fournisseur || typeof o.e !== "number") return null;
    if (o.e <= maintenant || o.e > maintenant + DUREE_PREUVE_MS + 60_000) return null;
    return { userId: o.u, courriel, fournisseur, exp: o.e };
  } catch {
    return null;
  }
}

/**
 * Contrôle du provider Credentials quand la preuve REMPLACE le mot de passe : même compte (id ET courriel), actif,
 * jamais un compte de la plateforme. Le second facteur et tout le reste suivent le chemin ordinaire.
 */
export function preuveAcceptee(p: PreuveExterne, u: { id: string; email: string; active: boolean; platformRole: string | null }): boolean {
  return u.active && !u.platformRole && u.id === p.userId && normaliserCourriel(u.email) === p.courriel;
}

// ── Messages ──────────────────────────────────────────────────────────────────────────────────────────────────────

export const MESSAGE_AUCUN_COMPTE = "Aucun compte pour cette adresse. Demandez une invitation ou inscrivez votre entreprise.";
export const MESSAGE_PLATEFORME = "Ce compte exige la connexion par mot de passe et code.";

export function messageRefus(motif: string | undefined | null, fournisseur?: string): string {
  const f = fournisseur || "le fournisseur";
  switch (motif) {
    case "courriel_non_verifie": return `Votre adresse courriel n'est pas confirmée par ${f}. Confirmez-la chez ${f}, ou connectez-vous avec votre mot de passe.`;
    case "relais_apple": return "Partagez votre vraie adresse courriel avec l'application, ou utilisez un autre moyen de connexion.";
    case "inconnu": return MESSAGE_AUCUN_COMPTE;
    case "plateforme": return MESSAGE_PLATEFORME;
    case "invitation_autre_courriel": return `L'adresse confirmée par ${f} n'est pas celle de l'invitation. Utilisez le compte ${f} de l'adresse invitée, ou choisissez un mot de passe.`;
    case "invitation_invalide": return "Ce lien d'invitation n'est plus valide (déjà utilisé, remplacé ou expiré). Demandez une nouvelle invitation.";
    case "trop_essais": return "Trop d'essais de connexion. Attendez une minute, puis réessayez.";
    case "expire": return "La connexion a expiré. Recommencez.";
    default: return "La connexion avec ce fournisseur n'a pas abouti. Réessayez, ou connectez-vous avec votre mot de passe.";
  }
}
