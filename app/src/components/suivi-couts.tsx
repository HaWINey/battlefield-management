"use client";

/**
 * Onglet Argent d'un projet : suivi du coût au fil des jours. Une seule échelle (dollars) : la ligne du coût réel cumulé
 * (heures pointées × taux + achats), contre deux repères — le coût prévu et le prix de vente. Survol : le détail du jour.
 * Tuiles au-dessus (dépensé, heures, avancée, projection) et tableau des jours en dessous (la vue « données »).
 * Couleur de la série : bleu du jeu de référence, validé sur fond clair et sombre ; le texte reste dans les encres du thème.
 */
import { useMemo, useState } from "react";
import { AlertTriangle } from "lucide-react";
import type { SuiviCouts } from "@/lib/projects/suivi-couts";
import { cn, formatCAD } from "@/lib/utils";
import { TableauDonnees } from "@/components/ui/tableau-donnees";

const L = 720, H = 260, G = 56, D = 96, HAUT = 16, BAS = 30; // marges : gauche (axe), droite (étiquettes), haut, bas
const jourCourt = (j: string) => new Date(`${j}T12:00:00Z`).toLocaleDateString("fr-CA", { day: "numeric", month: "short", timeZone: "UTC" });
const heures = (h: number) => `${Math.round(h * 10) / 10} h`;
const dollars = (v: number) => (v >= 1000 ? `${Math.round(v / 100) / 10} k$`.replace(".", ",") : `${Math.round(v)} $`);

/** Pas « ronds » de l'axe : 4 à 6 graduations. */
function graduations(max: number): number[] {
  const brut = max / 4;
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(brut, 1))));
  const pas = [1, 2, 2.5, 5, 10].map((m) => m * p).find((x) => x >= brut) ?? brut;
  const out: number[] = [];
  for (let v = 0; v <= max + pas * 0.01; v += pas) out.push(Math.round(v * 100) / 100);
  return out;
}

