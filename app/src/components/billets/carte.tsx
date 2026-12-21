/**
 * L9-09 (vague 22) — section « Billets de transport et de pesée » (composant serveur) de l'onglet Travaux d'un projet.
 * Rapprochement avec une facture fournisseur : rôles des finances seulement (`finance`). Échec de lecture = masquée.
 */
import { ignorerErreur } from "@/lib/journal";
import { facturesARapprocher, lireBilletsProjet } from "@/lib/terrassement/billets-serveur";
import { BilletsTransport } from "./billets-transport";

export async function CarteBillets({ projectId, peutModifier, finance }: { projectId: string; peutModifier: boolean; finance: boolean }) {
  const [d, factures] = await Promise.all([
    lireBilletsProjet(projectId),
    finance ? facturesARapprocher(projectId) : Promise.resolve([]),
  ]).catch((e: unknown) => {
    ignorerErreur("billets-transport")(e);
    return [null, []] as const;
  });
  if (!d) return null;
  // Rien à montrer à qui ne peut rien saisir.
  if (!d.billets.length && !peutModifier) return null;
  return (
    <div className="mt-6 rounded-lg border bg-card p-4">
      <p className="mb-3 text-sm font-semibold">Billets de transport et de pesée</p>
      <BilletsTransport
        projectId={projectId}
        billets={d.billets}
        totaux={d.totaux}
        sansBordereau={d.sansBordereau}
        fournisseurs={d.fournisseurs}
        factures={[...factures]}
        peutModifier={peutModifier}
        peutRapprocher={finance}
      />
    </div>
  );
}
