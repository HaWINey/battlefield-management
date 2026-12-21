"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { cn, formatCAD } from "@/lib/utils";
import type { SegmentArgent } from "@/lib/accounting/tableau-bord";
import { dateCourte, dollars, echelle } from "@/lib/accounting/echelle";

/**
 * Composants visuels de la comptabilité (sans bibliothèque de graphiques).
 * Lot 5b : bulle d'information immédiate au survol (souris, toucher, clavier), réticule,
 * axes en montants ronds, chiffres clés et valeurs écrites directement sur les graphiques.
 */

const TON_BARRE: Record<SegmentArgent["ton"], string> = {
  neutre: "bg-info/70",
  attention: "bg-warning/80",
  alerte: "bg-rose-500/85",
  positif: "bg-success/80",
};
const TON_TEXTE: Record<SegmentArgent["ton"], string> = {
  neutre: "text-info",
  attention: "text-warning",
  alerte: "text-rose-700 dark:text-rose-300",
  positif: "text-success",
};
const TEXTE_SIGNE = (v: number) => (v < 0 ? "text-rose-600 dark:text-rose-400" : "text-success");

/** Couleurs catégorielles en ordre fixe (globals.css) ; au-delà de 7 séries : « Autres ». */
const VIZ = ["var(--viz-1)", "var(--viz-2)", "var(--viz-3)", "var(--viz-4)", "var(--viz-5)", "var(--viz-6)", "var(--viz-7)"];
const VIZ_AUTRE = "var(--viz-autre)";

const pctTexte = (part: number, total: number) => (total ? `${Math.round((part / total) * 1000) / 10} %`.replace(".", ",") : "");

// ── Bulle d'information et zone de survol ────────────────────────────────────

type LigneBulle = { label: string; valeur?: number; texte?: string; couleur?: string; trait?: boolean; fort?: boolean; signe?: boolean; detail?: string };

function Bulle({ titre, lignes, pied }: { titre: string; lignes: LigneBulle[]; pied?: string }) {
  return (
    <div className="min-w-[14rem] max-w-[19rem] rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg">
      <p className="mb-1.5 font-semibold">{titre}</p>
      <ul className="space-y-1">
        {lignes.map((l) => (
          <li key={l.label} className={cn("flex items-center gap-2", l.fort && "border-t pt-1 font-semibold")}>
            {l.couleur && <span className={l.trait ? "h-0.5 w-3 shrink-0 rounded" : "h-2.5 w-2.5 shrink-0 rounded-sm"} style={{ background: l.couleur }} />}
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{l.label}</span>
            <span className={cn("shrink-0 tabular-nums", l.signe && l.valeur !== undefined && TEXTE_SIGNE(l.valeur))}>
              {l.texte ?? (l.valeur !== undefined ? formatCAD(l.valeur) : "")}
              {l.detail && <span className="ml-1 font-normal text-muted-foreground">{l.detail}</span>}
            </span>
          </li>
        ))}
      </ul>
      {pied && <p className="mt-1.5 border-t pt-1 text-xs text-muted-foreground">{pied}</p>}
    </div>
  );
}

/**
 * Zone interactive au-dessus d'un tracé : la souris, le doigt ou les flèches du clavier choisissent un point,
 * on affiche un réticule (ou une bande) et la bulle. `centres` = position horizontale de chaque point, de 0 à 1.
 */
