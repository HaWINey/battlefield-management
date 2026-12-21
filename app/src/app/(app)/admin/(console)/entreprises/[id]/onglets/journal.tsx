import { lireJournalPlateforme } from "@/lib/console/journal";
import { formatDateTime } from "@/lib/utils";
import { TableauDonnees, type ColonneTableau } from "@/components/ui/tableau-donnees";
import type { PropsOnglet } from "./index";

/** Onglet Journal : actions de la plateforme sur cette entreprise (PlatformAccessLog, immuable). */
export async function OngletJournal({ organizationId }: PropsOnglet) {
  const lignes = await lireJournalPlateforme({ orgCibleId: organizationId, limite: 300 });
  return <TableJournal lignes={lignes} />;
}

export function TableJournal({ lignes, avecEntreprise = false, noms }: { lignes: Awaited<ReturnType<typeof lireJournalPlateforme>>; avecEntreprise?: boolean; noms?: Map<string, string> }) {
  const colonnes: ColonneTableau[] = [
    { cle: "date", titre: "Date", type: "dateHeure" },
    { cle: "qui", titre: "Qui" },
    ...(avecEntreprise ? [{ cle: "entreprise", titre: "Entreprise" }] : []),
    { cle: "action", titre: "Action" },
    { cle: "ressource", titre: "Ressource" },
    { cle: "motif", titre: "Motif", secondaire: true },
    { cle: "details", titre: "Détails", secondaire: true },
    { cle: "ip", titre: "IP", secondaire: true },
  ];
  return (
    <TableauDonnees
      data-tableau="journal-plateforme"
      dense
      recherche={lignes.length > 15}
      exportCsv="journal-plateforme"
      vide="Aucune entrée."
      colonnes={colonnes}
      lignes={lignes.map((l) => ({
        id: l.id,
        cellules: {
          date: { v: l.createdAt.toISOString(), aff: <span className="whitespace-nowrap">{formatDateTime(l.createdAt)}</span> },
          qui: l.adminNom,
          ...(avecEntreprise ? { entreprise: l.orgCibleId ? (noms?.get(l.orgCibleId) ?? l.orgCibleId) : null } : {}),
          action: { v: l.action, aff: <span className="font-medium">{l.action}</span> },
          ressource: `${l.ressource}${l.ressourceId ? ` · ${l.ressourceId}` : ""}`,
          motif: l.motif,
          details: l.details,
          ip: l.ip,
        },
      }))}
    />
  );
}
