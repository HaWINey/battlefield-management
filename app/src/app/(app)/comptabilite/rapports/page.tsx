import { requireFinance } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { PageHeader } from "@/components/page-header";
import { ComptabiliteNav } from "../comptabilite-nav";
import { organisationsConsolidables } from "@/lib/accounting/consolidation";
import { lireOptions, rapportResultats } from "@/lib/accounting/rapports-detail";
import { BarresComparees } from "../graphiques";
import { CarteGraphique } from "./page-rapport";
import { CentreRapports, type RapportCatalogue } from "./centre-rapports";
import { partiesQuebec } from "@/lib/fuseau-quebec";

type Db = Parameters<typeof rapportResultats>[0];

const CATEGORIES = ["Vue d'ensemble", "Ventes et clients", "Achats et dépenses", "Taxes", "Comptable"];

const RAPPORTS: RapportCatalogue[] = [
  { href: "/comptabilite/rapports/resultats", titre: "État des résultats", desc: "Revenus, coût des travaux, charges et bénéfice ; comparaison et colonnes par mois.", categorie: "Vue d'ensemble" },
  { href: "/comptabilite/rapports/bilan", titre: "Bilan", desc: "Actif = passif + capitaux propres à une date, avec comparaison.", categorie: "Vue d'ensemble" },
  { href: "/comptabilite/rapports/flux", titre: "Flux de trésorerie", desc: "Entrées et sorties d'argent sur une période, par type d'opération.", categorie: "Vue d'ensemble" },
  { href: "/comptabilite/rapports/ventes-client", titre: "Ventes par client", desc: "Facturé avant taxes par client, par mois ou comparé.", categorie: "Ventes et clients", nouveau: true },
  { href: "/comptabilite/rapports/ages", titre: "Âge des comptes", desc: "Clients à encaisser et fournisseurs à payer, par ancienneté.", categorie: "Ventes et clients" },
  { href: "/comptabilite/rapports/rentabilite", titre: "Rentabilité par projet", desc: "Marge (produits − charges) par chantier.", categorie: "Ventes et clients" },
  { href: "/comptabilite/ventes/clients", titre: "Soldes des clients", desc: "Facturé, encaissé et solde dû par client.", categorie: "Ventes et clients" },
  { href: "/comptabilite/rapports/depenses-categorie", titre: "Dépenses par catégorie", desc: "Charges par compte et par mois, avec graphique empilé.", categorie: "Achats et dépenses", nouveau: true },
  { href: "/comptabilite/rapports/depenses-fournisseur", titre: "Dépenses par fournisseur", desc: "Dépenses et factures fournisseurs avant taxes, par fournisseur.", categorie: "Achats et dépenses", nouveau: true },
  { href: "/comptabilite/achats/fournisseurs", titre: "Soldes des fournisseurs", desc: "Achats et montants à payer par fournisseur.", categorie: "Achats et dépenses" },
  { href: "/comptabilite/taxes", titre: "Déclarations TPS/TVQ", desc: "Montant à remettre et échéance de chaque trimestre.", categorie: "Taxes" },
  { href: "/comptabilite/rapports/taxes", titre: "Sommaire TPS/TVQ", desc: "Taxe perçue − CTI/RTI sur une période.", categorie: "Taxes" },
  { href: "/comptabilite/rapports/balance", titre: "Balance de vérification", desc: "Solde de tous les comptes (Σ débits = Σ crédits).", categorie: "Comptable" },
  { href: "/comptabilite/rapports/grand-livre", titre: "Grand livre", desc: "Mouvements d'un compte avec solde d'ouverture et évolution.", categorie: "Comptable" },
  { href: "/comptabilite/journal", titre: "Journal général", desc: "Toutes les écritures, avec leur document d'origine.", categorie: "Comptable" },
  { href: "/comptabilite/plan-comptable", titre: "Plan comptable", desc: "Comptes et soldes.", categorie: "Comptable" },
];

export default async function RapportsPage() {
  const user = await requireFinance();
  // T7.12 : états consolidés seulement si l'utilisateur a la comptabilité de 2 entreprises ou plus.
  const liste = (await organisationsConsolidables(user.id)).length >= 2
    ? [...RAPPORTS, { href: "/comptabilite/rapports/consolide", titre: "États consolidés", desc: "Bilan et résultats de plusieurs entreprises, intercompagnies éliminées.", categorie: "Vue d'ensemble" }]
    : RAPPORTS;
  // Aperçu : l'année à ce jour comparée aux mêmes dates l'an passé.
  const db = prismaPourOrg(prisma, await getOrgId()) as unknown as Db;
  const t = await rapportResultats(db, lireOptions({ periode: "annee", comparer: "annee" }));
  const s = Object.fromEntries((t.graphique?.series ?? []).map((x) => [x.cle, x.valeurs[0] ?? 0]));
  const annee = partiesQuebec(new Date()).annee;
  return (
    <div>
      <PageHeader title="Rapports" description="États financiers, ventes, dépenses, taxes et grand livre ; export Excel et PDF." />
      <ComptabiliteNav />
      <CarteGraphique titre={`${annee} à ce jour, comparé à ${annee - 1}`} className="mb-6">
        <BarresComparees
          labels={{ actuel: `${annee} à ce jour`, compare: `${annee - 1}, mêmes dates` }}
          groupes={[
            { label: "Produits", actuel: s.produits, compare: s["produits-compare"] },
            { label: "Charges", actuel: s.charges, compare: s["charges-compare"] },
            { label: "Bénéfice net", actuel: s.net, compare: s["net-compare"] },
          ]}
        />
      </CarteGraphique>
      <CentreRapports rapports={liste} categories={CATEGORIES} />
    </div>
  );
}
