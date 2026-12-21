/**
 * VERROU N° 3 du portail : chaque page, action et route du portail commence par exigerPortail()
 * (ou exigerPortailApi()), qui vérifie dans l'ordre :
 *   1. AUTHENTIFICATION : une session existe ;
 *   2. RÔLE : c'est un compte SOUS_TRAITANT (un employé de Exemple est renvoyé au CRM) ;
 *   3. COMPTE relu EN BASE à chaque requête (vue portail.compte) : actif et lié à un sous-traitant —
 *      désactiver le compte coupe l'accès immédiatement, sans attendre l'expiration de la session.
 * Le RATTACHEMENT AU PROJET est ensuite vérifié par la lecture elle-même : les vues ne renvoient
 * que les projets attitrés et actifs (lecture.ts) ; un projet non attitré donne « introuvable ».
 */
import { notFound, redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { authBrut } from "@/auth";
import { PortailFerme, type ComptePortail } from "./db";
import { lireCompte } from "./lecture";

export type EtatPortail =
  | { etat: "ok"; compte: ComptePortail }
  | { etat: "non-connecte" }
  | { etat: "pas-sous-traitant" }
  // uid : compte connecté (organisation.ts en tire l'entreprise à nommer dans le gabarit ; rien d'autre n'est lu ici).
  | { etat: "inactif"; uid: string }
  | { etat: "ferme"; uid: string }
  | { etat: "suspendu"; uid: string };

/** Session brute → identifiant d'un compte SOUS_TRAITANT (étapes 1 et 2). */
async function sessionSousTraitant(): Promise<{ uid: string } | "non-connecte" | "pas-sous-traitant" | { suspendu: string }> {
  const s = await authBrut();
  const u = s?.user as { id?: string; role?: string; portailSuspendu?: boolean } | undefined;
  if (!u?.id) return "non-connecte";
  if (u.role !== "SOUS_TRAITANT") return "pas-sous-traitant";
  // Module 13 R15/R17 : entreprise du sous-traitant suspendue ou fermée (relu à CHAQUE lecture de la session par le
  // rappel jwt de src/auth.ts, côté serveur) → portail indisponible. Rien n'est lu ici hors de la session.
  if (u.portailSuspendu) return { suspendu: u.id };
  return { uid: u.id };
}

export async function etatPortail(): Promise<EtatPortail> {
  const s = await sessionSousTraitant();
  if (s === "non-connecte") return { etat: "non-connecte" };
  if (s === "pas-sous-traitant") return { etat: "pas-sous-traitant" };
  if ("suspendu" in s) return { etat: "suspendu", uid: s.suspendu };
  try {
    const compte = await lireCompte(s.uid);
    return compte ? { etat: "ok", compte } : { etat: "inactif", uid: s.uid };
  } catch (e) {
    if (e instanceof PortailFerme) return { etat: "ferme", uid: s.uid };
    throw e;
  }
}

/** Pages et actions du portail. Compte inactif ou portail fermé → « introuvable » (le gabarit explique). */
export async function exigerPortail(): Promise<ComptePortail> {
  const e = await etatPortail();
  if (e.etat === "non-connecte") redirect("/login");
  if (e.etat === "pas-sous-traitant") redirect("/dashboard");
  if (e.etat !== "ok") notFound();
  return e.compte;
}

/** Routes API du portail : la même vérification, avec une réponse JSON au lieu d'une redirection. */
export async function exigerPortailApi(): Promise<ComptePortail | NextResponse> {
  const e = await etatPortail();
  if (e.etat === "ok") return e.compte;
  const [status, error] =
    e.etat === "non-connecte" ? [401, "Connectez-vous pour continuer."]
    : e.etat === "pas-sous-traitant" ? [403, "Réservé aux comptes sous-traitants."]
    : e.etat === "ferme" ? [503, "Le portail n'est pas encore ouvert."]
    : e.etat === "suspendu" ? [503, "Le portail est temporairement indisponible."]
    // Audit M3 : sans organisation connue ici (chemin de LECTURE, aucune base du CRM), jamais le nom de l'opératrice.
    : [403, "Votre accès a été désactivé. Communiquez avec l'entreprise qui vous a donné accès."];
  return NextResponse.json({ error }, { status });
}