function ZoneSurvol({
  centres,
  mode = "colonne",
  largeur,
  bulle,
  repere,
  etiquette,
  children,
  className,
  pas = false,
}: {
  centres: number[];
  mode?: "colonne" | "ligne";
  largeur?: number;
  bulle: (i: number) => React.ReactNode;
  repere?: (i: number) => number | null; // position verticale (0 = haut, 1 = bas) du point à marquer
  etiquette: string;
  children: React.ReactNode;
  className?: string;
  pas?: boolean; // courbe en escalier : on prend le dernier point à gauche du curseur
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [i, setI] = useState<number | null>(null);

  useEffect(() => {
    if (i === null) return;
    const fermer = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setI(null);
    };
    document.addEventListener("pointerdown", fermer);
    return () => document.removeEventListener("pointerdown", fermer);
  }, [i]);

  const choisir = (clientX: number) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r || centres.length === 0) return;
    const f = (clientX - r.left) / r.width;
    let k = 0;
    if (pas) {
      for (let j = 0; j < centres.length; j++) if (centres[j] <= f + 1e-9) k = j;
    } else {
      let d = Infinity;
      centres.forEach((c, j) => {
        if (Math.abs(c - f) < d) { d = Math.abs(c - f); k = j; }
      });
    }
    setI(k);
  };

  const c = i === null ? null : centres[i];
  const ry = i === null || !repere ? null : repere(i);
  const aDroite = c !== null && c > 0.55;

  return (
    <div
      ref={ref}
      role="group"
      aria-label={etiquette}
      tabIndex={0}
      className={cn("relative outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2", className)}
      style={{ touchAction: "pan-y" }}
      onPointerMove={(e) => choisir(e.clientX)}
      onPointerDown={(e) => choisir(e.clientX)}
      onPointerLeave={(e) => { if (e.pointerType === "mouse") setI(null); }}
      onBlur={() => setI(null)}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          e.preventDefault();
          const n = centres.length;
          setI((v) => (v === null ? (e.key === "ArrowRight" ? 0 : n - 1) : Math.min(n - 1, Math.max(0, v + (e.key === "ArrowRight" ? 1 : -1)))));
        } else if (e.key === "Escape") setI(null);
      }}
    >
      {children}
      {c !== null && (
        <>
          {mode === "colonne" && largeur ? (
            <div className="pointer-events-none absolute inset-y-0 rounded bg-foreground/[0.06]" style={{ left: `${(c - largeur / 2) * 100}%`, width: `${largeur * 100}%` }} />
          ) : (
            <div className="pointer-events-none absolute inset-y-0 w-px bg-foreground/40" style={{ left: `${c * 100}%` }} />
          )}
          {ry !== null && (
            <div className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background" style={{ left: `${c * 100}%`, top: `${ry * 100}%`, background: VIZ[0] }} />
          )}
          <div
            className="pointer-events-none absolute top-0 z-30"
            style={aDroite ? { right: `calc(${(1 - c) * 100}% + 10px)` } : { left: `calc(${c * 100}% + 10px)` }}
          >
            {bulle(i!)}
          </div>
        </>
      )}
    </div>
  );
}

/** Axe vertical en montants ronds + lignes de grille (HTML, pour que le texte ne soit pas étiré). */
function Axe({ graduations, y }: { graduations: number[]; y: (v: number) => number }) {
  return (
    <>
      <div className="pointer-events-none absolute inset-y-0 -left-16 w-16 text-right text-xs tabular-nums text-muted-foreground">
        {graduations.map((g) => (
          <span key={g} className="absolute right-1 -translate-y-1/2 whitespace-nowrap" style={{ top: `${y(g) * 100}%` }}>{dollars(g)}</span>
        ))}
      </div>
      <div className="pointer-events-none absolute inset-0">
        {graduations.map((g) => (
          <div key={g} className={cn("absolute inset-x-0 border-t", g === 0 ? "border-border" : "border-dashed border-border/50")} style={{ top: `${y(g) * 100}%` }} />
        ))}
      </div>
    </>
  );
}

