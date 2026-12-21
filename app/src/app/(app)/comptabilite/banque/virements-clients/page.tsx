import Link from "next/link";
import { requireComptabilite } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { TableauDonnees } from "@/components/ui/tableau-donnees";
import { ComptabiliteNav } from "../../comptabilite-nav";
import { propositionsVirements } from "./actions";
import { PanneauVirements } from "@/components/virements-clients/panneau-virements";

export const dynamic = "force-dynamic";

const TYPE: Record<string, string> = { DEPOT: "Dépôt", VERSEMENT: "Versement", FACTURE: "Facture" };

/**
 * Virements clients : chaque virement entrant récent avec le client et la somme attendue proposés (sûr / probable /
 * incertain). Chez Exemple : l'administrateur désigné seulement (layout de la banque).
 */
export default async function VirementsClientsPage() {
  await requireComptabilite();
  const r = await propositionsVirements();
  if (!r.ok) return <p className="py-16 text-center text-sm text-muted-foreground">{r.error}</p>;
  const aConfirmer = r.virements.filter((v) => v.etat === "PROPOSE");
  const doivent = r.attendus.filter((a) => !a.propose && !a.seulementEnPaire);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Virements clients"
        description="Les virements qui rentrent, associés au client et à la somme attendue selon le montant et le nom. Un dépôt sûr est marqué reçu tout seul ; le reste attend votre confirmation."
        stats={[
          { label: "À confirmer", valeur: aConfirmer.length },
          { label: "Confirmés (45 jours)", valeur: r.virements.filter((v) => v.etat === "CONFIRME").length },
          { label: "Sommes attendues", valeur: doivent.length },
        ]}
      />
      <ComptabiliteNav />
      <p className="text-sm"><Link className="underline" href="/comptabilite/banque">← Comptes bancaires</Link></p>

      <Card>
        <CardHeader><CardTitle>Ce que les clients doivent</CardTitle></CardHeader>
        <CardContent>
          {doivent.length === 0 ? (
            <p className="text-sm text-muted-foreground">Rien d&apos;attendu en ce moment (ou tout est déjà proposé ci-dessous).</p>
          ) : (
            <TableauDonnees
              data-tableau="virements-attendus"
              exportCsv="sommes-attendues-clients"
              recherche={doivent.length > 15}
              colonnes={[
                { cle: "client", titre: "Client" },
                { cle: "quoi", titre: "Quoi" },
                { cle: "projet", titre: "Projet" },
                { cle: "montant", titre: "Montant TTC", type: "montant", total: "somme" },
              ]}
              lignes={doivent.map((a) => {
                const autres = a.contacts.map((c) => c.nom).filter((n) => n !== a.clientNom).slice(0, 3).join(", ");
                return {
                  id: a.id,
                  cellules: {
                    client: {
                      v: a.clientNom,
                      aff: (
                        <>
                          <span className="font-medium">{a.clientNom}</span>
                          {a.contacts.length > 0 && <span className="block text-xs text-muted-foreground">{autres}</span>}
                        </>
                      ),
                    },
                    quoi: `${TYPE[a.type]} · ${a.libelle}${a.numeroSoumission && a.type !== "FACTURE" ? ` (${a.numeroSoumission})` : ""}`,
                    projet: { v: a.projectNom ?? null, aff: a.projectId ? <Link className="hover:underline" href={`/projets/${a.projectId}`}>{a.projectNom}</Link> : "—" },
                    montant: a.montant,
                  },
                };
              })}
            />
          )}
        </CardContent>
      </Card>

      <PanneauVirements
        virements={r.virements}
        attendus={r.attendus.map((a) => ({ id: a.id, type: a.type, clientNom: a.clientNom, libelle: a.libelle, montant: a.montant, projectNom: a.projectNom }))}
      />
    </div>
  );
}
