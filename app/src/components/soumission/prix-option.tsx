import * as React from "react";
import { prixOptionAffiche, type AffichagePrix } from "@/lib/soumission-affichage-prix";

/**
 * Prix d'une option sur la page publique de signature, selon le réglage (avant taxes, taxes incluses, les deux).
 * Affichage seulement : le calcul du total signé ne passe pas par ici.
 */
export function PrixOption({ ht, mode }: { ht: number; mode: AffichagePrix }) {
  const p = prixOptionAffiche(ht, mode);
  return (
    <span className="shrink-0 text-right" data-prix-option={mode}>
      <span className="font-semibold tabular-nums">{p.principal}</span>
      <span className="block text-xs text-muted-foreground">{p.mention}</span>
      {p.secondaire && <span className="mt-0.5 block text-xs tabular-nums text-muted-foreground">{p.secondaire}</span>}
    </span>
  );
}
