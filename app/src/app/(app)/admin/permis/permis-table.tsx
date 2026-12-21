"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MapPin, UserPlus } from "lucide-react";
import { toast } from "sonner";
import type { PermisStatut } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { signalParCle } from "@/lib/scrapers/permis-signaux";
import { changerStatutPermis, creerProspectDepuisPermis } from "./actions";

export interface LignePermis {
  id: string; numero: string; date: string; adresse: string; codePostal: string | null; arrondissement: string | null;
  raison: string; signal: string; statut: PermisStatut; leadId: string | null; lat: number | null; lng: number | null; notes: string | null;
}

const LIBELLE_STATUT: Record<PermisStatut, string> = {
  NOUVEAU: "Nouveau", A_VISITER: "À visiter", CONTACTE: "Contacté", LEAD: "Prospect", IGNORE: "Ignoré",
};
const COULEUR: Record<PermisStatut, string> = {
  NOUVEAU: "bg-muted text-foreground", A_VISITER: "bg-warning-doux text-warning",
  CONTACTE: "bg-info-doux text-info", LEAD: "bg-success-doux text-success",
  IGNORE: "bg-muted text-muted-foreground",
};
const carte = (l: LignePermis) =>
  l.lat && l.lng ? `https://www.google.com/maps/search/?api=1&query=${l.lat},${l.lng}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${l.adresse} ${l.codePostal ?? ""}`)}`;

export function PermisTable({ lignes }: { lignes: LignePermis[] }) {
  const router = useRouter();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [enCours, demarrer] = useTransition();
  const basculer = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const statut = (ids: string[], st: PermisStatut) => demarrer(async () => {
    const r = await changerStatutPermis(ids, st).catch(() => null);
    if (r?.ok) { toast.success(r.message ?? "Fait"); setSel(new Set()); router.refresh(); } else toast.error(r?.error ?? "Connexion perdue.");
  });
  const prospect = (id: string) => demarrer(async () => {
    const r = await creerProspectDepuisPermis(id).catch(() => null);
    if (r?.ok && r.id) { toast.success("Prospect créé", { action: { label: "Ouvrir", onClick: () => router.push(`/leads/${r.id}`) } }); router.refresh(); }
    else toast.error(r?.error ?? "Connexion perdue.");
  });

  if (!lignes.length) return <p className="rounded-xl border p-6 text-center text-sm text-muted-foreground" data-aucun-permis>Aucun permis pour ces filtres.</p>;
  const ids = [...sel];

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">{lignes.length} permis{sel.size ? ` · ${sel.size} sélectionné(s)` : ""}</span>
        {sel.size > 0 && (
          <>
            <Button size="sm" variant="outline" disabled={enCours} onClick={() => statut(ids, "A_VISITER")}>À visiter</Button>
            <Button size="sm" variant="outline" disabled={enCours} onClick={() => statut(ids, "CONTACTE")}>Contacté</Button>
            <Button size="sm" variant="outline" disabled={enCours} onClick={() => statut(ids, "IGNORE")}>Ignorer</Button>
            <Button size="sm" variant="ghost" onClick={() => setSel(new Set())}>Désélectionner</Button>
          </>
        )}
      </div>
      <ul className="divide-y rounded-xl border" data-liste-permis>
        {lignes.map((l) => {
          const s = signalParCle(l.signal);
          return (
            <li key={l.id} className={cn("flex flex-col gap-2 p-3 sm:flex-row sm:items-start", sel.has(l.id) && "bg-primary/5")} data-permis={l.numero}>
              <input type="checkbox" aria-label={`Sélectionner ${l.adresse}`} checked={sel.has(l.id)} onChange={() => basculer(l.id)} disabled={!!l.leadId}
                className="mt-1 hidden h-4 w-4 sm:block" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">{s?.libelle ?? l.signal}</span>
                  <span className={cn("rounded-full px-2 py-0.5 text-xs", COULEUR[l.statut])}>{LIBELLE_STATUT[l.statut]}</span>
                  <span className="text-xs text-muted-foreground">{l.date} · {l.arrondissement ?? "—"}</span>
                </div>
                <p className="mt-1 font-medium">{l.adresse.replace(/, Québec$/, "")} <span className="font-normal text-muted-foreground">{l.codePostal}</span></p>
                <p className="text-xs text-muted-foreground">{l.raison} · permis {l.numero}</p>
                {s && <p className="text-xs">À offrir : {s.services}</p>}
              </div>
              <div className="flex flex-wrap gap-2 sm:shrink-0">
                <a href={carte(l)} target="_blank" rel="noreferrer"><Button size="sm" variant="outline"><MapPin className="h-4 w-4" /> Carte</Button></a>
                {l.leadId ? (
                  <Link href={`/leads/${l.leadId}`}><Button size="sm" variant="outline">Voir le prospect</Button></Link>
                ) : (
                  <>
                    <Button size="sm" disabled={enCours} onClick={() => prospect(l.id)}><UserPlus className="h-4 w-4" /> Créer un prospect</Button>
                    <Button size="sm" variant="ghost" className="sm:hidden" disabled={enCours} onClick={() => statut([l.id], l.statut === "A_VISITER" ? "NOUVEAU" : "A_VISITER")}>
                      {l.statut === "A_VISITER" ? "Retirer « à visiter »" : "À visiter"}
                    </Button>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
