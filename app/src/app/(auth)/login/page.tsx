import { LoginForm } from "./login-form";
import { EffacerCopiesTerrain } from "@/components/hors-ligne/effacer-copies";
import { MESSAGE_FERMEE, MESSAGE_SUSPENDUE } from "@/lib/organisation/statut";
import { fournisseursOfferts } from "@/lib/auth/fournisseurs";
import { LIBELLE_FOURNISSEUR, messageRefus, ORDRE_FOURNISSEURS } from "@/lib/auth/fournisseurs-regles";
import { preuveEnCours } from "@/lib/auth/fournisseurs-serveur";

type Param = string | string[] | undefined;

export default function LoginPage({ searchParams }: { searchParams?: { callbackUrl?: Param; raison?: Param; externe?: Param; erreur_externe?: Param; fournisseur?: Param; error?: Param } }) {
  const callbackUrl = typeof searchParams?.callbackUrl === "string" ? searchParams.callbackUrl : undefined;
  // Fournisseurs d'identité (lib/auth/) : boutons seulement si actifs ET configurés ; retour avec une preuve (témoin).
  const fournisseurs = fournisseursOfferts().map((f) => ({ cle: f.cle, libelle: f.libelle }));
  const preuve = searchParams?.externe === "auto" || searchParams?.externe === "code" ? preuveEnCours() : null;
  const externe = preuve ? { courriel: preuve.courriel, fournisseur: LIBELLE_FOURNISSEUR[preuve.fournisseur], code: searchParams?.externe === "code" } : undefined;
  const cleF = ORDRE_FOURNISSEURS.find((c) => c === searchParams?.fournisseur);
  const erreurExterne = typeof searchParams?.erreur_externe === "string"
    ? searchParams.erreur_externe
    : searchParams?.externe && !preuve ? "expire" : typeof searchParams?.error === "string" ? "erreur" : undefined;
  // Session coupée par la suspension ou la fermeture de l'entreprise (module 13 R15/R17, /api/session/fin).
  const avis = erreurExterne ? messageRefus(erreurExterne, cleF ? LIBELLE_FOURNISSEUR[cleF] : undefined) : searchParams?.raison === "suspendue" ? MESSAGE_SUSPENDUE : searchParams?.raison === "fermee" ? MESSAGE_FERMEE : searchParams?.raison === "acces" ? "Votre accès a changé. Reconnectez-vous." : searchParams?.raison === "expiree" ? "Votre session est terminée (12 h au plus sur le terrain). Reconnectez-vous." : undefined;
  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-muted/40 p-4">
      {/* Halos décoratifs — donnent de la profondeur à l'écran d'accueil */}
      <div
        aria-hidden
        className="pointer-events-none absolute -top-32 right-[-10%] h-96 w-96 rounded-full bg-primary/15 blur-3xl"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-40 left-[-10%] h-96 w-96 rounded-full bg-primary/10 blur-3xl"
      />
      <LoginForm callbackUrl={callbackUrl} avis={avis} fournisseurs={fournisseurs} externe={externe} lienInscription={erreurExterne === "inconnu"} />
      <EffacerCopiesTerrain />
    </main>
  );
}
