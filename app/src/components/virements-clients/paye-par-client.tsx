import { formatCAD } from "@/lib/utils";
import { payeParProjet } from "@/lib/banque/paye-projet";

/**
 * Combien le client a payé sur ce projet (composant SERVEUR, fiche du projet, rôles des finances) :
 * « 776,08 $ payés sur 3 880,41 $ — reste 3 104,33 $ », barre, et le détail par versement.
 * Totaux seulement : aucune transaction bancaire n'est montrée.
 */
export async function PayeParClient({ projectId }: { projectId: string }) {
  const r = await payeParProjet(projectId);
  if (!r || r.attenduTotal <= 0) return null;
  const pct = Math.max(0, Math.min(100, Math.round((r.paye / r.attenduTotal) * 100)));
  return (
    <div className="space-y-2 rounded-md border p-3 text-sm" data-paye-par-client>
      <p>
        <span className="font-medium tabular-nums">{formatCAD(r.paye)}</span> payés sur <span className="tabular-nums">{formatCAD(r.attenduTotal)}</span>
        {" — "}reste <span className="font-medium tabular-nums">{formatCAD(r.reste)}</span>
      </p>
      <div className="h-2 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Part payée">
        <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
      </div>
      {r.prochainVersement && (
        <p className="text-muted-foreground">
          Prochain : {r.prochainVersement.libelle}, {formatCAD(r.prochainVersement.montant)} ({r.prochainVersement.moment})
        </p>
      )}
      {r.versements.length > 1 && (
        <ul className="space-y-0.5 text-xs">
          {r.versements.map((v) => (
            <li key={v.rang} className="flex justify-between gap-2">
              <span>{v.libelle.charAt(0).toUpperCase() + v.libelle.slice(1)} · {v.moment}</span>
              <span className="tabular-nums">
                {formatCAD(v.paye)} / {formatCAD(v.montant)}{v.reste <= 0.005 ? " ✓" : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
