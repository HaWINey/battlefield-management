"use server";

import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { signIn } from "@/auth";
import { cheminRetourSur } from "@/lib/mcp/oauth-jetons";
import { prisma } from "@/lib/prisma";
import { ignorerErreur } from "@/lib/journal";
import { doitActiver2fa } from "@/lib/securite/deux-facteurs";
import { accueilDuRole } from "@/lib/securite/permissions";
import { MESSAGE_FERMEE, MESSAGE_SUSPENDUE } from "@/lib/organisation/statut";
import { fournisseursOfferts } from "@/lib/auth/fournisseurs";
import { messageRefus } from "@/lib/auth/fournisseurs-regles";
import { effacerIntention, effacerPreuve, lireIntention, poserIntention, preuveBrute, preuveEnCours } from "@/lib/auth/fournisseurs-serveur";
import { limiteParFenetre } from "@/lib/securite/limite-base";
import { headers } from "next/headers";

export interface LoginState {
  error?: string;
  /** Mot de passe accepté, compte à 2FA : afficher le champ du code. */
  demanderCode?: boolean;
  /** Consigne neutre (pas une erreur), ex. l'étape du code. */
  info?: string;
  /** Courriel en cours (affiché à l'étape du code). */
  courriel?: string;
  /** Connexion par un fournisseur d'identité (preuve dans un témoin) : le formulaire n'a ni courriel ni mot de passe. */
  externe?: boolean;
}

/**
 * « Continuer avec Google / Microsoft / Apple » : retour mémorisé (chemin interne seulement) puis départ chez le
 * fournisseur (état, PKCE et nonce gérés par Auth.js). La suite : lib/auth/fournisseurs-serveur.ts.
 */
export async function connexionFournisseur(formData: FormData): Promise<void> {
  const f = fournisseursOfferts().find((x) => x.cle === formData.get("fournisseur"));
  if (!f) redirect("/login?erreur_externe=erreur");
  const ip = headers().get("cf-connecting-ip")?.trim() || "sans-cf";
  if (!(await limiteParFenetre(`externe:depart:${ip}`, 10, 60_000)).ok) redirect("/login?erreur_externe=trop_essais");
  const retour = cheminRetourSur(formData.get("callbackUrl"), process.env.AUTH_URL || "https://crm.example.com");
  poserIntention({ retour });
  await signIn(f.idAuthjs, { redirectTo: "/login" });
}

export async function authenticate(
  _prevState: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const externe = formData.get("externe") === "1";
  const preuve = externe ? preuveEnCours() : null;
  if (externe && !preuve) return { error: messageRefus("expire") };
  const email = preuve ? preuve.courriel : String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  const code = String(formData.get("code") ?? "");

  // Compte du portail des sous-traitants : retour DIRECT au portail. Passer par /dashboard ferait une
  // 2e redirection (verrou n° 1) que Next ne suit pas dans la réponse de l'action → page en erreur.
  // Ne sert qu'en cas de succès : un échec renvoie le même message quel que soit le compte.
  // Même règle pour la 2FA à activer (renvoi vers /securite) et pour un rôle sans accès au tableau de bord
  // (chargé de projet → /projets) : on vise directement la page finale, une seule redirection.
  const compte = await prisma.user.findUnique({ where: { email: email.toLowerCase().trim() }, select: { id: true, role: true } }).catch(ignorerErreur("connexion"));
  let retour = compte?.role === "SOUS_TRAITANT"
    ? "/portail"
    : // Retour à la page demandée (ex. autorisation du connecteur Claude) — chemin interne seulement.
      cheminRetourSur(preuve ? lireIntention().retour : formData.get("callbackUrl"), process.env.AUTH_URL || "https://crm.example.com");
  if (compte && compte.role !== "SOUS_TRAITANT") {
    if (await doitActiver2fa(compte.id, compte.role).catch(() => false)) retour = "/securite";
    else if (retour === "/dashboard") retour = accueilDuRole(compte.role);
  }

  try {
    if (preuve) await signIn("credentials", { preuve: preuveBrute(), code, redirectTo: retour });
    else await signIn("credentials", { email, password, code, redirectTo: retour });
    return {};
  } catch (error) {
    if (error instanceof AuthError) {
      switch (error.type) {
        case "CredentialsSignin": {
          const c = (error as { code?: string }).code;
          const x = preuve ? { externe: true } : {};
          if (c === "code_requis") return { info: "Entrez le code à 6 chiffres de votre application d'authentification, ou un de vos codes de secours.", demanderCode: true, courriel: email, ...x };
          if (c === "code_invalide") return { error: "Code de vérification invalide. Vérifiez l'heure du téléphone, ou utilisez un code de secours.", demanderCode: true, courriel: email, ...x };
          if (c === "entreprise_suspendue") return { error: MESSAGE_SUSPENDUE };
          if (c === "entreprise_fermee") return { error: MESSAGE_FERMEE };
          if (c === "trop_essais") return { error: "Trop d'essais de connexion. Attendez une minute, puis réessayez.", demanderCode: !!code, courriel: email, ...x };
          if (preuve) return { error: "Connexion impossible avec ce compte. Connectez-vous avec votre mot de passe ou demandez une invitation." };
          return { error: "Courriel ou mot de passe invalide." };
        }
        default:
          return { error: "Une erreur est survenue lors de la connexion." };
      }
    }
    // Les redirections (succès) doivent se propager. Connexion par fournisseur réussie : preuve et intention effacées.
    if (preuve) { effacerPreuve(); effacerIntention(); }
    throw error;
  }
}
