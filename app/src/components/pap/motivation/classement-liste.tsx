/** Plan 18 (docs/plan/18-porte-a-porte.md, T7.1) — liste d'un classement (rang, nom, valeur), pages et mode TV. */
import { cn } from "@/lib/utils";

export interface LigneClassementVue { vendeurId: string; nom: string; valeur: number; rang: number }

const MEDAILLES: Record<number, string> = { 1: "🥇", 2: "🥈", 3: "🥉" };

export function ClassementListe({ lignes, grand = false, vide = "Aucun vendeur actif.", surligner }: { lignes: LigneClassementVue[]; grand?: boolean; vide?: string; surligner?: string | null }) {
  if (!lignes.length) return <p className={cn("text-muted-foreground", grand ? "text-2xl" : "text-sm")}>{vide}</p>;
  return (
    <ol className={cn("divide-y divide-border", grand ? "text-3xl lg:text-4xl" : "text-sm")}>
      {lignes.map((l) => (
        <li key={l.vendeurId} className={cn("flex items-center gap-3", grand ? "py-3" : "py-1.5", surligner === l.vendeurId && "font-semibold text-primary")}>
          <span className={cn("shrink-0 text-center tabular-nums", grand ? "w-16" : "w-7")}>{l.valeur > 0 && MEDAILLES[l.rang] ? MEDAILLES[l.rang] : `${l.rang}.`}</span>
          <span className="min-w-0 flex-1 truncate">{l.nom}</span>
          <span className="shrink-0 font-semibold tabular-nums">{l.valeur.toLocaleString("fr-CA")}</span>
        </li>
      ))}
    </ol>
  );
}