export function SuiviDesCouts({ s }: { s: SuiviCouts }) {
  const [survol, setSurvol] = useState<number | null>(null);
  const [voirTableau, setVoirTableau] = useState(false);
  const pts = s.points;
  const max = useMemo(() => Math.max(s.coutReel, s.coutPrevu ?? 0, s.prixVente ?? 0, 100) * 1.08, [s]);
  const x = (i: number) => G + (pts.length > 1 ? (i / (pts.length - 1)) * (L - G - D) : (L - G - D) / 2);
  const y = (v: number) => HAUT + (1 - v / max) * (H - HAUT - BAS);
  // Dernier jour où quelque chose a été dépensé : la ligne s'arrête là (après, on ne sait pas encore).
  const dernier = Math.max(0, pts.reduce((k, p, i) => (p.heures > 0 || p.achats > 0 ? i : k), 0));
  const trace = pts.slice(0, dernier + 1).map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.totalCumul).toFixed(1)}`).join(" ");
  const p = survol != null ? pts[survol] : null;
  const rien = s.coutReel === 0;

  const tuiles: { titre: string; valeur: string; detail: string | null; alerte?: boolean }[] = [
    { titre: "Dépensé à ce jour", valeur: formatCAD(s.coutReel), detail: s.coutPrevu ? `${s.consommePct} % du coût prévu (${formatCAD(s.coutPrevu)})${s.coutReelCompare !== s.coutReel ? `, postes budgétés : ${formatCAD(s.coutReelCompare)}` : ""}` : "aucun coût prévu", alerte: !!s.coutPrevu && s.coutReelCompare > s.coutPrevu },
    { titre: "Heures pointées", valeur: heures(s.heures), detail: s.heuresPrevues ? `sur ${heures(s.heuresPrevues)} prévues` : null, alerte: !!s.heuresPrevues && s.heures > s.heuresPrevues },
    { titre: "Avancée des travaux", valeur: s.avancee != null ? `${s.avanceeSource === "dates" ? "≈ " : ""}${s.avancee} %` : "—", detail: s.avanceeSource === "dates" ? "d'après les dates" : s.consommePct != null && s.avancee != null ? `pour ${s.consommePct} % du budget` : null },
    { titre: "Coût final probable", valeur: s.projection != null ? formatCAD(s.projection) : "—", detail: s.projection == null ? "dès 15 % d'avancée des tâches" : s.margeProjetee != null ? `marge probable ${formatCAD(s.margeProjetee)}` : null, alerte: s.projectionCompare != null && !!s.coutPrevu && s.projectionCompare > s.coutPrevu * 1.1 },
  ];

  return (
    <div className="space-y-4" data-suivi-couts>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tuiles.map((t) => (
          <div key={t.titre} className="rounded-lg border p-3">
            <p className="text-xs text-muted-foreground">{t.titre}</p>
            <p className={cn("mt-0.5 text-xl font-semibold tabular-nums", t.alerte && "text-destructive")}>{t.valeur}</p>
            {t.detail && <p className="text-xs text-muted-foreground">{t.detail}</p>}
          </div>
        ))}
      </div>

      {s.alerte && (
        <p className="flex items-start gap-2 rounded-md border border-warning-bord bg-warning-doux p-2 text-sm text-warning" data-alerte-cout>
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {s.alerte}
        </p>
      )}

      <div>
        {/* Légende : une série et deux repères ; l'identité ne tient jamais à la couleur seule (trait plein / tirets / pointillé). */}
        <div className="mb-1 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-5 rounded bg-[#257de0] dark:bg-[#338ced]" /> Coût réel cumulé</span>
          {s.coutPrevu != null && <span className="inline-flex items-center gap-1.5"><span className="w-5 border-t-2 border-dashed border-muted-foreground" /> Coût prévu</span>}
          {s.prixVente != null && <span className="inline-flex items-center gap-1.5"><span className="w-5 border-t-2 border-dotted border-muted-foreground" /> Prix de vente</span>}
        </div>
        <div className="relative">
          <svg viewBox={`0 0 ${L} ${H}`} className="w-full text-[#257de0] dark:text-[#338ced]" role="img" aria-label={`Coût réel cumulé du projet : ${formatCAD(s.coutReel)}${s.coutPrevu ? ` sur ${formatCAD(s.coutPrevu)} prévus` : ""}`} onMouseLeave={() => setSurvol(null)}>
            {graduations(max / 1.08).map((v) => (
              <g key={v}>
                <line x1={G} x2={L - D} y1={y(v)} y2={y(v)} className="stroke-border" strokeWidth={1} />
                <text x={G - 8} y={y(v) + 4} textAnchor="end" className="fill-muted-foreground text-xs">{dollars(v)}</text>
              </g>
            ))}
            {pts.length > 0 && [0, Math.floor((pts.length - 1) / 2), pts.length - 1].filter((i, k, t) => t.indexOf(i) === k).map((i) => (
              <text key={i} x={x(i)} y={H - 8} textAnchor={i === 0 ? "start" : i === pts.length - 1 ? "end" : "middle"} className="fill-muted-foreground text-xs">{jourCourt(pts[i].jour)}</text>
            ))}
            {s.prixVente != null && (
              <g>
                <line x1={G} x2={L - D} y1={y(s.prixVente)} y2={y(s.prixVente)} className="stroke-muted-foreground" strokeWidth={1.5} strokeDasharray="2 4" />
                <text x={L - D + 6} y={y(s.prixVente) + 4} className="fill-foreground text-xs">Vente {dollars(s.prixVente)}</text>
              </g>
            )}
            {s.coutPrevu != null && (
              <g>
                <line x1={G} x2={L - D} y1={y(s.coutPrevu)} y2={y(s.coutPrevu)} className="stroke-muted-foreground" strokeWidth={1.5} strokeDasharray="7 5" />
                <text x={L - D + 6} y={y(s.coutPrevu) + 4} className="fill-foreground text-xs">Prévu {dollars(s.coutPrevu)}</text>
              </g>
            )}
            {!rien && <path d={trace} fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />}
            {!rien && (
              <g>
                <circle cx={x(dernier)} cy={y(pts[dernier].totalCumul)} r={5} fill="currentColor" className="stroke-background" strokeWidth={2} />
                <text x={x(dernier) + 9} y={y(pts[dernier].totalCumul) - 8} className="fill-foreground text-xs font-medium">Réel {dollars(s.coutReel)}</text>
              </g>
            )}
            {p && survol != null && (
              <g pointerEvents="none">
                <line x1={x(survol)} x2={x(survol)} y1={HAUT} y2={H - BAS} className="stroke-muted-foreground" strokeWidth={1} />
                {survol <= dernier && <circle cx={x(survol)} cy={y(p.totalCumul)} r={5} fill="currentColor" className="stroke-background" strokeWidth={2} />}
              </g>
            )}
            {/* Zones de survol : une bande par jour, plus large que le trait. */}
            {pts.map((pt, i) => {
              const w = pts.length > 1 ? (L - G - D) / (pts.length - 1) : L - G - D;
              return <rect key={pt.jour} x={x(i) - w / 2} y={HAUT} width={w} height={H - HAUT - BAS} fill="transparent" onMouseEnter={() => setSurvol(i)} onClick={() => setSurvol(i)} />;
            })}
          </svg>
          {p && survol != null && (
            <div className="pointer-events-none absolute top-1 z-10 w-52 rounded-md border bg-popover p-2 text-xs shadow-md" style={x(survol) > L / 2 ? { right: `${((L - x(survol)) / L) * 100 + 2}%` } : { left: `${(x(survol) / L) * 100 + 2}%` }}>
              <p className="font-medium text-foreground">{jourCourt(p.jour)}</p>
              <p className="mt-1 flex justify-between gap-3"><span className="text-muted-foreground">Cumul à ce jour</span><span className="tabular-nums font-medium">{formatCAD(p.totalCumul)}</span></p>
              <p className="flex justify-between gap-3"><span className="text-muted-foreground">Heures du jour</span><span className="tabular-nums">{heures(p.heures)} · {formatCAD(p.mainOeuvre)}</span></p>
              <p className="flex justify-between gap-3"><span className="text-muted-foreground">Achats du jour</span><span className="tabular-nums">{formatCAD(p.achats)}</span></p>
              <p className="flex justify-between gap-3"><span className="text-muted-foreground">Heures cumulées</span><span className="tabular-nums">{heures(p.heuresCumul)}</span></p>
            </div>
          )}
          {rien && <p className="absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-sm text-muted-foreground">Aucune heure pointée ni achat pour l&apos;instant : la courbe apparaîtra au premier pointage.</p>}
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          Coût réel = heures pointées × {s.tauxHoraire} $/h + dépenses et factures fournisseurs du projet (sans taxes, sans repas ni frais fixes).
          {s.sourcePrevu ? ` Coût prévu : ${s.sourcePrevu}.` : ""}
        </p>
      </div>

      <div>
        <button type="button" className="text-sm text-primary hover:underline" onClick={() => setVoirTableau(!voirTableau)}>{voirTableau ? "Masquer le tableau" : `Voir le tableau jour par jour (${s.journal.length})`}</button>
        {voirTableau && (
          s.journal.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Aucun mouvement.</p> : (
            <TableauDonnees
              className="mt-2"
              dense
              exportCsv="suivi-couts-jours"
              colonnes={[
                { cle: "jour", titre: "Jour", type: "date" },
                { cle: "heures", titre: "Heures", type: "nombre", suffixe: "h", total: "somme" },
                { cle: "mainOeuvre", titre: "Main-d'œuvre", type: "montant", total: "somme" },
                { cle: "achats", titre: "Achats", type: "montant", total: "somme" },
                { cle: "cumul", titre: "Cumul", type: "montant" },
                { cle: "pctPrevu", titre: "% du prévu", type: "pourcent" },
              ]}
              lignes={s.journal.map((j) => {
                const pct = s.coutPrevu ? Math.round((j.totalCumul / s.coutPrevu) * 100) : null;
                const depasse = !!s.coutPrevu && j.totalCumul > s.coutPrevu;
                return {
                  id: j.jour,
                  cellules: {
                    jour: { v: j.jour, aff: jourCourt(j.jour) },
                    // 0 = rien ce jour-là : « — » comme avant (null ne compte pas dans le total).
                    heures: j.heures ? { v: j.heures, aff: heures(j.heures) } : null,
                    mainOeuvre: j.mainOeuvre || null,
                    achats: j.achats || null,
                    cumul: { v: j.totalCumul, aff: <span className="font-medium">{formatCAD(j.totalCumul)}</span> },
                    pctPrevu: pct == null ? null : { v: pct, aff: <span className={cn(depasse && "font-medium text-destructive")}>{pct} %</span> },
                  },
                };
              })}
            />
          )
        )}
      </div>
    </div>
  );
}
