import { ActionMotDePasse } from "@/components/postiz/action-mot-de-passe";
import { administrateurs, etatEspacePostiz } from "@/lib/postiz/espace";
import { creerEspacePostizConsole } from "../../../actions";

const date = (iso: string) => new Date(iso).toLocaleString("fr-CA", { timeZone: "America/Toronto", dateStyle: "medium", timeStyle: "short" });

/**
 * Bloc « Espace Postiz » de la fiche entreprise (lot I2) : état (aucun / créé), bouton « Créer l'espace Postiz ».
 * Jamais pour l'opératrice. Aucun secret : la clé reste dans le coffre ; le mot de passe n'est montré qu'une fois.
 */
export async function BlocPostizConsole({ organizationId }: { organizationId: string }) {
  const e = await etatEspacePostiz(organizationId);
  if (e.operatrice) return null;
  const admins = await administrateurs(organizationId);
  return (
    <div className="space-y-2 rounded-md border p-3" data-postiz-console={e.fiche ? "cree" : e.configuree ? "manuel" : "aucun"}>
      <h3 className="font-medium">Espace Postiz</h3>
      {e.fiche ? (
        <p>
          Créé le {date(e.fiche.creeLe)}{e.fiche.creeParNom ? ` par ${e.fiche.creeParNom}` : ""} · compte <span className="font-mono">{e.fiche.courriel}</span>
          {e.fiche.compteExistant ? " (compte Postiz existant relié)" : ""}.
        </p>
      ) : e.configuree ? (
        <p className="text-muted-foreground">Configuration Postiz saisie à la main par l&apos;entreprise (aucun espace créé ici).</p>
      ) : (
        <p className="text-muted-foreground">Aucun espace.</p>
      )}
      {!e.disponible ? (
        <p className="text-xs text-muted-foreground">Création désactivée : POSTIZ_DATABASE_URL n&apos;est pas configurée sur le serveur.</p>
      ) : !e.fiche && e.configuree ? null : admins.length === 0 ? (
        <p className="text-xs text-muted-foreground">Aucun administrateur actif : impossible de créer le compte Postiz.</p>
      ) : (
        <ActionMotDePasse
          action={creerEspacePostizConsole.bind(null, organizationId)}
          bouton={e.fiche ? "Vérifier l'espace Postiz" : "Créer l'espace Postiz"}
          confirmer={e.fiche ? undefined : "Créer l'espace Postiz de cette entreprise ? Un compte Postiz est créé au courriel choisi."}
          variante={e.fiche ? "outline" : "default"}
        >
          {!e.fiche && (
            <div className="space-y-1">
              <label htmlFor="postiz-courriel" className="text-xs text-muted-foreground">Compte de connexion (administrateur de l&apos;entreprise)</label>
              <select id="postiz-courriel" name="courriel" defaultValue={admins[0].email} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
                {admins.map((a) => <option key={a.email} value={a.email}>{a.name} — {a.email}</option>)}
              </select>
            </div>
          )}
        </ActionMotDePasse>
      )}
      <p className="text-xs text-muted-foreground">
        Le menu « Publier » s&apos;affiche quand l&apos;espace est configuré ET que le module « Publications sociales » est inclus (Accès aux modules).
      </p>
    </div>
  );
}
