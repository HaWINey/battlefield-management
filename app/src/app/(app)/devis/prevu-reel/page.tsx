import Link from "next/link";
import { requireFinance } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Categories, Ecart, Fiabilite, lienProjet } from "@/components/prevu-reel";
import { CATEGORIES_TRAVAUX, facteurTempsDepuis, historiquePrevuReel, libelleCategorie, type Comparaison } from "@/lib/prevu-reel";
import { formatCAD, formatDate } from "@/lib/utils";
import { TableauDonnees } from "@/components/ui/tableau-donnees";

export const dynamic = "force-dynamic";

const mediane = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : Math.round(((s[s.length / 2 - 1] + s[s.length / 2]) / 2) * 100) / 100;
};

/** Écart réel ÷ prévu en % arrondi (même calcul que <Ecart>) : valeur de tri et du CSV. */
const ecartPct = (ratio: number | null) => (ratio == null ? null : Math.round((ratio - 1) * 100));

/**
 * Prévu vs réel de tous les chantiers (12 derniers mois) : ce que la Soumission IA apprend.
 * Lecture seule.
 */
export default async function PrevuReelPage() {
  await requireFinance();
  const hist = await historiquePrevuReel();
  const fiables = hist.filter((c) => c.fiable);
  const { facteur, n } = facteurTempsDepuis(hist);
  const termines = hist.filter((c) => c.statut === "TERMINE");
  const parCat = CATEGORIES_TRAVAUX.map((cat) => {
    const cs = fiables.filter((c) => c.categories.includes(cat.cle));
    return {
      ...cat,
      n: cs.length,
      heures: mediane(cs.map((c) => c.ratioHeures).filter((x): x is number => x != null)),
      achats: mediane(cs.map((c) => c.ratioAchats).filter((x): x is number => x != null)),
    };
  }).filter((x) => x.n > 0);
  const manques = {
    heures: termines.filter((c) => c.reel.heures < 8).length,
    achats: termines.filter((c) => c.manques.some((m) => m.startsWith("aucune dépense"))).length,
    soumission: termines.filter((c) => c.prevu?.source !== "soumission").length,
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Prévu vs réel"
        description="Ce que chaque chantier a vraiment coûté face à sa soumission — la Soumission IA s'en sert pour calibrer ses prochaines estimations."
      >
        <Link href="/clients?tab=estimations" className="text-sm font-medium text-primary hover:underline">Estimations →</Link>
      </PageHeader>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">Chantiers qui servent à l&apos;apprentissage</CardTitle></CardHeader>
          <CardContent>
            <p className="text-3xl font-semibold tabular-nums" data-nb-fiables>{fiables.length}</p>
            <p className="text-xs text-muted-foreground">sur {termines.length} terminé{termines.length > 1 ? "s" : ""} (12 mois) : soumission IA liée + heures pointées</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">Temps réel vs soumission</CardTitle></CardHeader>
          <CardContent>
            {n >= 2 ? (
              <>
                <p className="text-3xl font-semibold"><Ecart ratio={facteur} /></p>
                <p className="text-xs text-muted-foreground">médiane de {n} chantiers — appliquée aux jours estimés quand aucun chantier comparable n&apos;existe</p>
              </>
            ) : (
              <>
                <p className="text-3xl font-semibold text-muted-foreground">—</p>
                <p className="text-xs text-muted-foreground">Il faut au moins 2 chantiers mesurés ({n} pour l&apos;instant).</p>
              </>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">Pour que l&apos;IA apprenne</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p><b>{manques.heures}</b> chantier(s) terminé(s) sans heures pointées sur le projet</p>
            <p><b>{manques.achats}</b> sans dépense ni facture fournisseur rattachée</p>
            <p><b>{manques.soumission}</b> sans soumission IA liée au projet</p>
          </CardContent>
        </Card>
      </div>

      {parCat.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="text-base">Par type de travaux</CardTitle></CardHeader>
          <CardContent>
            <TableauDonnees
              data-tableau="prevu-reel-categories"
              exportCsv="prevu-reel-par-type"
              colonnes={[
                { cle: "type", titre: "Type" },
                { cle: "chantiers", titre: "Chantiers", type: "nombre" },
                { cle: "heures", titre: "Heures réel vs prévu", type: "pourcent" },
                { cle: "achats", titre: "Achats réel vs prévu", type: "pourcent" },
              ]}
              lignes={parCat.map((c) => ({
                id: c.cle,
                cellules: {
                  type: c.libelle,
                  chantiers: c.n,
                  heures: { v: ecartPct(c.heures), aff: <Ecart ratio={c.heures} /> },
                  achats: { v: ecartPct(c.achats), aff: <Ecart ratio={c.achats} /> },
                },
              }))}
            />
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle className="text-base">Chantiers</CardTitle></CardHeader>
        <CardContent>
          <TableauDonnees
            data-tableau="liste-prevu-reel"
            exportCsv="prevu-reel-chantiers"
            recherche={hist.length > 15}
            vide="Aucun projet terminé ou en cours dans les 12 derniers mois."
            colonnes={[
              { cle: "projet", titre: "Projet" },
              { cle: "type", titre: "Type", secondaire: true },
              { cle: "heures", titre: "Heures prévu → réel", type: "nombre" },
              { cle: "cout", titre: "Coût prévu → réel", type: "montant" },
              { cle: "ecart", titre: "Écart coût", type: "pourcent" },
              { cle: "marge", titre: "Marge réelle", type: "pourcent" },
              { cle: "etat", titre: "État des données" },
            ]}
            lignes={hist.map((c: Comparaison) => {
              const etat = c.statut === "TERMINE" ? `terminé${c.fin ? ` ${formatDate(c.fin)}` : ""}` : "en cours";
              return {
                id: c.projectId,
                cellules: {
                  projet: {
                    v: c.nom,
                    aff: <>{lienProjet(c)}<p className="text-xs text-muted-foreground">{c.client} · {etat}</p></>,
                  },
                  type: { v: c.categories.map(libelleCategorie).join(", "), aff: <span className="text-xs"><Categories cats={c.categories} /></span> },
                  heures: {
                    v: Math.round(c.reel.heures),
                    aff: (
                      <>
                        {c.prevu?.source === "soumission" ? `${Math.round(c.prevu.heures)} h` : "—"} → {Math.round(c.reel.heures)} h
                        {c.ratioHeures != null && <span className="ml-1"><Ecart ratio={c.ratioHeures} /></span>}
                      </>
                    ),
                  },
                  cout: { v: c.reel.coutTotal, aff: <>{c.prevu ? formatCAD(c.prevu.coutTotal) : "—"} → {formatCAD(c.reel.coutTotal)}</> },
                  ecart: { v: ecartPct(c.ratioCout), aff: <Ecart ratio={c.ratioCout} /> },
                  marge: c.margeReellePct,
                  etat: { v: c.fiable && !c.manques.length ? "Sert à l'apprentissage" : c.manques.join(" · "), aff: <Fiabilite c={c} compact /> },
                },
              };
            })}
          />
        </CardContent>
      </Card>
    </div>
  );
}
