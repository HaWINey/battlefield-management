"use client";

import { FileText } from "lucide-react";
import { EtatVide } from "@/components/ui/etat-vide";
import type { QuoteStatus } from "@prisma/client";
import { quoteStatusLabel, quoteStatusVariant } from "@/lib/labels";
import { Badge } from "@/components/ui/badge";
import { TableauDonnees, type LigneTableau } from "@/components/ui/tableau-donnees";
import { COLONNES_SOUMISSIONS, FILTRES_SOUMISSIONS, cleStatut, valeursSoumission } from "./quotes-table-logique";

export interface QuoteRow {
  id: string;
  numero: string;
  /** Titre libre interne (affiché « SOU-… (titre) »). */
  titre: string | null;
  clientName: string;
  status: QuoteStatus;
  total: number;
  dateValidite: string | null;
}

/** L11-02 : onglet Devis sur le tableau commun (recherche, pastilles de statut et tri gardés dans l'adresse). */
export function QuotesTable({ quotes }: { quotes: QuoteRow[] }) {
  const lignes: LigneTableau[] = quotes.map((q) => {
    const v = valeursSoumission(q);
    return {
      id: q.id,
      href: `/devis/${q.id}`,
      filtres: [cleStatut(q.status)],
      cellules: {
        ...v,
        statut: { v: v.statut, aff: <Badge variant={quoteStatusVariant[q.status]}>{quoteStatusLabel[q.status]}</Badge> },
      },
    };
  });

  return (
    <TableauDonnees
      data-tableau="soumissions"
      colonnes={COLONNES_SOUMISSIONS}
      lignes={lignes}
      recherche="Rechercher une soumission…"
      filtres={FILTRES_SOUMISSIONS}
      urlEtat
      vide={
        <EtatVide
          icone={<FileText />}
          titre="Aucune soumission pour l'instant"
          phrase="Une soumission part d'une estimation : le PDF et la page de signature se créent ensemble."
          action={{ libelle: "Nouvelle soumission", href: "/estimations/nouvelle" }}
        />
      }
    />
  );
}
