import { prisma } from "@/lib/prisma";
import { utilisateursEntreprise } from "@/lib/console/tableau";
import { DUREE_SUPPORT_MAX_MIN } from "@/lib/console/acces";
import { formatDateTime } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { FormulaireConsole } from "@/components/console/formulaire";
import { definirMembreActifConsole, demarrerSupportConsole, reinitialiser2faConsole } from "../../../actions";
import type { PropsOnglet } from "./index";

/** Onglet Utilisateurs : rôle, accès, dernière connexion (LoginEvent), 2FA ; réinitialiser la 2FA, désactiver, session support (R16). */
export async function OngletUtilisateurs({ organizationId, admin }: PropsOnglet) {
  const [membres, org] = await Promise.all([
    utilisateursEntreprise(organizationId),
    prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { estOperateur: true } }),
  ]);
  if (membres.length === 0) return <p className="text-sm text-muted-foreground">Aucun utilisateur.</p>;
  return (
    <ul className="divide-y rounded-md border text-sm">
      {membres.map((u) => {
        const modifiable = !u.plateforme && u.id !== admin.id;
        const supportPossible = modifiable && !org.estOperateur && u.membreActif && u.compteActif && u.role !== "SOUS_TRAITANT";
        return (
          <li key={u.id} className="space-y-2 px-4 py-3" data-utilisateur={u.id}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                <span className="font-medium">{u.nom}</span> <span className="text-muted-foreground">{u.courriel}</span>
                {u.plateforme && <span className="ml-2 text-xs text-muted-foreground">(plateforme : {u.plateforme})</span>}
              </span>
              <span className="text-muted-foreground">
                {u.role} · {u.membreActif ? "accès actif" : "accès désactivé"}{u.compteActif ? "" : " · compte inactif"} · 2FA{" "}
                {u.deuxFacteurs ? `active depuis le ${formatDateTime(u.deuxFacteurs)}` : "inactive"} · dernière connexion{" "}
                {u.derniereConnexion ? formatDateTime(u.derniereConnexion) : "jamais"}
              </span>
            </div>
            {modifiable && (
              <div className="flex flex-wrap items-start gap-2">
                {u.deuxFacteurs && (
                  <FormulaireConsole action={reinitialiser2faConsole.bind(null, organizationId, u.id)} bouton="Réinitialiser la 2FA" variante="outline" succes="2FA réinitialisée" confirmer={`Réinitialiser la 2FA de ${u.nom} ?`} />
                )}
                <FormulaireConsole
                  action={definirMembreActifConsole.bind(null, organizationId, u.id, !u.membreActif)}
                  bouton={u.membreActif ? "Désactiver l'accès" : "Réactiver l'accès"}
                  variante={u.membreActif ? "destructive" : "secondary"}
                  confirmer={u.membreActif ? `Désactiver l'accès de ${u.nom} à cette entreprise ?` : undefined}
                />
              </div>
            )}
            {supportPossible && (
              <details>
                <summary className="cursor-pointer text-xs text-muted-foreground">Se connecter en tant que {u.nom} (session support)</summary>
                <FormulaireConsole action={demarrerSupportConsole.bind(null, organizationId, u.id)} bouton="Ouvrir la session support" className="mt-2 grid max-w-xl gap-2" succes="Session support ouverte">
                  <Input name="motif" required minLength={5} placeholder="Motif (obligatoire, visible dans le journal de l'entreprise)" />
                  <label className="flex items-center gap-2 text-xs">
                    Durée (min, max {DUREE_SUPPORT_MAX_MIN})
                    <Input name="duree" type="number" min={5} max={DUREE_SUPPORT_MAX_MIN} defaultValue={30} className="h-8 w-24" />
                  </label>
                  <label className="flex items-center gap-2 text-xs">
                    <input type="checkbox" name="ecriture" /> Permettre les modifications (lecture seule par défaut)
                  </label>
                </FormulaireConsole>
              </details>
            )}
          </li>
        );
      })}
    </ul>
  );
}
