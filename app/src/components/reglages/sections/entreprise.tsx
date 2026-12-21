import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { FormulaireEntreprise } from "@/app/(app)/admin/entreprise/formulaire";
import { SpecimenCheque } from "@/app/(app)/admin/entreprise/specimen";
import { apercuSpecimenCheque } from "@/lib/marque/serveur";
import { LienOnglet } from "../lien";
import { demarrageActif } from "@/lib/projects/sans-soumission";
import { GABARIT_DEFAUT, lireGabaritConfirmation } from "@/lib/projects/courriel-confirmation";
import { lireFermetures } from "@/lib/projects/calendrier";
import { GABARITS_DEPART, itemsValides } from "@/lib/projects/gabarits";
import { CarteReglagesDemarrage, GabaritsDemarrage, type GabaritAffiche } from "@/components/demarrage-projet/reglages-demarrage";

const LIEN = "text-primary underline-offset-4 hover:underline";

/** Onglet Entreprise : identité imprimée sur les documents (formulaire inscrit au magasin « Enregistrer tout »). */
export default async function SectionEntreprise() {
  await requireRole("ADMIN");
  const organizationId = await getOrgId();
  const db = prismaPourOrg(prisma, organizationId);
  const [s, actifDemarrage] = await Promise.all([db.organizationSettings.findUniqueOrThrow({ where: { organizationId } }), demarrageActif()]);
  // Module 16 : gabarits des tâches administratives (seulement si la fonction est active).
  const gabarits: GabaritAffiche[] = actifDemarrage
    ? (await db.projectStartTemplate.findMany({ orderBy: { createdAt: "asc" } })).map((g) => ({ id: g.id, nom: g.nom, typeSoumission: g.typeSoumission, actif: g.actif, items: itemsOuVide(g.items) }))
    : [];
  return (
    <div className="space-y-6">
      <PageHeader title="Entreprise" description="Identité imprimée sur les soumissions, factures, courriels et pages publiques." />
      <ul className="flex flex-col gap-1.5 text-sm sm:flex-row sm:flex-wrap sm:gap-x-6">
        <li><LienOnglet href="/reglages/marque" className={LIEN}>Image de marque (logo, couleurs, polices, ton) →</LienOnglet></li>
        <li><LienOnglet href="/reglages/integrations" className={LIEN}>Intégrations (réseaux sociaux, messages, textos) →</LienOnglet></li>
        <li><LienOnglet href="/reglages/abonnement" className={LIEN}>Modules et abonnement →</LienOnglet></li>
      </ul>
      <FormulaireEntreprise valeurs={s} />
      <SpecimenCheque depose={!!s.specimenChequeDocumentId} apercu={await apercuSpecimenCheque(organizationId, s.specimenChequeDocumentId)} />
      {actifDemarrage && (
        <>
          <CarteReglagesDemarrage
            valeurs={{
              delai: s.delaiDebutDefautJoursOuvrables,
              marge: s.margeAchatJoursOuvrables,
              mode: s.courrielConfirmationMode,
              vacances: s.calendrierVacancesConstruction,
              programmeAuto: s.programmeEmployesAuto,
              fermetures: lireFermetures(s.calendrierFermetures),
              gabarit: lireGabaritConfirmation(s.courrielConfirmationGabarit),
            }}
            defaut={GABARIT_DEFAUT}
          />
          <GabaritsDemarrage gabarits={gabarits} depart={GABARITS_DEPART.map((g) => ({ id: null, nom: g.nom, typeSoumission: g.typeSoumission, actif: true, items: g.items }))} />
        </>
      )}
      <section className="space-y-2">
        <h2 className="text-base font-medium">Modules</h2>
        <p className="text-sm text-muted-foreground">
          Les fonctions incluses et les limites viennent du plan de l&apos;entreprise : voir{" "}
          <LienOnglet href="/reglages/abonnement" className={LIEN}>Modules et abonnement</LienOnglet>.
        </p>
      </section>
    </div>
  );
}

function itemsOuVide(v: unknown) {
  try { return itemsValides(v); } catch { return []; }
}
