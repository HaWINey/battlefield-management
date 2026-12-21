import * as React from "react";
import { AlertTriangle, CheckCircle2, Info, OctagonAlert } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Socle de design : bandeau d'information / d'alerte aux couleurs d'état (jetons de globals.css, clair + sombre).
 * Remplace les « div bg-amber-50 border-amber-200 text-amber-800 » répétés dans les pages.
 */
const TONS = {
  info: { cls: "border-info-bord bg-info-doux text-info", Icone: Info },
  success: { cls: "border-success-bord bg-success-doux text-success", Icone: CheckCircle2 },
  warning: { cls: "border-warning-bord bg-warning-doux text-warning", Icone: AlertTriangle },
  destructive: { cls: "border-destructive-bord bg-destructive-doux text-destructive", Icone: OctagonAlert },
} as const;

export type TonEncadre = keyof typeof TONS;

export interface EncadreProps extends Omit<React.HTMLAttributes<HTMLDivElement>, "title"> {
  ton?: TonEncadre;
  titre?: React.ReactNode;
  /** false = sans icône. */
  icone?: boolean;
  /** L11-11 : true = annoncé tout de suite par le lecteur d'écran (role="alert") : à réserver à un message qui
   *  APPARAÎT après une action (erreur d'envoi…). Par défaut role="status" : un encadré déjà là au chargement de la
   *  page n'interrompt pas la lecture, quel que soit son ton. */
  annonce?: boolean;
}

export function Encadre({ ton = "info", titre, icone = true, annonce, className, children, ...props }: EncadreProps) {
  const { cls, Icone } = TONS[ton];
  return (
    <div role={annonce ? "alert" : "status"} className={cn("flex gap-2.5 rounded-lg border px-3.5 py-3 text-sm", cls, className)} {...props}>
      {icone && <Icone className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />}
      <div className="min-w-0 flex-1 space-y-1">
        {titre && <p className="font-semibold leading-snug">{titre}</p>}
        {children && <div className="leading-relaxed text-foreground/85 [&_a]:font-medium [&_a]:underline">{children}</div>}
      </div>
    </div>
  );
}
