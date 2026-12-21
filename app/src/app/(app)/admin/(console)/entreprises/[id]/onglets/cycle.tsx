import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { formatDateTime } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormulaireConsole } from "@/components/console/formulaire";
import { exporterConsole, fermerConsole, reactiverConsole, revoquerMcpConsole, supprimerConsole, suspendreConsole } from "../../../actions";
import { LIBELLE_STATUT } from "../../statuts";
import type { PropsOnglet } from "./index";

const LIBELLE_EXPORT = { EN_ATTENTE: "en attente", EN_COURS: "en cours", PRET: "prêt", ECHEC: "échec", EXPIRE: "expiré" } as const;
const octets = (n: bigint | null) => {
  if (n == null) return "—";
  const v = Number(n);
  return v >= 1e9 ? `${(v / 1e9).toFixed(2)} Go` : v >= 1e6 ? `${(v / 1e6).toFixed(1)} Mo` : `${Math.ceil(v / 1e3)} ko`;
};

/**
 * Onglet « Cycle de vie » (module 13 R15/R17) : suspendre / réactiver, exporter, fermer, supprimer définitivement.
 * L'organisation opératrice : rien (garde serveur aussi dans lib/console/cycle.ts).
 */
export async function OngletCycle({ organizationId }: PropsOnglet) {
  const org = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: { id: true, nom: true, estOperateur: true, statut: true, statutAvantSuspension: true, suspendueLe: true, motifSuspension: true, fermeeLe: true, suppressionPrevueLe: true, mcpRevoqueLe: true },
  });
  if (org.estOperateur) {
    return <p className="text-sm text-muted-foreground" data-cycle-operatrice="">L&apos;organisation opératrice ne peut jamais être suspendue, fermée ni supprimée.</p>;
  }
  const exports = await prismaPourOrg(prisma, organizationId).exportOrganisation.findMany({ orderBy: { createdAt: "desc" }, take: 10 });
  const maintenant = new Date();
  const suppressionPossible = org.statut === "FERMEE" && !!org.suppressionPrevueLe && org.suppressionPrevueLe <= maintenant;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="space-y-3 text-sm">
        <h2 className="text-base font-medium">État</h2>
        <p data-statut={org.statut}>
          <strong>{LIBELLE_STATUT[org.statut]}</strong>
          {org.statut === "SUSPENDUE" && org.suspendueLe && <> depuis le {formatDateTime(org.suspendueLe)}</>}
          {org.statut === "FERMEE" && org.fermeeLe && <> depuis le {formatDateTime(org.fermeeLe)}</>}
          {org.motifSuspension && (org.statut === "SUSPENDUE" || org.statut === "FERMEE") && <> — motif : {org.motifSuspension}</>}
        </p>
        {org.statut === "FERMEE" && org.suppressionPrevueLe && (
          <p className="text-muted-foreground">Suppression prévue à partir du {formatDateTime(org.suppressionPrevueLe)} — jamais sans votre confirmation ci-dessous.</p>
        )}
        {(org.statut === "SUSPENDUE" || org.statut === "FERMEE") && (
          <FormulaireConsole action={reactiverConsole.bind(null, org.id)} bouton={org.statut === "FERMEE" ? "Annuler la fermeture et réactiver" : "Réactiver"} succes="Entreprise réactivée" confirmer={`Réactiver « ${org.nom} » (statut ${LIBELLE_STATUT[org.statutAvantSuspension ?? "ACTIVE"]}) ?`} />
        )}
        {(org.statut === "ESSAI" || org.statut === "ACTIVE") && (
          <FormulaireConsole action={suspendreConsole.bind(null, org.id)} bouton="Suspendre" variante="destructive" succes="Entreprise suspendue" confirmer={`Suspendre « ${org.nom} » ? Connexions, jobs, pages publiques et connecteur seront coupés (données intactes).`}>
            <div className="space-y-1">
              <Label htmlFor="motif-suspension">Motif (journalisé, visible par l&apos;entreprise dans son journal)</Label>
              <Input id="motif-suspension" name="motif" required minLength={3} maxLength={500} />
            </div>
          </FormulaireConsole>
        )}
        <p className="text-xs text-muted-foreground">
          Suspendue ou fermée : connexion refusée (message clair), sessions coupées au prochain appel, jobs laissés en attente,
          pages publiques « temporairement indisponible », connecteur IA (Claude, ChatGPT, Grok) refusé. Aucune donnée n&apos;est modifiée.
        </p>
      </section>

      <section className="space-y-3 text-sm" data-connecteur-mcp="">
        <h2 className="text-base font-medium">Connecteur Claude</h2>
        <p className="text-muted-foreground">
          Coupe tout de suite toutes les connexions Claude de l&apos;entreprise (jetons émis avant maintenant) ; ses administrateurs
          pourront le reconnecter depuis Claude. Les autres entreprises ne sont pas touchées.
          {org.mcpRevoqueLe && <> Dernière coupure : {formatDateTime(org.mcpRevoqueLe)}.</>}
        </p>
        <FormulaireConsole action={revoquerMcpConsole.bind(null, org.id)} bouton="Couper le connecteur Claude" variante="destructive" succes="Accès du connecteur coupés" confirmer={`Couper toutes les connexions Claude de « ${org.nom} » ?`} />
      </section>

      <section className="space-y-3 text-sm">
        <h2 className="text-base font-medium">Export complet</h2>
        <p className="text-muted-foreground">ZIP : JSON + un CSV par table, membres, fichiers de l&apos;entreprise. Lien valable 7 jours (vous, et ses propriétaires par courriel, mot de passe redemandé).</p>
        <FormulaireConsole action={exporterConsole.bind(null, org.id)} bouton="Préparer un export" variante="outline" succes="Export demandé (job en file)" vider>
          <div className="space-y-1">
            <Label htmlFor="motif-export">Motif (facultatif)</Label>
            <Input id="motif-export" name="motif" maxLength={500} />
          </div>
        </FormulaireConsole>
        {exports.length > 0 && (
          <ul className="divide-y rounded-md border" data-exports="">
            {exports.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 p-2">
                <span>
                  {formatDateTime(e.createdAt)} · {LIBELLE_EXPORT[e.statut]}
                  {e.statut === "PRET" && <> · {octets(e.taille)} · {e.nbLignes} lignes, {e.nbFichiers} fichiers · jusqu&apos;au {e.expireLe ? formatDateTime(e.expireLe) : "—"}</>}
                  {e.statut === "ECHEC" && e.erreur && <> · {e.erreur}</>}
                </span>
                {e.statut === "PRET" && e.expireLe && e.expireLe > maintenant && (
                  <a className="text-primary underline" href={`/api/plateforme/export/${org.id}/${e.id}`}>Télécharger</a>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {org.statut !== "FERMEE" && (
        <section className="space-y-3 text-sm">
          <h2 className="text-base font-medium">Fermer l&apos;entreprise</h2>
          <p className="text-muted-foreground">
            Prépare un export complet, bloque l&apos;entreprise (comme suspendue) et planifie sa suppression dans 30 jours.
            La suppression ne se fera qu&apos;après votre confirmation ici.
          </p>
          <FormulaireConsole action={fermerConsole.bind(null, org.id)} bouton="Fermer l'entreprise" variante="destructive" succes="Entreprise fermée, export en préparation" confirmer={`Fermer « ${org.nom} » ?`}>
            <div className="space-y-1">
              <Label htmlFor="motif-fermeture">Motif</Label>
              <Input id="motif-fermeture" name="motif" required minLength={3} maxLength={500} />
            </div>
          </FormulaireConsole>
        </section>
      )}

      {org.statut === "FERMEE" && (
        <section className="space-y-3 rounded-md border border-destructive/40 p-3 text-sm" data-suppression={suppressionPossible ? "possible" : "attente"}>
          <h2 className="text-base font-medium">Suppression définitive</h2>
          {suppressionPossible ? (
            <FormulaireConsole action={supprimerConsole.bind(null, org.id)} bouton="Supprimer définitivement" variante="destructive" succes="Entreprise supprimée" confirmer={`Supprimer DÉFINITIVEMENT « ${org.nom} », ses données et ses fichiers ? Irréversible.`}>
              <div className="space-y-1">
                <Label htmlFor="confirmation">Retapez le nom exact de l&apos;entreprise : {org.nom}</Label>
                <Input id="confirmation" name="confirmation" required autoComplete="off" />
              </div>
            </FormulaireConsole>
          ) : (
            <p className="text-muted-foreground">Possible à partir du {org.suppressionPrevueLe ? formatDateTime(org.suppressionPrevueLe) : "—"} (30 jours après la fermeture).</p>
          )}
        </section>
      )}
    </div>
  );
}
