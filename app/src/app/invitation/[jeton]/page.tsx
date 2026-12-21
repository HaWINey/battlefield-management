import { invitationDuJeton, LIEN_INVALIDE, MOT_DE_PASSE_MIN } from "@/lib/organisation/invitation";
import { NOM_PLATEFORME } from "@/lib/organisation/invitation-courriel";
import { AccepterInvitation, FormulaireInvitation } from "./formulaire";
import { auth } from "@/auth";
import { jetonDEntrepriseBloquee } from "@/lib/organisation/jeton-bloque";
import { PageIndisponible } from "@/components/organisation/page-indisponible";
import { Button } from "@/components/ui/button";
import { fournisseursOfferts } from "@/lib/auth/fournisseurs";
import { LIBELLE_FOURNISSEUR, messageRefus, ORDRE_FOURNISSEURS } from "@/lib/auth/fournisseurs-regles";
import { continuerInvitationAvecFournisseur } from "./actions";

/** Boutons des fournisseurs d'identité actifs (aucun par défaut). Le courriel vérifié doit être celui de l'invitation. */
function BoutonsFournisseurs({ jeton, verbe }: { jeton: string; verbe: string }) {
  const fournisseurs = fournisseursOfferts();
  if (!fournisseurs.length) return null;
  return (
    <div className="mt-4 space-y-2" data-fournisseurs>
      <p className="text-center text-xs text-muted-foreground">ou</p>
      {fournisseurs.map((f) => (
        <form key={f.cle} action={continuerInvitationAvecFournisseur}>
          <input type="hidden" name="jeton" value={jeton} />
          <input type="hidden" name="fournisseur" value={f.cle} />
          <Button type="submit" variant="outline" className="w-full" data-fournisseur={f.cle}>{verbe} avec {f.libelle}</Button>
        </form>
      ))}
      <p className="text-xs text-muted-foreground">L&apos;adresse confirmée par le fournisseur doit être celle qui a reçu cette invitation.</p>
    </div>
  );
}

export const dynamic = "force-dynamic";
export const metadata = { title: "Invitation" };

/**
 * Invitation du propriétaire d'une nouvelle entreprise (T13.5) : il choisit son mot de passe (une seule fois, 72 h),
 * puis se connecte sur /login (2FA imposée au rôle ADMIN). Page de la PLATEFORME (« Battlefield »), jamais à
 * l'identité de l'organisation opératrice (R23). Lien invalide : un message, rien d'autre.
 */
export default async function PageInvitation({ params, searchParams }: { params: { jeton: string }; searchParams?: { externe?: string | string[]; fournisseur?: string | string[] } }) {
  if (await jetonDEntrepriseBloquee(params.jeton)) return <PageIndisponible />; // module 13 R15/R17
  const inv = await invitationDuJeton(params.jeton);
  // Refus au retour d'un fournisseur d'identité (lib/auth/fournisseurs-serveur.ts).
  const cleF = ORDRE_FOURNISSEURS.find((c) => c === searchParams?.fournisseur);
  const refusExterne = typeof searchParams?.externe === "string" ? messageRefus(searchParams.externe, cleF ? LIBELLE_FOURNISSEUR[cleF] : undefined) : null;
  // Compte existant : acceptation connecté à SON compte (décision du 2026-12-19), jamais un choix de mot de passe.
  const u = inv?.compteExistant ? ((await auth())?.user as { id?: string; support?: unknown } | undefined) : undefined;
  const sessionUid = u && !u.support ? u.id : undefined;
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10">
      <div className="mb-6 font-semibold">{NOM_PLATEFORME}</div>
      {refusExterne && <p className="mb-4 text-sm text-destructive" data-refus-fournisseur>{refusExterne}</p>}
      {inv?.compteExistant ? (
        <div className="rounded-lg border bg-card p-5">
          <h1 className="text-lg font-semibold">Invitation</h1>
          <p className="mb-4 text-sm text-muted-foreground">
            Vous êtes invité à {inv.role === "ADMIN" ? "administrer" : "rejoindre"} l&apos;espace « {inv.organisation} » avec votre compte existant.
            Ce lien ne fonctionne qu&apos;une fois ; votre mot de passe ne change pas.
          </p>
          {sessionUid === inv.userId ? (
            <AccepterInvitation jeton={params.jeton} />
          ) : (
            <p className="text-sm" data-connexion-requise>
              {sessionUid ? "Vous êtes connecté avec un autre compte : déconnectez-vous, puis " : ""}
              <a className="underline" href={`/login?callbackUrl=${encodeURIComponent(`/invitation/${params.jeton}`)}`}>connectez-vous avec le courriel qui a reçu ce lien</a> pour accepter.
            </p>
          )}
          {!sessionUid && <BoutonsFournisseurs jeton={params.jeton} verbe="Accepter" />}
        </div>
      ) : inv ? (
        <div className="rounded-lg border bg-card p-5">
          <h1 className="text-lg font-semibold">Bonjour {inv.nom}</h1>
          <p className="mb-4 text-sm text-muted-foreground">
            Vous êtes invité à {inv.role === "ADMIN" ? "administrer" : "rejoindre"} l&apos;espace « {inv.organisation} ». Choisissez votre mot de passe ({MOT_DE_PASSE_MIN} caractères ou plus).
            Ce lien ne fonctionne qu&apos;une fois. Vous vous connecterez ensuite avec {inv.courriel}{inv.role === "ADMIN" || inv.role === "COMPTABLE" ? " et activerez la vérification en deux étapes" : ""}.
          </p>
          <FormulaireInvitation jeton={params.jeton} />
          <BoutonsFournisseurs jeton={params.jeton} verbe="Continuer" />
        </div>
      ) : (
        <div className="rounded-lg border bg-card p-5 text-sm" data-lien-invalide>{LIEN_INVALIDE}</div>
      )}
    </div>
  );
}
