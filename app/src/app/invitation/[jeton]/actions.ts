"use server";

import { headers } from "next/headers";
import { accepterInvitation, accepterInvitationCompteExistant, erreurMotDePasse } from "@/lib/organisation/invitation";
import { limiteParFenetre } from "@/lib/securite/limite-base";
import { redirect } from "next/navigation";

/** Essais par IP (CF-Connecting-IP) : 10 par 15 minutes, compteur EN BASE (lib/securite/limite-base.ts). */
const ESSAIS = 10;
const FENETRE_MS = 15 * 60_000;

/** Accepter l'invitation : choisir son mot de passe (page publique, protégée par le lien à usage unique). */
export async function accepterInvitationPublique(jeton: string, motDePasse: string, confirmation: string): Promise<{ ok: boolean; error?: string }> {
  const ip = headers().get("cf-connecting-ip")?.trim() || "sans-cf";
  if (!(await limiteParFenetre(`invitation:ip:${ip}`, ESSAIS, FENETRE_MS)).ok) return { ok: false, error: "Trop d'essais. Réessayez dans 15 minutes." };
  if (typeof jeton !== "string" || typeof motDePasse !== "string" || typeof confirmation !== "string") return { ok: false, error: "Saisie invalide." };
  const err = erreurMotDePasse(motDePasse, confirmation);
  if (err) return { ok: false, error: err };
  const r = await accepterInvitation(jeton, motDePasse, confirmation);
  return r.ok ? { ok: true } : { ok: false, error: r.erreur };
}

/**
 * Accepter l'invitation d'un compte EXISTANT (décision du 2026-12-19) : la personne doit être connectée à SON compte
 * (session CRM, jamais une session support) ; aucun mot de passe n'est touché. Appartenance activée dans l'entreprise.
 */
export async function accepterInvitationConnecte(jeton: string): Promise<{ ok: boolean; error?: string; organisation?: string }> {
  const ip = headers().get("cf-connecting-ip")?.trim() || "sans-cf";
  if (!(await limiteParFenetre(`invitation:ip:${ip}`, ESSAIS, FENETRE_MS)).ok) return { ok: false, error: "Trop d'essais. Réessayez dans 15 minutes." };
  if (typeof jeton !== "string") return { ok: false, error: "Saisie invalide." };
  const { auth } = await import("@/auth");
  const s = await auth();
  const u = s?.user as { id?: string; support?: unknown; plateforme?: unknown } | undefined;
  if (!u?.id || u.support || u.plateforme) return { ok: false, error: "Connectez-vous à votre compte pour accepter l'invitation." };
  const r = await accepterInvitationCompteExistant(jeton, u.id);
  return r.ok ? { ok: true, organisation: r.organisation } : { ok: false, error: r.erreur };
}

/**
 * « Continuer avec Google / Microsoft / Apple » sur une invitation valide (nouveau compte ou compte existant) : jeton
 * mémorisé dans le témoin d'intention, puis départ chez le fournisseur. Au retour (lib/auth/fournisseurs-serveur.ts),
 * l'invitation n'est acceptée que si le courriel VÉRIFIÉ par le fournisseur est exactement celui de l'invitation.
 */
export async function continuerInvitationAvecFournisseur(formData: FormData): Promise<void> {
  const jeton = formData.get("jeton");
  const { jetonBienForme, invitationDuJeton } = await import("@/lib/organisation/invitation");
  if (!jetonBienForme(jeton)) redirect("/login");
  const ip = headers().get("cf-connecting-ip")?.trim() || "sans-cf";
  if (!(await limiteParFenetre(`invitation:ip:${ip}`, ESSAIS, FENETRE_MS)).ok) redirect(`/invitation/${jeton}?externe=trop_essais`);
  const { fournisseursOfferts } = await import("@/lib/auth/fournisseurs");
  const f = fournisseursOfferts().find((x) => x.cle === formData.get("fournisseur"));
  if (!f || !(await invitationDuJeton(jeton))) redirect(`/invitation/${jeton}?externe=invitation_invalide`);
  const { poserIntention } = await import("@/lib/auth/fournisseurs-serveur");
  poserIntention({ invitation: jeton, retour: "/dashboard" });
  const { signIn } = await import("@/auth");
  await signIn(f.idAuthjs, { redirectTo: "/login" });
}
