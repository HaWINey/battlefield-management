"use client";

/**
 * Tableau de bord « Ma journée » (2026-12-02) : parties interactives.
 *  - ListeMaintenant : ce qu'il faut faire, un élément par lead, boutons Appeler / Fait / Demain / Retirer.
 *  - FichesParEtape : compteur des fiches par étape, « qui traînent » en rouge, la liste s'ouvre sur place.
 *  - AvisInfo : avis purement informatifs (RDV confirmé, courriel reçu…), « Tout marquer lu ».
 *  - ReglerDelais : délais « traîne » par étape (administrateurs).
 */
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Bell, Check, ChevronDown, ChevronRight, Clock, Phone, Settings2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { cn, formatDate } from "@/lib/utils";
import type { CompteurEtape, ElementMaintenant, MaJournee } from "@/lib/tableau-bord/journee";
import { LIBELLE_ETAPE, SEUILS_DEFAUT } from "@/lib/tableau-bord/regles";
import { setTodoStatus } from "@/app/(app)/taches/actions";
import { avertirSansSuite } from "@/components/leads/sans-suite";
import { retirerAFaire } from "./a-faire-actions";
import { marquerAvisLus, reglerCadences, reglerSeuilsTraine, reporterADemain } from "./journee-actions";

const APERCU = 10;

function lienTel(t: string | null): string | null {
  if (!t) return null;
  const chiffres = t.replace(/[^\d+]/g, "");
  return chiffres.length >= 10 ? `tel:${chiffres}` : null;
}

