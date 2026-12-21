import { ignorerErreur } from "@/lib/journal";
import { bilanProjet } from "@/lib/projects/bilan";
import { cn, formatCAD } from "@/lib/utils";

const fmtH = (v: number | null) => (v == null ? "—" : `${(Math.round(v * 10) / 10).toLocaleString("fr-CA")} h`);
const fmt$ = (v: number | null) => (v == null ? "—" : formatCAD(v));
const pct = (v: number | null) => (v == null ? "—" : `${Math.round(v)} %`);

/**
 * Bilan de fin de projet (projets TERMINÉS, rôles des finances : il contient des montants). Composant SERVEUR.
 * Rien n'est rendu pour un projet qui n'est pas terminé.
 */
export async function BilanProjet({ projectId }: { projectId: string }) {
  const b = await bilanProjet(projectId).catch((e: unknown) => { ignorerErreur("projets")(e); return null; });
  if (!b || b.status !== "TERMINE") return null;
  const lignes = b.postes.filter((p) => p.poste !== "HEURES" && (p.prevu != null || p.reel > 0));
  return (
    <div className="rounded-lg border bg-card p-4" data-bilan-projet>
      <p className="text-sm font-semibold">Bilan du projet</p>
      <ul className="mt-2 space-y-1 text-sm" data-constats>
        {b.constats.map((c) => <li key={c}>• {c}</li>)}
      </ul>
      <div className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
        <div><p className="text-xs text-muted-foreground">Heures vendues / budgétées / réelles</p><p className="font-medium tabular-nums">{fmtH(b.heures.vendues)} / {fmtH(b.heures.budget)} / {fmtH(b.heures.reelles)}</p></div>
        <div><p className="text-xs text-muted-foreground">Durée prévue / réelle</p><p className="font-medium tabular-nums">{b.duree.prevueJours ?? "—"} j / {b.duree.joursTravailles || "—"} j travaillés</p></div>
        <div><p className="text-xs text-muted-foreground">Marge prévue / réelle</p><p className="font-medium tabular-nums">{pct(b.marge.prevuePct)} / {pct(b.marge.reellePct)}</p></div>
      </div>
      {lignes.length > 0 && (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr className="border-b"><th className="py-1 text-left font-normal">Poste</th><th className="py-1 text-right font-normal">Soumission</th><th className="py-1 text-right font-normal">Budget interne</th><th className="py-1 text-right font-normal">Réel</th><th className="py-1 text-right font-normal">Écart</th></tr>
            </thead>
            <tbody>
              {lignes.map((p) => (
                <tr key={p.poste} className="border-b last:border-0">
                  <td className="py-1">{p.libelle}</td>
                  <td className="py-1 text-right tabular-nums">{fmt$(p.soumission)}</td>
                  <td className="py-1 text-right tabular-nums">{fmt$(p.interne)}</td>
                  <td className="py-1 text-right tabular-nums">{fmt$(p.reel)}</td>
                  <td className={cn("py-1 text-right tabular-nums", p.ecartPct != null && p.ecartPct > 5 && "text-destructive", p.ecartPct != null && p.ecartPct < -5 && "text-success")}>{p.ecartPct == null ? "—" : `${p.ecartPct > 0 ? "+" : ""}${p.ecartPct} %`}</td>
                </tr>
              ))}
              <tr className="font-medium"><td className="py-1">Total</td><td className="py-1 text-right tabular-nums">{fmt$(b.coutPrevuSoumission)}</td><td className="py-1 text-right tabular-nums">{b.sourcePrevu.includes("interne") || b.sourcePrevu === "mixte" ? fmt$(b.coutPrevu) : "—"}</td><td className="py-1 text-right tabular-nums">{fmt$(b.coutReel)}</td><td /></tr>
            </tbody>
          </table>
          {b.prixVenteHT != null && <p className="mt-2 text-xs text-muted-foreground">Prix de vente avant taxes : {formatCAD(b.prixVenteHT)}{b.soumission ? ` (soumission ${b.soumission})` : ""}.</p>}
        </div>
      )}
    </div>
  );
}
