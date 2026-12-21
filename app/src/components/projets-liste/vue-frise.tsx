"use client";

/**
 * Vue frise de /projets : les projets actifs sur une ligne de temps de 8 semaines (une rangée par projet, barre du
 * début à la fin, couleur de l'étape, ligne « aujourd'hui », rangée « chantiers en même temps » pour voir les
 * chevauchements). ◀ ▶ déplacent la fenêtre de 4 semaines ; sur téléphone, la frise défile de côté.
 * Les dates sont des JOURS (minuit UTC) : relues par jourLocal, jamais par new Date(iso).
 */
import { useMemo, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { jourDe, jourLocal } from "@/lib/jour-chantier";
import { cn } from "@/lib/utils";
import { BARRE_ETAPE } from "./couleurs";
import { JOURS_FRISE, barreFrise, chargeParJour, debutFriseDefaut, ecartJours, plusJoursLocal, projetsFrise, type LigneProjet } from "./logique";

const LARGEUR_JOUR = 22; // px : 8 semaines ≈ 1230 px, défilement de côté sous cette largeur
const court = (j: string) => jourLocal(j).toLocaleDateString("fr-CA", { day: "numeric", month: "short" });

export function VueFrise<T extends LigneProjet>({ projets }: { projets: T[] }) {
  const router = useRouter();
  const aujourdhui = jourDe(new Date());
  const [debut, setDebut] = useState(() => debutFriseDefaut(aujourdhui));
  const { dates, sansDate } = useMemo(() => projetsFrise(projets), [projets]);
  const charge = useMemo(() => chargeParJour(dates, debut), [dates, debut]);
  const jours = useMemo(() => Array.from({ length: JOURS_FRISE }, (_, i) => plusJoursLocal(debut, i)), [debut]);
  const iAujourdhui = ecartJours(debut, aujourdhui);
  const visibles = dates.map((p) => ({ p, b: barreFrise(p, debut) }));
  const hors = visibles.filter((v) => !v.b).length;
  const grille = { gridTemplateColumns: `repeat(${JOURS_FRISE}, ${LARGEUR_JOUR}px)` };

  return (
    <div className="space-y-2" data-vue-frise>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Button size="sm" variant="outline" aria-label="4 semaines plus tôt" onClick={() => setDebut((d) => plusJoursLocal(d, -28))}><ChevronLeft className="h-4 w-4" /></Button>
        <Button size="sm" variant="outline" onClick={() => setDebut(debutFriseDefaut(aujourdhui))}>Aujourd&apos;hui</Button>
        <Button size="sm" variant="outline" aria-label="4 semaines plus tard" onClick={() => setDebut((d) => plusJoursLocal(d, 28))}><ChevronRight className="h-4 w-4" /></Button>
        <span className="text-muted-foreground">{court(debut)} → {court(jours[jours.length - 1])}</span>
        {hors > 0 && <span className="text-xs text-muted-foreground">· {hors} projet{hors > 1 ? "s" : ""} hors de ces 8 semaines</span>}
      </div>

      <div className="overflow-x-auto rounded-lg border bg-card">
        <div className="inline-grid min-w-full" style={{ gridTemplateColumns: `minmax(9rem, 14rem) ${JOURS_FRISE * LARGEUR_JOUR}px` }}>
          {/* En-tête : semaines (lundi) et jours. */}
          <div className="sticky left-0 z-20 border-b border-r bg-card px-2 py-1 text-xs font-medium text-muted-foreground">Projet</div>
          <div className="relative grid border-b text-2xs text-muted-foreground" style={grille}>
            {jours.map((j, i) => {
              const d = jourLocal(j);
              const lundi = d.getDay() === 1;
              const fds = d.getDay() === 0 || d.getDay() === 6;
              return (
                <div key={j} className={cn("py-1 text-center", lundi && "border-l", fds && "bg-muted/50", i === iAujourdhui && "font-semibold text-primary")}>
                  {lundi ? <span className="block whitespace-nowrap text-left pl-0.5">{court(j)}</span> : <span className="block">&nbsp;</span>}
                  <span>{d.getDate()}</span>
                </div>
              );
            })}
          </div>

          {/* Chantiers en même temps, jour par jour. */}
          <div className="sticky left-0 z-20 border-b border-r bg-card px-2 py-1 text-xs text-muted-foreground" title="Nombre de projets actifs ce jour-là">En même temps</div>
          <div className="relative grid border-b" style={grille}>
            {charge.map((n, i) => (
              <div key={i} className={cn("py-1 text-center text-2xs tabular-nums", n >= 2 ? "bg-amber-100 font-semibold text-amber-900 dark:bg-amber-900/60 dark:text-amber-100" : "text-muted-foreground")}>{n || ""}</div>
            ))}
          </div>

          {visibles.length === 0 && (
            <div className="col-span-2 py-10 text-center text-sm text-muted-foreground">Aucun projet actif avec une date de début.</div>
          )}
          {visibles.map(({ p, b }) => (
            <Rangee key={p.id} p={p} b={b} grille={grille} iAujourdhui={iAujourdhui} onOuvrir={() => router.push(`/projets/${p.id}`)} />
          ))}
        </div>
      </div>

      {sansDate.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Sans date de début ({sansDate.length}) :{" "}
          {sansDate.map((p, i) => (
            <span key={p.id}>{i > 0 && ", "}<Link href={`/projets/${p.id}`} className="underline-offset-2 hover:underline">{p.name}</Link></span>
          ))}
        </p>
      )}
    </div>
  );
}

function Rangee<T extends LigneProjet>({ p, b, grille, iAujourdhui, onOuvrir }: { p: T; b: ReturnType<typeof barreFrise>; grille: CSSProperties; iAujourdhui: number; onOuvrir: () => void }) {
  const dates = `${p.dateDebut ? court(p.dateDebut) : "—"} → ${p.dateFin ? court(p.dateFin) : "—"}`;
  return (
    <>
      <div className="sticky left-0 z-10 truncate border-b border-r bg-card px-2 py-1.5 text-sm">
        <Link href={`/projets/${p.id}`} className="font-medium hover:underline" title={`${p.name} — ${p.clientName}`}>{p.name}</Link>
        <span className="block truncate text-2xs text-muted-foreground">{p.libelleEtape} · {dates}</span>
      </div>
      <div className="relative grid border-b" style={grille}>
        {iAujourdhui >= 0 && iAujourdhui < JOURS_FRISE && (
          <div className="pointer-events-none absolute inset-y-0 z-[1] w-px bg-primary" style={{ left: `${(iAujourdhui + 0.5) * LARGEUR_JOUR}px` }} aria-hidden />
        )}
        {b && (
          <button
            type="button"
            onClick={onOuvrir}
            title={`${p.name} — ${p.clientName}\n${p.libelleEtape} · ${dates} · ${p.avancee} %`}
            className={cn(
              "relative my-1.5 h-6 overflow-hidden text-left text-2xs font-medium text-white shadow-sm hover:brightness-110",
              BARRE_ETAPE[p.etape] ?? "bg-slate-400",
              b.coupeAvant ? "rounded-l-none" : "rounded-l",
              b.coupeApres ? "rounded-r-none" : "rounded-r",
            )}
            style={{ gridColumn: `${b.debut + 1} / span ${b.jours}` }}
          >
            <span className="absolute inset-y-0 left-0 bg-black/15" style={{ width: `${p.avancee}%` }} aria-hidden />
            <span className="relative truncate px-1.5 leading-6">{b.coupeAvant && "◀ "}{p.name}</span>
          </button>
        )}
      </div>
    </>
  );
}
