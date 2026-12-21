"use client";

/**
 * Cloche des notifications (2026-12-13) : compteur en direct (flux temps réel du chat, événement « notif »), liste
 * groupée par jour, clic = ouvre la fiche et marque lue, « Tout marquer lu », réglage des types par personne.
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { LIBELLE_TYPE_NOTIF, TYPES_NOTIF } from "@/lib/notifications/cloche-regles";
import { useCloche, type Notif } from "./fournisseur";

const jourDe = (iso: string) => new Date(iso).toLocaleDateString("fr-CA", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Toronto" });
const heureDe = (iso: string) => new Date(iso).toLocaleTimeString("fr-CA", { hour: "2-digit", minute: "2-digit", timeZone: "America/Toronto" });

/**
 * Bouton et fenêtre de la cloche. L'état (compteur, liste, lectures) vient du fournisseur monté UNE fois dans AppShell
 * (L3-03) : plusieurs boutons affichés ne font plus plusieurs lectures ni plusieurs minuteries.
 */
export function Cloche({ className }: { className?: string }) {
  const router = useRouter();
  const { nonLues, liste, coupes, charger, lire, basculer } = useCloche();
  const [ouvert, setOuvert] = useState(false);
  const [reglages, setReglages] = useState(false);

  const ouvrir = (n: Notif) => {
    if (!n.lue) lire([n.id]);
    if (n.href) { setOuvert(false); router.push(n.href); }
  };
  const jours: [string, Notif[]][] = [];
  for (const n of liste) {
    const j = jourDe(n.le);
    const g = jours.find(([k]) => k === j);
    if (g) g[1].push(n); else jours.push([j, [n]]);
  }

  return (
    <Dialog open={ouvert} onOpenChange={(o) => { setOuvert(o); if (o) charger(); else setReglages(false); }}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon" className={cn("relative shrink-0", className)} aria-label={nonLues ? `Notifications : ${nonLues} non lues` : "Notifications"} title="Notifications">
          <Bell className="h-4 w-4" />
          {nonLues > 0 && (
            <span className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-destructive px-1 text-center text-2xs font-bold leading-4 text-destructive-foreground">
              {nonLues > 99 ? "99+" : nonLues}
            </span>
          )}
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[85vh] max-w-md flex-col gap-3 p-4">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Bell className="h-4 w-4 text-primary" /> Notifications</DialogTitle>
          <DialogDescription>{nonLues ? `${nonLues} non lue${nonLues > 1 ? "s" : ""}` : "Tout est lu."}</DialogDescription>
        </DialogHeader>
        <div className="flex items-center justify-between gap-2">
          <Button size="sm" variant="outline" disabled={!nonLues} onClick={() => lire()}>Tout marquer lu</Button>
          <Button size="sm" variant="ghost" className="gap-1 text-muted-foreground" onClick={() => setReglages((v) => !v)} aria-expanded={reglages}>
            <Settings2 className="h-3.5 w-3.5" /> Réglages
          </Button>
        </div>
        {reglages && (
          <div className="space-y-1.5 rounded-lg border p-3 text-sm">
            <p className="text-xs text-muted-foreground">Ce que je veux voir dans ma cloche :</p>
            {TYPES_NOTIF.map((t) => (
              <label key={t} className="flex items-center gap-2">
                <input type="checkbox" checked={!coupes.includes(t)} onChange={() => basculer(t)} />
                <span>{LIBELLE_TYPE_NOTIF[t]}</span>
              </label>
            ))}
          </div>
        )}
        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
          {!liste.length ? (
            <p className="py-10 text-center text-sm text-muted-foreground">Aucune notification.</p>
          ) : (
            jours.map(([jour, ns]) => (
              <section key={jour} className="mb-3">
                <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{jour}</h3>
                <ul className="divide-y rounded-lg border">
                  {ns.map((n) => (
                    <li key={n.id}>
                      <button type="button" onClick={() => ouvrir(n)} className={cn("flex w-full items-start gap-2 px-3 py-2.5 text-left hover:bg-muted/50", !n.lue && "bg-primary/[0.05]")}>
                        <span aria-hidden className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", n.lue ? "bg-transparent" : "bg-destructive")} />
                        <span className="min-w-0 flex-1">
                          <span className={cn("block text-sm", !n.lue && "font-semibold")}>{n.titre}</span>
                          {n.corps && <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">{n.corps}</span>}
                        </span>
                        <span className="shrink-0 pt-0.5 text-xs tabular-nums text-muted-foreground">{heureDe(n.le)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
