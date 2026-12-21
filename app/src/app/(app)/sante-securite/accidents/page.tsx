import Link from "next/link";
import { requireRole } from "@/lib/session";
import { listerAccidents } from "@/lib/flotte/accident";
import { libelleCamion } from "@/lib/flotte/accident-regles";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { TableauDonnees } from "@/components/ui/tableau-donnees";
import { LIBELLE_STATUT_ACCIDENT } from "@/app/(app)/m/sst/accident/rapport-lecture";

export const dynamic = "force-dynamic";
export const metadata = { title: "Accidents de véhicule" };

const VARIANTE = { BROUILLON: "muted", SOUMIS: "warning-doux", TRAITE: "success-doux" } as const;
const VUES = [
  { cle: "ouverts", libelle: "À traiter" },
  { cle: "soumis", libelle: "Soumis et traités" },
  { cle: "tous", libelle: "Tous (brouillons compris)" },
] as const;

/** Bureau : rapports d'accident de véhicule (à traiter d'abord). Responsables seulement. */
export default async function AccidentsBureau({ searchParams }: { searchParams: { vue?: string } }) {
  const user = await requireRole("ADMIN", "OFFICE");
  const vue = VUES.find((v) => v.cle === searchParams.vue)?.cle ?? "ouverts";
  const tous = await listerAccidents(user, { take: 500 });
  const liste = tous.filter((a) => (vue === "ouverts" ? a.statut === "SOUMIS" : vue === "soumis" ? a.statut !== "BROUILLON" : true));
  const compte = (s: string) => tous.filter((a) => a.statut === s).length;
  return (
    <div className="space-y-6">
      <PageHeader
        title="Accidents de véhicule"
        description="Rapports remplis au téléphone par les employés : les rapports soumis attendent d'être traités (assurances, réparations, suivi)."
        stats={[
          { label: "À traiter", valeur: compte("SOUMIS"), alerte: compte("SOUMIS") > 0 },
          { label: "Brouillons en cours", valeur: compte("BROUILLON") },
          { label: "Traités", valeur: compte("TRAITE") },
        ]}
      />
      <div className="flex flex-wrap gap-1 text-sm">
        {VUES.map((v) => (
          <Link key={v.cle} href={v.cle === "ouverts" ? "/sante-securite/accidents" : `/sante-securite/accidents?vue=${v.cle}`} className={`rounded-md px-2.5 py-1 ${vue === v.cle ? "bg-secondary font-medium" : "text-muted-foreground hover:text-foreground"}`}>
            {v.libelle}
          </Link>
        ))}
      </div>
      <TableauDonnees
        data-tableau="accidents-vehicule"
        recherche={liste.length > 15}
        exportCsv="accidents-vehicule"
        vide={vue === "ouverts" ? "Aucun accident à traiter." : "Aucun rapport d'accident."}
        colonnes={[
          { cle: "date", titre: "Date", type: "date" },
          { cle: "camion", titre: "Camion" },
          { cle: "conducteur", titre: "Conducteur" },
          { cle: "statut", titre: "Statut" },
          { cle: "blesses", titre: "Blessés" },
          { cle: "lieu", titre: "Lieu", secondaire: true },
          { cle: "soumis", titre: "Soumis le", type: "dateHeure", secondaire: true },
        ]}
        lignes={liste.map((a) => ({
          id: a.id,
          href: `/sante-securite/accidents/${a.id}`,
          ton: a.statut === "BROUILLON" ? "attenue" : undefined,
          cellules: {
            date: a.date ? a.date.toISOString().slice(0, 10) : null,
            camion: libelleCamion(a.vehicle) ?? "",
            conducteur: a.conducteurNom ?? "",
            statut: { v: LIBELLE_STATUT_ACCIDENT[a.statut], aff: <Badge variant={VARIANTE[a.statut]}>{LIBELLE_STATUT_ACCIDENT[a.statut]}</Badge> },
            blesses: { v: a.blesses ? "Oui" : "Non", aff: a.blesses ? <Badge variant="destructive-doux">Oui</Badge> : <span className="text-muted-foreground">Non</span> },
            lieu: a.lieu ?? "",
            soumis: a.soumisLe ? a.soumisLe.toISOString() : null,
          },
        }))}
      />
    </div>
  );
}
