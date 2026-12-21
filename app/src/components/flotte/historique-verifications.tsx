import { CheckCircle2, TriangleAlert } from "lucide-react";
import { lireHistoriqueVerifications } from "@/lib/flotte/rappel-inspection";

/** Fiche bureau du véhicule (étape b, 2026-12-11) : dernières vérifications hebdomadaires. Composant SERVEUR. */
export async function HistoriqueVerifications({ vehicleId, limite = 12 }: { vehicleId: string; limite?: number }) {
  const lignes = await lireHistoriqueVerifications(vehicleId, limite);
  if (!lignes.length) return <p className="text-sm text-muted-foreground">Aucune vérification hebdomadaire pour ce véhicule.</p>;
  return (
    <ul className="divide-y rounded-lg border text-sm">
      {lignes.map((l) => (
        <li key={l.id} className="flex gap-2 p-3">
          {l.problemeSignale ? <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden />}
          <div className="min-w-0">
            <p className="font-medium">
              Semaine du {l.semaine} · {new Date(l.le).toLocaleString("fr-CA", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Toronto" })}
              {l.par ? ` · ${l.par}` : ""}
            </p>
            {l.problemes.length ? (
              <ul className="mt-0.5 list-disc pl-4">{l.problemes.map((p) => <li key={p.cle}>{p.libelle} : {p.note}</li>)}</ul>
            ) : (
              <p className="text-muted-foreground">Tout est OK.</p>
            )}
            <p className="text-muted-foreground">
              {l.odometre != null ? `Odomètre : ${l.odometre.toLocaleString("fr-CA")} km` : "Odomètre non noté"}
              {l.photos ? ` · ${l.photos} photo${l.photos > 1 ? "s" : ""}` : ""}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}
