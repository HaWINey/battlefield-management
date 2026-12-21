"use client";

import { ListeCherchable } from "@/components/ui/liste-cherchable";
import { cn } from "@/lib/utils";

export const CLASSE_SELECT = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

/** Choix dans une liste : menu natif jusqu'à 15 choix, `ListeCherchable` au-delà (convention du CRM). */
export function ChoixListe({ value, onChange, options, vide, id, className, "aria-label": ariaLabel }: {
  value: string;
  onChange: (v: string) => void;
  options: { valeur: string; libelle: string; detail?: string }[];
  /** Libellé du choix vide (valeur ""). */
  vide?: string;
  id?: string;
  className?: string;
  "aria-label"?: string;
}) {
  if (options.length > 15) {
    return <ListeCherchable value={value} onChange={onChange} options={options} vide={vide} placeholder={vide} id={id} aria-label={ariaLabel} className={className} />;
  }
  return (
    <select id={id} aria-label={ariaLabel} className={cn(CLASSE_SELECT, className)} value={value} onChange={(e) => onChange(e.target.value)}>
      {vide !== undefined && <option value="">{vide}</option>}
      {options.map((o) => (
        <option key={o.valeur} value={o.valeur}>{o.libelle}{o.detail ? ` — ${o.detail}` : ""}</option>
      ))}
    </select>
  );
}
