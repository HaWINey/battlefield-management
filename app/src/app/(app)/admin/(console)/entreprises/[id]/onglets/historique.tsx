import Link from "next/link";
import { etatHistoriqueConsole } from "@/lib/historique/console";
import type { PropsOnglet } from "./index";
import { ActiverHistorique, RechargerHistorique } from "./historique-actions";

const ETAT: Record<string, string> = { permis: "Active", lecture: "Retirée : lecture seule (données, révision, export, suppression)", refuse: "Non incluse" };
const $ = (x: number) => `${x.toLocaleString("fr-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $ US`;

/**
 * Onglet « Historique » (import de l'historique, lot H7) : état de la fonction, enveloppe consommée (pages et $),
 * lots en pause, recharge de l'enveloppe et activation par entreprise (surcharge de « Accès aux modules »).
 */
export async function OngletHistorique({ organizationId }: PropsOnglet) {
  const e = await etatHistoriqueConsole(organizationId);
  const env = e.enveloppe;
  return (
    <div className="space-y-4 text-sm" data-onglet-historique>
      <section className="space-y-2 rounded-md border p-3">
        <h3 className="font-medium">Fonction « Historique et calibration »</h3>
        <p>État : <strong data-etat-historique={e.etat}>{ETAT[e.etat] ?? e.etat}</strong>
          {e.activeParSurcharge !== null ? ` (surcharge : ${e.activeParSurcharge ? "activée" : "désactivée"}${e.motifSurcharge ? ` — ${e.motifSurcharge}` : ""})` : " (valeur du plan)"}.</p>
        <ActiverHistorique organizationId={organizationId} active={e.etat === "permis"} />
        <p className="text-xs text-muted-foreground">Même réglage que la ligne « Historique et calibration » de <Link className="underline" href={`/admin/organisations/${organizationId}/acces`}>Accès aux modules</Link>.</p>
      </section>

      <section className="space-y-2 rounded-md border p-3" data-enveloppe-historique>
        <h3 className="font-medium">Enveloppe d&apos;import (cumulative)</h3>
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="rounded border p-2">
            <p className="text-xs text-muted-foreground">Pages analysées par l&apos;IA</p>
            <p className="text-lg font-semibold">{env.pagesUtilisees.toLocaleString("fr-CA")} <span className="text-sm font-normal text-muted-foreground">/ {env.pagesLimite === null ? "aucune limite" : env.pagesLimite.toLocaleString("fr-CA")}</span></p>
            {env.pagesPct !== null && <p className={env.pagesPct >= 80 ? "text-xs text-warning" : "text-xs text-muted-foreground"}>{env.pagesPct} % utilisé</p>}
          </div>
          <div className="rounded border p-2">
            <p className="text-xs text-muted-foreground">Coût IA réel</p>
            <p className="text-lg font-semibold">{$(env.coutUtiliseUsd)} <span className="text-sm font-normal text-muted-foreground">/ {env.budgetUsd === null ? "aucune limite" : $(env.budgetUsd)}</span></p>
            {env.coutPct !== null && <p className={env.coutPct >= 80 ? "text-xs text-warning" : "text-xs text-muted-foreground"}>{env.coutPct} % utilisé</p>}
          </div>
        </div>
        <p className="text-xs text-muted-foreground">{e.lots} lot(s), {e.documents} document(s) ; {e.acceptees} valeur(s) acceptée(s) au catalogue, {e.aRevoir} à revoir.</p>
        {e.enPause.length > 0 && (
          <ul className="space-y-1 rounded bg-warning-doux p-2 text-xs text-warning" data-lots-en-pause>
            {e.enPause.map((l) => <li key={l.id}><strong>{l.nom}</strong> en pause : {l.raison ?? "raison inconnue"}</li>)}
          </ul>
        )}
        {(env.pagesLimite !== null || env.budgetUsd !== null) && <RechargerHistorique organizationId={organizationId} pages={env.pagesLimite !== null} usd={env.budgetUsd !== null} />}
      </section>
    </div>
  );
}