export function ListeMaintenant({ elements }: { elements: ElementMaintenant[] }) {
  const [caches, setCaches] = useState<Set<string>>(new Set());
  const [tout, setTout] = useState(false);
  const [, start] = useTransition();
  const router = useRouter();
  const visibles = elements.filter((e) => !caches.has(e.cle));
  const montres = tout ? visibles : visibles.slice(0, APERCU);

  function retirer(e: ElementMaintenant, faire: () => Promise<{ ok: boolean; error?: string }>, message: string) {
    setCaches((s) => new Set(s).add(e.cle));
    start(async () => {
      const r = await faire();
      if (!r.ok) {
        setCaches((s) => { const n = new Set(s); n.delete(e.cle); return n; });
        toast.error(r.error ?? "Action impossible.");
      } else toast.success(message);
    });
  }

  if (!visibles.length) {
    return <p className="py-8 text-center text-sm text-muted-foreground">Rien d'urgent. Tout est à jour.</p>;
  }
  return (
    <div>
      <ul className="divide-y">
        {montres.map((e) => {
          const tel = lienTel(e.telephone);
          return (
            <li key={e.cle} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
              <span className={cn("h-2 w-2 shrink-0 rounded-full", e.retard ? "bg-destructive" : "bg-primary/60")} aria-hidden />
              <Link href={e.href} className="min-w-0 flex-1 basis-56 hover:underline">
                <span className="block truncate text-sm font-medium">{e.titre}</span>
                {(e.detail || e.date) && (
                  <span className="block truncate text-xs text-muted-foreground">
                    {[e.detail, e.date && e.type !== "fiche" ? formatDate(e.date) : null].filter(Boolean).join(" · ")}
                  </span>
                )}
              </Link>
              <span className="flex shrink-0 items-center gap-1">
                {tel && (
                  <Button asChild size="sm" variant="outline" className="h-8 gap-1">
                    <a href={tel}><Phone className="h-3.5 w-3.5" /> Appeler</a>
                  </Button>
                )}
                {e.type === "todo" && e.todoId && (
                  <>
                    <Button size="sm" variant="ghost" className="h-8 gap-1" title="Reporter à demain 9 h"
                      onClick={() => retirer(e, () => reporterADemain(e.todoId!), "Reporté à demain.")}>
                      <Clock className="h-3.5 w-3.5" /> Demain
                    </Button>
                    <Button size="sm" variant="ghost" className="h-8 gap-1"
                      onClick={() => retirer(e, async () => { const r = await setTodoStatus(e.todoId!, "FAIT"); avertirSansSuite(r, (href) => router.push(href)); return r; }, "Marqué fait.")}>
                      <Check className="h-3.5 w-3.5" /> Fait
                    </Button>
                  </>
                )}
                {e.type === "action" && (
                  <Button size="sm" variant="ghost" className="h-8 w-8 p-0" title="Retirer de la liste (revient si la situation change)"
                    aria-label="Retirer" onClick={() => retirer(e, () => retirerAFaire(e.cle), "Retiré de la liste.")}>
                    <X className="h-3.5 w-3.5" />
                  </Button>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      {visibles.length > APERCU && (
        <button type="button" onClick={() => setTout((v) => !v)} className="mt-2 text-xs font-medium text-primary hover:underline">
          {tout ? "Voir moins" : `Voir les ${visibles.length - APERCU} autres`}
        </button>
      )}
    </div>
  );
}

export function FichesParEtape({ etapes }: { etapes: CompteurEtape[] }) {
  const [ouverte, setOuverte] = useState<string | null>(null);
  return (
    <ul className="divide-y">
      {etapes.map((c) => {
        const ouvert = ouverte === c.etape;
        return (
          <li key={c.etape}>
            <button
              type="button"
              disabled={c.traine === 0}
              onClick={() => setOuverte(ouvert ? null : c.etape)}
              className="flex w-full items-center gap-2 py-2 text-left text-sm enabled:hover:bg-muted/40 disabled:cursor-default"
              aria-expanded={ouvert}
            >
              {c.traine > 0 ? (ouvert ? <ChevronDown className="h-3.5 w-3.5 shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0" />) : <span className="w-3.5" />}
              <span className="min-w-0 flex-1 truncate">{c.libelle}</span>
              <span className="w-8 text-right font-mono tabular-nums">{c.total}</span>
              <span className={cn("w-24 text-right text-xs tabular-nums", c.traine > 0 ? "font-semibold text-destructive" : "text-muted-foreground")}>
                {c.traine > 0 ? `${c.traine} traîne${c.traine > 1 ? "nt" : ""}` : "à jour"}
              </span>
            </button>
            {ouvert && (
              <ul className="mb-2 ml-5 space-y-1 border-l pl-3">
                {c.fiches.map((f) => {
                  const tel = lienTel(f.telephone);
                  return (
                    <li key={f.id} className="flex items-center gap-2 text-sm">
                      <Link href={`/leads/${f.id}`} className="min-w-0 flex-1 truncate hover:underline">{f.titre}</Link>
                      <span className="shrink-0 text-xs text-muted-foreground">{f.raison}{f.assigne ? ` · ${f.assigne}` : ""}</span>
                      {tel && (
                        <a href={tel} className="shrink-0 rounded p-1 text-primary hover:bg-muted" aria-label={`Appeler ${f.titre}`}>
                          <Phone className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function AvisInfo({ avis }: { avis: MaJournee["avisInfo"] }) {
  const [ouvert, setOuvert] = useState(false);
  const [lus, setLus] = useState(false);
  const [enCours, start] = useTransition();
  if (!avis.length || lus) return null;
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" onClick={() => setOuvert((v) => !v)} className="flex items-center gap-2 text-sm font-semibold" aria-expanded={ouvert}>
          <Bell className="h-4 w-4 text-primary" /> {avis.length} avis récent{avis.length > 1 ? "s" : ""}
          <span className="font-normal text-muted-foreground">(RDV confirmés, courriels reçus…)</span>
          {ouvert ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        </button>
        <Button size="sm" variant="outline" disabled={enCours} onClick={() => start(async () => {
          const r = await marquerAvisLus(avis.map((a) => a.id));
          if (r.ok) { setLus(true); toast.success(`${r.n ?? 0} avis marqué(s) lu(s).`); } else toast.error(r.error ?? "Impossible.");
        })}>
          Tout marquer lu
        </Button>
      </div>
      {ouvert && (
        <ul className="mt-3 space-y-1.5">
          {avis.map((a) => (
            <li key={a.id} className="flex items-center gap-2 text-sm">
              {a.href ? <Link href={a.href} className="min-w-0 flex-1 truncate hover:underline">{a.titre}</Link> : <span className="min-w-0 flex-1 truncate">{a.titre}</span>}
              <span className="shrink-0 text-xs text-muted-foreground">{formatDate(a.createdAt)}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-xs text-muted-foreground">Les avis se ferment aussi tout seuls après 3 jours.</p>
    </div>
  );
}

export function ReglerDelais({ seuils, cadences }: { seuils: Record<string, number>; cadences?: { lead: number[]; soumission: number[]; filet: boolean } }) {
  const router = useRouter();
  const [valeurs, setValeurs] = useState<Record<string, string>>(() => Object.fromEntries(Object.keys(SEUILS_DEFAUT).map((k) => [k, String(seuils[k] ?? "")])));
  const [lead, setLead] = useState<string[]>(() => (cadences?.lead ?? [2, 4, 7]).map(String));
  const [soum, setSoum] = useState<string[]>(() => (cadences?.soumission ?? [2, 5, 10]).map(String));
  const [filet, setFilet] = useState<boolean>(cadences?.filet !== false);
  const [ouvert, setOuvert] = useState(false);
  const [enCours, start] = useTransition();
  return (
    <Dialog open={ouvert} onOpenChange={setOuvert}>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost" className="h-7 gap-1 text-xs text-muted-foreground"><Settings2 className="h-3.5 w-3.5" /> Délais</Button>
      </DialogTrigger>
      <DialogContent className="max-w-sm">
        <DialogHeader><DialogTitle>Délais de suivi</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">Nombre de jours dans l'étape avant de la compter « qui traîne ». RDV booké, Pas sûr et Plus tard suivent leur date (RDV ou rappel).</p>
        <form
          className="space-y-2"
          onSubmit={(ev) => {
            ev.preventDefault();
            const propre: Record<string, number> = {};
            for (const [k, v] of Object.entries(valeurs)) if (v.trim() !== "") propre[k] = Number(v);
            start(async () => {
              const r = await reglerSeuilsTraine(propre);
              if (!r.ok) { toast.error(r.error ?? "Impossible."); return; }
              if (cadences) {
                const r2 = await reglerCadences({ lead: lead.map(Number), soumission: soum.map(Number), filet });
                if (!r2.ok) { toast.error(r2.error ?? "Impossible."); return; }
              }
              toast.success("Délais enregistrés."); setOuvert(false); router.refresh();
            });
          }}
        >
          {Object.keys(SEUILS_DEFAUT).map((k) => (
            <label key={k} className="flex items-center justify-between gap-3 text-sm">
              <span>{LIBELLE_ETAPE[k as keyof typeof LIBELLE_ETAPE] ?? k}</span>
              <span className="flex items-center gap-1.5">
                <Input type="number" min={0} max={365} className="h-8 w-20 text-right" value={valeurs[k]}
                  onChange={(ev) => setValeurs((s) => ({ ...s, [k]: ev.target.value }))} aria-label={`Jours pour ${k}`} />
                <span className="w-4 text-xs text-muted-foreground">j</span>
              </span>
            </label>
          ))}
          {cadences && (
            <div className="space-y-2 border-t pt-3">
              <p className="text-sm font-medium">Relances automatiques (jours après l'envoi)</p>
              {([["Nouveau lead", lead, setLead], ["Soumission envoyée", soum, setSoum]] as const).map(([libelle, v, set]) => (
                <div key={libelle} className="flex items-center justify-between gap-2 text-sm">
                  <span>{libelle}</span>
                  <span className="flex items-center gap-1">
                    {v.map((x, i) => (
                      <Input key={i} type="number" min={1} max={60} className="h-8 w-14 text-right" value={x} aria-label={`${libelle}, relance ${i + 1}`}
                        onChange={(ev) => set((s) => s.map((y, k) => (k === i ? ev.target.value : y)))} />
                    ))}
                    <span className="w-4 text-xs text-muted-foreground">j</span>
                  </span>
                </div>
              ))}
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" checked={filet} onChange={(ev) => setFilet(ev.target.checked)} />
                <span>Créer une tâche de suivi chaque matin pour une fiche qui traîne sans rien de prévu (rien n'est envoyé au client)</span>
              </label>
            </div>
          )}
          <div className="flex justify-end pt-2">
            <Button type="submit" size="sm" disabled={enCours}>Enregistrer</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
