"use client";

import { Card, CardContent } from "@/components/ui/card";
import { TableauDonnees, type ColonneTableau } from "@/components/ui/tableau-donnees";
import type { LignePub } from "@/lib/marketing/performance-pubs";

type Cle = keyof Pick<LignePub, "pub" | "depense" | "leads" | "rdv" | "soumissions" | "gagnes" | "coutParLead" | "coutParRdv" | "coutParSoumission" | "coutParContrat" | "tauxLeadRdv">;

const COLONNES: (ColonneTableau & { cle: Cle })[] = [
  { cle: "pub", titre: "Pub" },
  { cle: "depense", titre: "Dépense", type: "montant", total: "somme" },
  { cle: "leads", titre: "Leads", type: "nombre", total: "somme" },
  { cle: "rdv", titre: "RDV", type: "nombre", total: "somme" },
  { cle: "soumissions", titre: "Soum.", type: "nombre", total: "somme" },
  { cle: "gagnes", titre: "Gagnés", type: "nombre", total: "somme" },
  { cle: "coutParLead", titre: "$ / lead", type: "montant" },
  { cle: "coutParRdv", titre: "$ / RDV", type: "montant", secondaire: true },
  { cle: "coutParSoumission", titre: "$ / soum.", type: "montant", secondaire: true },
  { cle: "coutParContrat", titre: "$ / contrat", type: "montant", secondaire: true },
  { cle: "tauxLeadRdv", titre: "Lead → RDV", type: "pourcent" },
];

export function TableauPubs({ pubs, jours }: { pubs: LignePub[]; jours: number }) {
  return (
    <Card>
      <CardContent className="p-3">
        <TableauDonnees
          data-tableau="pubs"
          dense
          recherche="Chercher une pub, une campagne…"
          exportCsv={`pubs-${jours}-jours`}
          triInitial={{ cle: "depense", sens: "desc" }}
          vide={`Aucune dépense ni lead Meta sur ${jours} jours.`}
          colonnes={COLONNES}
          lignes={pubs.map((p) => ({
            id: p.adId || "sans-pub",
            cellules: {
              ...Object.fromEntries(COLONNES.slice(1).map((c) => [c.cle, p[c.cle] as number | null])),
              pub: {
                v: [p.pub, p.campagne, p.ensemble].filter(Boolean).join(" "),
                aff: (
                  <>
                    <div className="font-medium">{p.pub}</div>
                    <div className="text-xs text-muted-foreground">
                      {[p.campagne, p.ensemble, p.statut].filter(Boolean).join(" · ")}
                      {p.leadsMeta !== p.leads && p.adId ? ` · Meta compte ${p.leadsMeta} lead${p.leadsMeta > 1 ? "s" : ""}` : ""}
                      {p.perdus ? ` · ${p.perdus} perdu${p.perdus > 1 ? "s" : ""}` : ""}
                    </div>
                  </>
                ),
              },
            },
          }))}
        />
      </CardContent>
    </Card>
  );
}
