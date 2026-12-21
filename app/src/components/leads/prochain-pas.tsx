/**
 * Ligne « prochain pas » d'un lead (carte du tableau, fiche) : bleu = message automatique prévu, rose = à toi
 * aujourd'hui, gris = à toi plus tard ou RDV, rouge = en retard ou aucun suivi (lib/leads/prochain-pas.ts).
 */
import { AlertTriangle, CalendarDays, Clock, Mail, MessageSquare, Phone } from "lucide-react";
import type { NiveauProchainPas, ProchainPas } from "@/lib/leads/prochain-pas";
import { cn } from "@/lib/utils";

export const STYLE_PROCHAIN_PAS: Record<NiveauProchainPas, string> = {
  auto: "bg-info-doux text-info",
  aujourdhui: "bg-primary/10 text-primary font-semibold",
  plusTard: "bg-muted text-muted-foreground",
  retard: "bg-destructive-doux text-destructive font-semibold",
  aucun: "bg-destructive-doux text-destructive font-semibold",
};

export function IconeProchainPas({ pas, className }: { pas: ProchainPas; className?: string }) {
  const c = cn("h-3.5 w-3.5 shrink-0", className);
  if (pas.niveau === "aucun") return <AlertTriangle aria-hidden className={c} />;
  if (pas.niveau === "retard") return <Clock aria-hidden className={c} />;
  if (pas.genre === "courriel") return <Mail aria-hidden className={c} />;
  if (pas.genre === "texto" || pas.genre === "message") return <MessageSquare aria-hidden className={c} />;
  if (pas.genre === "rdv" || pas.niveau === "plusTard") return <CalendarDays aria-hidden className={c} />;
  return <Phone aria-hidden className={c} />;
}

export function LigneProchainPas({ pas, className }: { pas: ProchainPas; className?: string }) {
  return (
    <p className={cn("flex items-center gap-1.5 rounded-md px-2 py-1 text-xs", STYLE_PROCHAIN_PAS[pas.niveau], className)} title="Prochain pas de ce lead">
      <IconeProchainPas pas={pas} />
      <span className="min-w-0">{pas.libelle}</span>
    </p>
  );
}
