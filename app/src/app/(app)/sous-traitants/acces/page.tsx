import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireRole } from "@/lib/session";
import { tableauDesAcces } from "@/lib/portail/operatrice";
import { formatDateShort } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { TableauDonnees } from "@/components/ui/tableau-donnees";
import { Voyant } from "@/app/(app)/projets/[id]/sous-traitants-carte";

export const dynamic = "force-dynamic";

const ETAT: Record<string, { libelle: string; variante: "success" | "outline" | "muted" | "destructive" }> = {
  active: { libelle: "actif", variante: "success" },
  "a-venir": { libelle: "à venir", variante: "outline" },
  terminee: { libelle: "terminé", variante: "muted" },
  retiree: { libelle: "retiré", variante: "destructive" },
};
const d = (x: Date | null) => (x ? formatDateShort(x.toISOString()) : "—");

/** QUI a accès à QUOI : toutes les attributions sous-traitant ↔ projet, en cours d'abord. */
export default async function AccesSousTraitants() {
  await requireRole("ADMIN", "OFFICE");
  const lignes = await tableauDesAcces();
  return (
    <div className="space-y-4">
      <Link href="/sous-traitants" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Sous-traitants
      </Link>
      <div>
        <h1 className="text-xl font-bold tracking-tight">Accès des sous-traitants au portail</h1>
        <p className="text-sm text-muted-foreground">Chaque ligne est un accès d&apos;un sous-traitant à un projet. Un sous-traitant ne voit que les projets où son accès est « actif ».</p>
      </div>
      {lignes.length === 0 ? (
        <p className="rounded-lg border bg-card p-5 text-sm text-muted-foreground">Aucun accès pour le moment. On attitre un sous-traitant depuis la fiche d&apos;un projet.</p>
      ) : (
        <TableauDonnees
          data-tableau="acces"
          exportCsv="acces-sous-traitants"
          recherche={lignes.length > 15}
          colonnes={[
            { cle: "sousTraitant", titre: "Sous-traitant" },
            { cle: "comptes", titre: "Compte(s)", secondaire: true },
            { cle: "projet", titre: "Projet" },
            { cle: "periode", titre: "Période", type: "date" },
            { cle: "etat", titre: "État" },
            { cle: "par", titre: "Par", secondaire: true },
          ]}
          lignes={lignes.map((l) => {
            const comptes = l.sousTraitant.comptes.map((c) => `${c.name}${c.active ? "" : " (désactivé)"}`).join(", ");
            const par = `${l.creePar?.name ?? "—"}${l.retirePar ? ` · retiré par ${l.retirePar.name}` : ""}`;
            return {
              id: l.id,
              cellules: {
                sousTraitant: {
                  v: l.sousTraitant.nom,
                  aff: (
                    <div data-acces={l.id}>
                      <Link href={`/sous-traitants/${l.sousTraitant.id}`} className="font-medium hover:underline">{l.sousTraitant.nom}</Link>
                      {l.conformite && <div className="mt-1" data-voyant-acces><Voyant c={l.conformite} /></div>}
                    </div>
                  ),
                },
                comptes: { v: comptes || null, aff: comptes ? <span className="text-xs">{comptes}</span> : <span className="text-xs text-muted-foreground">aucun</span> },
                projet: { v: l.project.name, aff: <Link href={`/projets/${l.project.id}`} className="hover:underline">{l.project.name}</Link> },
                // Valeur brute = début de l'accès (tri, CSV) ; l'affichage garde « début → fin ».
                periode: {
                  v: l.debutAcces ? l.debutAcces.toISOString().slice(0, 10) : null,
                  aff: <span className="text-xs">{d(l.debutAcces)} → {l.retireLe ? `retiré le ${d(l.retireLe)}` : d(l.finAcces)}</span>,
                },
                etat: {
                  v: ETAT[l.etat].libelle,
                  aff: <><Badge variant={ETAT[l.etat].variante}>{ETAT[l.etat].libelle}</Badge>{l.motifNonConforme && <p className="mt-1 text-xs text-destructive">malgré la conformité : {l.motifNonConforme}</p>}</>,
                },
                par: { v: par, aff: <span className="text-xs">{par}</span> },
              },
            };
          })}
        />
      )}
    </div>
  );
}
