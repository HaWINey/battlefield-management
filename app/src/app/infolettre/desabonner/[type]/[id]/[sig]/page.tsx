import { notFound } from "next/navigation";
import { lienDesabonnementValide } from "@/lib/infolettre/liens";
import { annulerDesabonnement, confirmerDesabonnement } from "../../../actions";
import { CadreInfolettre } from "../../../../cadre";
import { FormulaireDesabonnement } from "../../../formulaire";
import { getIdentite } from "@/lib/organisation/parametres";
import { orgDeLigne } from "@/lib/organisation/ligne";
import { organisationDisponible } from "@/lib/organisation/statut";
import { PageIndisponible } from "@/components/organisation/page-indisponible";

export const dynamic = "force-dynamic";

/** Table de la ligne désabonnée, par type de lien. */
const TABLES = { client: "Client", partenaire: "Referrer", soustraitant: "SousTraitant", destinataire: "CampagneDestinataire" } as const;

/**
 * Désabonnement (LCAP, L1-10) : afficher la page ne change rien, le bouton confirme ; « Annuler » pendant 10 minutes.
 *  - client | partenaire | soustraitant : l'infolettre seulement ;
 *  - destinataire : les courriels de campagne et de prospection de l'entreprise (adresse dans la table des désabonnements).
 */
export default async function DesabonnerPage({ params }: { params: { type: string; id: string; sig: string } }) {
  if (!lienDesabonnementValide(params.type, params.id, params.sig)) notFound();
  const desabonner = confirmerDesabonnement.bind(null, params.type, params.id, params.sig);
  const annuler = annulerDesabonnement.bind(null, params.type, params.id, params.sig);
  // Audit 2e organisation (C3) : identité de la compagnie de la LIGNE du lien (client, partenaire, sous-traitant,
  // destinataire), jamais celle de l'opératrice par défaut. Ligne inconnue : introuvable.
  const table = TABLES[params.type as keyof typeof TABLES];
  const orgId = table ? await orgDeLigne(table, "id", params.id) : null;
  if (!orgId) notFound();
  if (!(await organisationDisponible(orgId))) return <PageIndisponible />; // module 13 R15/R17
  const identite = await getIdentite(orgId);
  const { nom } = identite;
  const infolettre = params.type !== "destinataire";
  return (
    <CadreInfolettre sousTitre={infolettre ? "Infolettre" : "Courriels"} identite={identite}>
      <section className="space-y-4 rounded-xl border bg-card p-6 shadow-sm">
        <h1 className="text-xl font-bold tracking-tight">
          {infolettre ? <>Se désabonner de l&apos;infolettre</> : <>Se désabonner des courriels de {nom}</>}
        </h1>
        <p className="text-sm text-muted-foreground">
          {infolettre ? (
            <>Vous ne recevrez plus l&apos;infolettre hebdomadaire de {nom}.</>
          ) : (
            <>
              Vous ne recevrez plus nos courriels d&apos;information et de promotion. Les courriels liés à un dossier en cours
              (soumission, facture, rendez-vous) pourront encore vous parvenir.
            </>
          )}
        </p>
        <FormulaireDesabonnement
          desabonner={desabonner}
          annuler={annuler}
          fait={infolettre ? "C'est fait : vous ne recevrez plus l'infolettre." : "C'est fait : vous ne recevrez plus nos courriels d'information et de promotion."}
        />
      </section>
    </CadreInfolettre>
  );
}
