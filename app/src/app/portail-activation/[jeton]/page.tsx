import { HardHat } from "lucide-react";
import { compteDuJeton, ENTREPRISE_INCONNUE, MOT_DE_PASSE_MIN, nomDuJeton } from "@/lib/portail/activation";
import { ActivationForm } from "./activation-form";
import { jetonDEntrepriseBloquee } from "@/lib/organisation/jeton-bloque";
import { PageIndisponible } from "@/components/organisation/page-indisponible";

export const dynamic = "force-dynamic";
export const metadata = { title: "Activer mon accès — Portail des sous-traitants" };

/** Lien envoyé par Exemple : le sous-traitant choisit son mot de passe (une seule fois, 72 h). */
export default async function ActivationPortail({ params }: { params: { jeton: string } }) {
  if (await jetonDEntrepriseBloquee(params.jeton)) return <PageIndisponible />; // module 13 R15/R17
  const compte = await compteDuJeton(params.jeton);
  // Audit 2e organisation (C3) : nom de la compagnie qui a envoyé le lien (ligne du jeton), jamais celui par défaut.
  const entreprise = await nomDuJeton(params.jeton);
  const nom = entreprise ?? "Portail";
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10">
      <div className="mb-6 flex items-center gap-2 font-semibold">
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground"><HardHat className="h-5 w-5" /></span>
        <span className="leading-tight">{nom}<span className="block text-xs font-normal text-muted-foreground">Portail des sous-traitants</span></span>
      </div>
      {compte ? (
        <div className="rounded-lg border bg-card p-5">
          <h1 className="text-lg font-semibold">Bonjour {compte.nom}</h1>
          <p className="mb-4 text-sm text-muted-foreground">Choisissez votre mot de passe ({MOT_DE_PASSE_MIN} caractères ou plus). Ce lien ne fonctionne qu&apos;une fois.</p>
          <ActivationForm jeton={params.jeton} />
        </div>
      ) : (
        <div className="rounded-lg border bg-card p-5 text-sm" data-lien-invalide>
          Ce lien n&apos;est plus valide (déjà utilisé ou expiré). Demandez un nouveau lien à {entreprise ?? ENTREPRISE_INCONNUE}.
        </div>
      )}
    </div>
  );
}
