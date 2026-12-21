"use client";

/**
 * Vue par étape (kanban) de /projets : une colonne par étape (colonnes vides repliées). Glisser une carte ne change
 * que ce qui a un sens (statut ou « payé », voir cibleDepot) ; les étapes calculées (dépôt, matériel…) ne sont pas des
 * cibles. Sur téléphone (pas de glisser), le menu « Déplacer » de la carte fait la même chose. Défile de côté.
 */
import { useState, type DragEvent } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, Calculator } from "lucide-react";
import { cn } from "@/lib/utils";
import { PastilleSante } from "@/components/sante-projets/pastille-sante";
import { COULEUR_ETAPE, COULEUR_ETAPE_DEFAUT } from "./couleurs";
import { COLONNES_DEPOSABLES, LIBELLE_ETAPE_LISTE, cibleDepot, colonnesKanban, type Depot, type EtapeListe, type LigneProjet } from "./logique";

const INFO_CALCULEE = "Étape calculée à partir des données du projet (dépôt, date, matériel, avancée) : on ne peut pas y déposer une carte.";

export function VueKanban<T extends LigneProjet>({ projets, peutModifier, enCours, onDeposer }: {
  projets: T[];
  peutModifier: boolean;
  enCours: boolean;
  onDeposer: (p: T, depot: Depot) => void;
}) {
  const [glisse, setGlisse] = useState<T | null>(null);
  const [survol, setSurvol] = useState<string | null>(null);
  const colonnes = colonnesKanban(projets);

  const deposer = (colonne: EtapeListe) => {
    setSurvol(null);
    const p = glisse;
    setGlisse(null);
    if (!p) return;
    const d = cibleDepot(p, colonne);
    if (d) onDeposer(p, d);
  };

  return (
    <div className="-mx-1 overflow-x-auto pb-2" data-vue-kanban>
      <div className="flex min-h-[18rem] gap-2 px-1">
        {colonnes.map((c) => {
          const accepte = !!glisse && c.deposable && !!cibleDepot(glisse, c.etape);
          const refuse = !!glisse && !accepte && glisse.etape !== c.etape;
          const zone = {
            onDragOver: (e: DragEvent) => { if (accepte) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; setSurvol(c.etape); } },
            onDragLeave: () => setSurvol((s) => (s === c.etape ? null : s)),
            onDrop: (e: DragEvent) => { e.preventDefault(); if (accepte) deposer(c.etape); },
          };
          if (c.vide) {
            return (
              <div
                key={c.etape}
                {...zone}
                title={c.deposable ? `${c.libelle} : aucun projet. Dépose une carte ici.` : `${c.libelle} : aucun projet. ${INFO_CALCULEE}`}
                className={cn(
                  "flex w-9 shrink-0 flex-col items-center gap-2 rounded-lg border border-dashed bg-muted/30 py-2 text-xs text-muted-foreground transition-colors",
                  accepte && "border-primary bg-primary/10 text-foreground",
                  survol === c.etape && "ring-2 ring-primary",
                  refuse && "opacity-40",
                )}
                data-colonne={c.etape}
              >
                <span className="tabular-nums">0</span>
                <span className="whitespace-nowrap [writing-mode:vertical-rl]">{c.libelle}</span>
                {!c.deposable && <Calculator className="h-3 w-3" aria-label="Étape calculée" />}
              </div>
            );
          }
          return (
            <section
              key={c.etape}
              {...zone}
              aria-label={c.libelle}
              data-colonne={c.etape}
              className={cn(
                "flex w-64 shrink-0 flex-col rounded-lg border bg-muted/30 transition-colors",
                accepte && "border-primary bg-primary/5",
                survol === c.etape && "ring-2 ring-primary",
                refuse && "opacity-50",
              )}
            >
              <header className="flex items-center gap-1.5 border-b px-2.5 py-2 text-sm font-medium" title={c.deposable ? "Dépose une carte ici pour changer le projet d'étape." : INFO_CALCULEE}>
                <span className={cn("rounded px-1.5 py-0.5 text-xs", COULEUR_ETAPE[c.etape] ?? COULEUR_ETAPE_DEFAUT)}>{c.libelle}</span>
                <span className="text-xs tabular-nums text-muted-foreground">{c.cartes.length}</span>
                {!c.deposable && (
                  <span className="ml-auto inline-flex items-center gap-1 text-xs font-normal text-muted-foreground">
                    <Calculator className="h-3 w-3" /> calculée
                  </span>
                )}
              </header>
              <div className="flex flex-col gap-2 p-2">
                {c.cartes.map((p) => (
                  <Carte key={p.id} p={p} peutModifier={peutModifier} enCours={enCours} onGlisser={setGlisse} onFin={() => { setGlisse(null); setSurvol(null); }} onDeposer={onDeposer} />
                ))}
              </div>
            </section>
          );
        })}
      </div>
      {peutModifier && (
        <p className="mt-2 px-1 text-xs text-muted-foreground">
          Glisse une carte vers En chantier, À facturer, En pause, Annulé ou Payé pour changer le projet. Les autres colonnes (<Calculator className="inline h-3 w-3" />) sont calculées : elles suivent le dépôt, la date et le matériel.
        </p>
      )}
    </div>
  );
}