/** Rangée de chiffres clés au-dessus d'un graphique : lisibles sans survol. */
export function Chiffres({ items }: { items: { label: string; valeur: number; detail?: string; signe?: boolean }[] }) {
  return (
    <dl className={cn("mb-4 grid gap-3", items.length >= 5 ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5" : "grid-cols-2 sm:grid-cols-4")}>
      {items.map((x) => (
        <div key={x.label} className="rounded-md bg-muted/40 px-3 py-2">
          <dt className="text-xs text-muted-foreground">{x.label}</dt>
          <dd className={cn("text-base font-semibold tabular-nums", x.signe && TEXTE_SIGNE(x.valeur))}>{formatCAD(x.valeur)}</dd>
          {x.detail && <dd className="truncate text-xs text-muted-foreground">{x.detail}</dd>}
        </div>
      ))}
    </dl>
  );
}

function Legende({ items }: { items: { label: string; couleur: string; trait?: boolean }[] }) {
  return (
    <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {items.map((i) => (
        <span key={i.label} className="flex items-center gap-1.5">
          <span className={i.trait ? "h-0.5 w-4 rounded" : "h-2.5 w-2.5 rounded-sm"} style={{ background: i.couleur }} />
          {i.label}
        </span>
      ))}
    </div>
  );
}

const AIDE = "Survolez ou touchez le graphique pour voir les montants exacts.";

// ── Tableau de bord ──────────────────────────────────────────────────────────

/** Barre d'argent façon QuickBooks : montants par état, chaque segment ouvre la liste filtrée. */
export function BarreArgent({ segments }: { segments: SegmentArgent[] }) {
  const total = segments.reduce((s, x) => s + Math.max(0, x.montant), 0);
  return (
    <div>
      <div className={cn("grid gap-3", segments.length === 4 ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3")}>
        {segments.map((s) => (
          <Link key={s.cle} href={s.href} className="group -m-1 rounded-md p-1 hover:bg-muted/60">
            <p className={cn("text-lg font-bold tabular-nums sm:text-xl", TON_TEXTE[s.ton])}>{formatCAD(s.montant)}</p>
            <p className="text-xs text-muted-foreground group-hover:text-foreground">
              {s.label} · {s.nombre}
              {total > 0 && s.montant > 0 && <span className="ml-1">({pctTexte(s.montant, total)})</span>}
            </p>
          </Link>
        ))}
      </div>
      <div className="mt-3 flex h-3 w-full gap-[2px] overflow-hidden rounded-full bg-muted">
        {total > 0 &&
          segments.map((s) =>
            s.montant > 0 ? (
              <Link key={s.cle} href={s.href} aria-label={`${s.label} : ${formatCAD(s.montant)}`} className={cn("h-full transition-opacity hover:opacity-80", TON_BARRE[s.ton])} style={{ width: `${(s.montant / total) * 100}%` }} />
            ) : null,
          )}
      </div>
    </div>
  );
}

const C_PRODUITS = "hsl(var(--primary))";
const C_CHARGES = "hsl(var(--muted-foreground) / 0.4)";
const C_NET = "rgb(16 185 129)";

/** Produits et charges par mois (barres) + résultat net (ligne), avec bulle détaillée par mois. */
export function GraphiqueMensuel({
  donnees,
  resume = false,
}: {
  donnees: { mois: string; produits: number; charges: number; net: number; href?: string }[];
  resume?: boolean;
}) {
  const n = donnees.length;
  if (n === 0) return <p className="py-6 text-center text-sm text-muted-foreground">Aucune donnée sur la période.</p>;
  const e = echelle(Math.min(...donnees.flatMap((d) => [d.net, d.produits, d.charges])), Math.max(...donnees.flatMap((d) => [d.produits, d.charges, d.net])));
  const H = 100;
  const W = n * 10;
  const yf = (v: number) => (e.haut - v) / (e.haut - e.bas); // 0 = haut, 1 = bas
  const y = (v: number) => yf(v) * H;
  const zero = y(0);
  const points = donnees.map((d, i) => `${i * 10 + 5},${y(d.net)}`).join(" ");
  const centres = donnees.map((_, i) => (i + 0.5) / n);
  const tot = donnees.reduce((s, d) => ({ p: s.p + d.produits, c: s.c + d.charges, n: s.n + d.net }), { p: 0, c: 0, n: 0 });
  const meilleur = donnees.reduce((a, d) => (d.net > a.net ? d : a), donnees[0]);
  const pire = donnees.reduce((a, d) => (d.net < a.net ? d : a), donnees[0]);
  const dernier = donnees[n - 1];

  return (
    <div>
      {resume && (
        <Chiffres
          items={[
            { label: "Produits", valeur: tot.p, detail: `moyenne ${dollars(tot.p / n)}` },
            { label: "Charges", valeur: tot.c, detail: `moyenne ${dollars(tot.c / n)}` },
            { label: "Résultat net", valeur: tot.n, signe: true, detail: tot.p ? `marge ${pctTexte(tot.n, tot.p)}` : undefined },
            { label: "Meilleure période", valeur: meilleur.net, signe: true, detail: meilleur.mois },
            { label: "Plus faible période", valeur: pire.net, signe: true, detail: pire.mois },
          ]}
        />
      )}
      <Legende items={[{ label: "Produits", couleur: C_PRODUITS }, { label: "Charges", couleur: C_CHARGES }, { label: "Résultat net", couleur: C_NET, trait: true }]} />
      <div className="relative pl-16">
        <ZoneSurvol
          etiquette="Produits, charges et résultat net par période"
          centres={centres}
          largeur={1 / n}
          repere={(i) => yf(donnees[i].net)}
          bulle={(i) => {
            const d = donnees[i];
            const prec = donnees[i - 1];
            return (
              <Bulle
                titre={d.mois}
                lignes={[
                  { label: "Produits", valeur: d.produits, couleur: C_PRODUITS },
                  { label: "Charges", valeur: d.charges, couleur: C_CHARGES },
                  { label: "Résultat net", valeur: d.net, couleur: C_NET, trait: true, fort: true, signe: true, detail: d.produits ? `(${pctTexte(d.net, d.produits)})` : undefined },
                ]}
                pied={prec ? `Net vs ${prec.mois} : ${d.net - prec.net >= 0 ? "+" : ""}${formatCAD(d.net - prec.net)}` : undefined}
              />
            );
          }}
        >
          <Axe graduations={e.graduations} y={yf} />
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="block h-52 w-full overflow-visible" aria-hidden>
            {donnees.map((d, i) => (
              <g key={i}>
                <rect x={i * 10 + 1.2} width={3.6} y={Math.min(y(d.produits), zero)} height={Math.abs(zero - y(d.produits))} fill={C_PRODUITS} rx={0.6} />
                <rect x={i * 10 + 5.2} width={3.6} y={Math.min(y(d.charges), zero)} height={Math.abs(zero - y(d.charges))} fill={C_CHARGES} rx={0.6} />
              </g>
            ))}
            <polyline points={points} fill="none" stroke={C_NET} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          </svg>
          {/* Dernière valeur écrite au bout de la ligne */}
          <span
            className={cn("pointer-events-none absolute right-0 -translate-y-full whitespace-nowrap rounded bg-background/80 px-1 text-2xs font-semibold tabular-nums", TEXTE_SIGNE(dernier.net))}
            style={{ top: `calc(${yf(dernier.net) * 100}% - 4px)` }}
          >
            net {dollars(dernier.net)}
          </span>
        </ZoneSurvol>
        <div className="mt-1 grid text-center text-xs text-muted-foreground" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
          {donnees.map((d, i) => <span key={i} className={cn("truncate", n > 6 && i % 2 === 1 && "invisible sm:visible")}>{d.mois}</span>)}
        </div>
      </div>
      <p className="mt-2 text-xs text-muted-foreground print:hidden">{AIDE}</p>
    </div>
  );
}

/** Barres horizontales (dépenses par catégorie, clients, fournisseurs). */
export function BarresHorizontales({ lignes, total }: { lignes: { cle: string; label: string; montant: number; href?: string }[]; total: number }) {
  const max = Math.max(1, ...lignes.map((l) => l.montant));
  if (lignes.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">Aucune donnée sur la période.</p>;
  return (
    <ul className="space-y-2.5">
      {lignes.map((l) => {
        const contenu = (
          <>
            <div className="mb-1 flex justify-between gap-2 text-sm">
              <span className="truncate">{l.label}</span>
              <span className="shrink-0 tabular-nums">
                {formatCAD(l.montant)} <span className="text-xs text-muted-foreground">· {pctTexte(l.montant, total)}</span>
              </span>
            </div>
            <div className="h-2 rounded-full bg-muted">
              <div className="h-2 rounded-full" style={{ width: `${(Math.max(0, l.montant) / max) * 100}%`, background: VIZ[0] }} />
            </div>
          </>
        );
        return (
          <li key={l.cle}>
            {l.href ? <Link href={l.href} className="block rounded-md hover:opacity-80">{contenu}</Link> : contenu}
          </li>
        );
      })}
    </ul>
  );
}

// ── Graphiques des rapports ──────────────────────────────────────────────────

/** Regroupe les séries au-delà de `max` dans « Autres » (la couleur suit la série, jamais son rang à l'affichage). */
export function regrouper(series: { cle: string; label: string; valeurs: number[] }[], max = 6) {
  if (series.length <= max + 1) return series.map((s, i) => ({ ...s, couleur: VIZ[i] ?? VIZ_AUTRE }));
  const garde = series.slice(0, max).map((s, i) => ({ ...s, couleur: VIZ[i] }));
  const reste = series.slice(max);
  const autres = reste[0].valeurs.map((_, j) => reste.reduce((s, x) => s + (x.valeurs[j] ?? 0), 0));
  return [...garde, { cle: "autres", label: `Autres (${reste.length})`, valeurs: autres, couleur: VIZ_AUTRE }];
}

/** Barres empilées par période (dépenses par catégorie, ventes par client…), total écrit au-dessus de chaque barre. */
export function BarresEmpilees({ tranches, series, resume = true }: { tranches: string[]; series: { cle: string; label: string; valeurs: number[] }[]; resume?: boolean }) {
  const s = regrouper(series);
  const n = tranches.length;
  const totaux = tranches.map((_, j) => s.reduce((t, x) => t + Math.max(0, x.valeurs[j] ?? 0), 0));
  if (s.length === 0 || n === 0) return <p className="py-6 text-center text-sm text-muted-foreground">Aucune donnée sur la période.</p>;
  const e = echelle(0, Math.max(...totaux) * 1.08);
  const yf = (v: number) => (e.haut - v) / (e.haut - e.bas);
  const H = 100;
  const W = n * 10;
  const larg = n > 18 ? 7 : 6;
  const total = totaux.reduce((a, b) => a + b, 0);
  const jMax = totaux.indexOf(Math.max(...totaux));
  const parSerie = s.map((x) => ({ label: x.label, t: x.valeurs.reduce((a, v) => a + Math.max(0, v), 0) })).sort((a, b) => b.t - a.t);
  const centres = tranches.map((_, j) => (j + 0.5) / n);

  return (
    <div>
      {resume && (
        <Chiffres
          items={[
            { label: "Total", valeur: total, detail: `${n} périodes` },
            { label: "Moyenne par période", valeur: total / n },
            { label: "Période la plus élevée", valeur: totaux[jMax], detail: tranches[jMax] },
            { label: parSerie[0] ? `Plus gros poste (${pctTexte(parSerie[0].t, total)})` : "Plus gros poste", valeur: parSerie[0]?.t ?? 0, detail: parSerie[0]?.label },
          ]}
        />
      )}
      <Legende items={s.map((x) => ({ label: x.label, couleur: x.couleur }))} />
      <div className="relative pl-16">
        <ZoneSurvol
          etiquette="Montants empilés par période"
          centres={centres}
          largeur={1 / n}
          bulle={(j) => {
            const lignes = s
              .map((x) => ({ x, v: x.valeurs[j] ?? 0 }))
              .filter((z) => z.v !== 0)
              .sort((a, b) => b.v - a.v)
              .map(({ x, v }) => ({ label: x.label, valeur: v, couleur: x.couleur, detail: pctTexte(v, totaux[j]) }));
            return <Bulle titre={tranches[j]} lignes={[...lignes, { label: "Total", valeur: totaux[j], fort: true }]} />;
          }}
        >
          <Axe graduations={e.graduations} y={yf} />
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="block h-56 w-full overflow-visible" aria-hidden>
            {tranches.map((t, j) => {
              let yy = H;
              return (
                <g key={t}>
                  {s.map((x) => {
                    const v = Math.max(0, x.valeurs[j] ?? 0);
                    if (!v) return null;
                    const h = (v / e.haut) * H;
                    yy -= h;
                    return <rect key={x.cle} x={j * 10 + (10 - larg) / 2} width={larg} y={yy} height={Math.max(0, h - 0.5)} fill={x.couleur} />;
                  })}
                </g>
              );
            })}
          </svg>
          {/* Total au-dessus de chaque barre (masqué quand il y a trop de colonnes pour le lire) */}
          {n <= 12 &&
            totaux.map((t, j) =>
              t > 0 ? (
                <span
                  key={j}
                  className="pointer-events-none absolute hidden -translate-x-1/2 -translate-y-full whitespace-nowrap pb-0.5 text-xs font-medium tabular-nums text-muted-foreground sm:block"
                  style={{ left: `${centres[j] * 100}%`, top: `${yf(t) * 100}%` }}
                >
                  {dollars(t)}
                </span>
              ) : null,
            )}
        </ZoneSurvol>
        <div className="mt-1 grid text-center text-xs text-muted-foreground" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
          {tranches.map((t, j) => <span key={t} className={cn("truncate", n > 6 && j % 2 === 1 && "invisible sm:visible")}>{t}</span>)}
        </div>
      </div>
      <p className="mt-2 text-xs text-muted-foreground print:hidden">{AIDE}</p>
    </div>
  );
}

/** Période courante vs période comparée, par indicateur (barres groupées, un seul axe), les deux montants écrits. */
export function BarresComparees({ groupes, labels }: { groupes: { label: string; actuel: number; compare: number }[]; labels: { actuel: string; compare: string } }) {
  const max = Math.max(1, ...groupes.flatMap((g) => [Math.abs(g.actuel), Math.abs(g.compare)]));
  return (
    <div>
      <Legende items={[{ label: labels.actuel, couleur: VIZ[0] }, { label: labels.compare, couleur: VIZ_AUTRE }]} />
      <ul className="space-y-4">
        {groupes.map((g) => {
          const diff = g.actuel - g.compare;
          const ecart = g.compare ? (diff / Math.abs(g.compare)) * 100 : null;
          return (
            <li key={g.label}>
              <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-2 text-sm">
                <span className="font-medium">{g.label}</span>
                {ecart !== null && (
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {diff >= 0 ? "▲" : "▼"} {diff >= 0 ? "+" : ""}{formatCAD(diff)} ({Math.abs(Math.round(ecart))} %)
                  </span>
                )}
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <div className="h-3 rounded-r" style={{ width: `${Math.max(0.5, (Math.abs(g.actuel) / max) * 75)}%`, background: VIZ[0] }} />
                  <span className="whitespace-nowrap text-xs font-semibold tabular-nums">{formatCAD(g.actuel)}</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="h-3 rounded-r" style={{ width: `${Math.max(0.5, (Math.abs(g.compare) / max) * 75)}%`, background: VIZ_AUTRE }} />
                  <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">{formatCAD(g.compare)}</span>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Composition en barres empilées horizontales (bilan : actif / passif par sous-type), montants et % écrits. */
export function Composition({ blocs }: { blocs: { label: string; segments: { label: string; montant: number }[] }[] }) {
  const max = Math.max(1, ...blocs.map((b) => b.segments.reduce((s, x) => s + Math.max(0, x.montant), 0)));
  const [actif, setActif] = useState<string | null>(null);
  return (
    <div className="grid gap-6 md:grid-cols-2">
      {blocs.map((b) => {
        const segs = b.segments.filter((x) => x.montant > 0).sort((a, c) => c.montant - a.montant);
        const negatifs = b.segments.filter((x) => x.montant < 0);
        const total = segs.reduce((s, x) => s + x.montant, 0) + negatifs.reduce((s, x) => s + x.montant, 0);
        const positifs = segs.reduce((s, x) => s + x.montant, 0);
        return (
          <div key={b.label}>
            <div className="mb-1.5 flex justify-between text-sm"><span className="font-medium">{b.label}</span><span className="font-semibold tabular-nums">{formatCAD(total)}</span></div>
            <div className="flex h-5 gap-[2px] overflow-hidden rounded" style={{ width: `${(positifs / max) * 100}%` }}>
              {segs.map((x, i) => (
                <div
                  key={x.label}
                  onPointerEnter={() => setActif(`${b.label}:${x.label}`)}
                  onPointerLeave={() => setActif(null)}
                  className={cn("transition-opacity", actif && actif !== `${b.label}:${x.label}` && "opacity-40")}
                  style={{ width: `${(x.montant / positifs) * 100}%`, background: VIZ[i] ?? VIZ_AUTRE }}
                />
              ))}
            </div>
            <ul className="mt-2 space-y-1 text-xs">
              {[...segs, ...negatifs].map((x) => {
                const i = segs.indexOf(x);
                const cle = `${b.label}:${x.label}`;
                return (
                  <li
                    key={x.label}
                    onPointerEnter={() => setActif(cle)}
                    onPointerLeave={() => setActif(null)}
                    className={cn("flex items-center gap-2 rounded px-1 py-0.5", actif === cle && "bg-muted")}
                  >
                    <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: i >= 0 ? VIZ[i] ?? VIZ_AUTRE : "transparent", border: i < 0 ? "1px dashed hsl(var(--muted-foreground))" : undefined }} />
                    <span className="min-w-0 flex-1 truncate text-muted-foreground">{x.label}</span>
                    <span className={cn("tabular-nums", x.montant < 0 && "text-rose-600 dark:text-rose-400")}>{formatCAD(x.montant)}</span>
                    <span className="w-12 text-right tabular-nums text-muted-foreground">{x.montant > 0 ? pctTexte(x.montant, positifs) : ""}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

/** Évolution d'un solde (grand livre, encaisse) : courbe en escalier, chiffres clés, solde au survol de chaque jour. */
export function CourbeSolde({ points, resume = true, libelle = "Solde" }: { points: { date: string; solde: number }[]; resume?: boolean; libelle?: string }) {
  if (points.length < 2) return null;
  const vals = points.map((p) => p.solde);
  const e = echelle(Math.min(...vals), Math.max(...vals));
  const H = 100;
  const W = 300;
  const t0 = new Date(points[0].date).getTime();
  const t1 = Math.max(t0 + 1, new Date(points[points.length - 1].date).getTime());
  const xf = (d: string) => (new Date(d).getTime() - t0) / (t1 - t0);
  const yf = (v: number) => (e.haut - v) / (e.haut - e.bas);
  const x = (d: string) => xf(d) * W;
  const y = (v: number) => yf(v) * H;
  let chemin = `M0,${y(points[0].solde)}`;
  for (let i = 1; i < points.length; i++) chemin += ` H${x(points[i].date)} V${y(points[i].solde)}`;
  const aire = `${chemin} H${W} V${y(0)} H0 Z`;
  const debut = points[0];
  const fin = points[points.length - 1];
  const iHaut = vals.indexOf(Math.max(...vals));
  const iBas = vals.indexOf(Math.min(...vals));
  const centres = points.map((p) => xf(p.date));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => new Date(t0 + f * (t1 - t0)).toISOString().slice(0, 10));
  const memeAnnee = debut.date.slice(0, 4) === fin.date.slice(0, 4);

  return (
    <div>
      {resume && (
        <Chiffres
          items={[
            { label: "Solde au début", valeur: debut.solde, detail: dateCourte(debut.date) },
            { label: "Solde à la fin", valeur: fin.solde, detail: dateCourte(fin.date) },
            { label: "Variation", valeur: fin.solde - debut.solde, signe: true },
            { label: "Plus haut", valeur: points[iHaut].solde, detail: dateCourte(points[iHaut].date) },
            { label: "Plus bas", valeur: points[iBas].solde, detail: dateCourte(points[iBas].date) },
          ]}
        />
      )}
      <div className="relative pl-16">
        <ZoneSurvol
          etiquette={`Évolution du ${libelle.toLowerCase()}`}
          centres={centres}
          mode="ligne"
          pas
          repere={(i) => yf(points[i].solde)}
          bulle={(i) => {
            const p = points[i];
            const prec = points[i - 1];
            return (
              <Bulle
                titre={dateCourte(p.date)}
                lignes={[
                  { label: libelle, valeur: p.solde, couleur: VIZ[0], trait: true, fort: false },
                  ...(prec ? [{ label: "Mouvement du jour", valeur: p.solde - prec.solde, signe: true }] : []),
                  { label: "Depuis le début", valeur: p.solde - debut.solde, signe: true },
                ]}
              />
            );
          }}
        >
          <Axe graduations={e.graduations} y={yf} />
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="block h-48 w-full overflow-visible" aria-hidden>
            <path d={aire} fill={VIZ[0]} opacity={0.12} />
            <path d={chemin} fill="none" stroke={VIZ[0]} strokeWidth={2} vectorEffect="non-scaling-stroke" />
          </svg>
          {/* Plus haut, plus bas et solde final marqués directement */}
          {[iHaut, iBas].filter((v, k, a) => a.indexOf(v) === k && v !== points.length - 1).map((k) => (
            <span key={k} className="pointer-events-none absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background" style={{ left: `${centres[k] * 100}%`, top: `${yf(points[k].solde) * 100}%`, background: VIZ[0] }} />
          ))}
          <span
            className="pointer-events-none absolute right-0 -translate-y-full whitespace-nowrap rounded bg-background/80 px-1 text-2xs font-semibold tabular-nums"
            style={{ top: `calc(${yf(fin.solde) * 100}% - 4px)` }}
          >
            {formatCAD(fin.solde)}
          </span>
        </ZoneSurvol>
        <div className="relative mt-1 h-4 text-xs text-muted-foreground">
          {ticks.map((t, k) => (
            <span key={k} className={cn("absolute whitespace-nowrap", k === 0 ? "" : k === ticks.length - 1 ? "-translate-x-full" : "-translate-x-1/2")} style={{ left: `${[0, 25, 50, 75, 100][k]}%` }}>
              {dateCourte(t, !memeAnnee)}
            </span>
          ))}
        </div>
      </div>
      <p className="mt-2 text-xs text-muted-foreground print:hidden">{AIDE}</p>
    </div>
  );
}
