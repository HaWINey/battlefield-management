"use client";
/** Plan 27 : bandeau « Nouveau » — événements où quelqu'un d'autre m'a ajouté, pas encore vus. */
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { BellDot } from "lucide-react";
import { Button } from "@/components/ui/button";
import { marquerEvenementsAgendaVus } from "./agenda-actions";

export function NouveauxEvenements({ items }: { items: { id: string; titre: string; quand: string; par: string | null }[] }) {
  const router = useRouter();
  const [enCours, start] = useTransition();
  if (!items.length) return null;
  return (
    <div className="mb-3 flex flex-wrap items-start gap-3 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">
      <BellDot className="mt-0.5 h-4 w-4 flex-none text-primary" />
      <div className="min-w-0 flex-1">
        <p className="font-medium">{items.length === 1 ? "On t'a ajouté à un événement" : `On t'a ajouté à ${items.length} événements`}</p>
        <ul className="mt-1 space-y-0.5 text-muted-foreground">
          {items.map((i) => (
            <li key={i.id}><span className="text-foreground">{i.titre}</span> · {i.quand}{i.par ? ` · par ${i.par}` : ""}</li>
          ))}
        </ul>
      </div>
      <Button size="sm" variant="outline" disabled={enCours} onClick={() => start(async () => { await marquerEvenementsAgendaVus(); router.refresh(); })}>
        Vu
      </Button>
    </div>
  );
}