function Carte<T extends LigneProjet>({ p, peutModifier, enCours, onGlisser, onFin, onDeposer }: { p: T; peutModifier: boolean; enCours: boolean; onGlisser: (p: T) => void; onFin: () => void; onDeposer: (p: T, d: Depot) => void }) {
  const cibles = peutModifier ? ([...COLONNES_DEPOSABLES] as EtapeListe[]).filter((c) => cibleDepot(p, c)) : [];
  return (
    <article
      draggable={peutModifier && !enCours}
      onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", p.id); onGlisser(p); }}
      onDragEnd={onFin}
      className={cn("rounded-md border bg-card p-2.5 text-sm shadow-sm", peutModifier && "cursor-grab active:cursor-grabbing")}
      data-carte-projet={p.id}
    >
      {p.sante && <span className="mr-1.5 align-middle"><PastilleSante niveau={p.sante.niveau} raisons={p.sante.raisons} /></span>}
      <Link href={`/projets/${p.id}`} className="font-medium hover:underline" draggable={false}>{p.name}</Link>
      <p className="text-xs text-muted-foreground">{p.clientName}</p>
      <div className="mt-1.5 flex items-center gap-2" title={`${p.avancee} % fait`}>
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
          <div className={cn("h-full rounded-full", p.avancee >= 100 ? "bg-success" : "bg-primary")} style={{ width: `${Math.max(p.avancee, p.avancee > 0 ? 4 : 0)}%` }} />
        </div>
        <span className="text-xs tabular-nums text-muted-foreground">{p.avancee} %</span>
      </div>
      {p.prochaine && (
        <p className={cn("mt-1.5 text-xs", p.prochaine.urgent ? "font-medium text-destructive" : "text-muted-foreground")}>
          <ArrowRight className="mr-1 inline h-3 w-3" />{p.prochaine.texte}
        </p>
      )}
      {p.alertes.length > 0 && (
        <p className="mt-1.5 flex flex-wrap gap-1 text-xs">
          {p.alertes.map((a) => (
            <span key={a} className="inline-flex items-center gap-1 rounded bg-destructive-doux px-1.5 text-destructive"><AlertTriangle className="h-3 w-3" />{a}</span>
          ))}
        </p>
      )}
      {cibles.length > 0 && (
        <select
          aria-label={`Déplacer ${p.name}`}
          className="mt-2 h-7 w-full rounded border border-input bg-background px-1 text-xs text-muted-foreground"
          value=""
          disabled={enCours}
          onChange={(e) => { const d = cibleDepot(p, e.target.value); if (d) onDeposer(p, d); }}
        >
          <option value="">Déplacer vers…</option>
          {cibles.map((c) => <option key={c} value={c}>{LIBELLE_ETAPE_LISTE[c]}</option>)}
        </select>
      )}
    </article>
  );
}
