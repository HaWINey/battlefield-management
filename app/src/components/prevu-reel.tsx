import Link from "next/link";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { cn, formatCAD } from "@/lib/utils";
import { libelleCategorie, reelSurPostesBudgetes, type Comparaison, type Postes } from "@/lib/prevu-reel";

/**
 * Affichage « Prévu vs réel » (composants serveur, aucun JS) : tableau d'un projet
 * et pastille d'écart. Les règles de calcul sont dans lib/prevu-reel.ts.
 */

/** Écart réel ÷ prévu en % : rouge au-delà de +10 %, vert en dessous de −10 %. */
export function Ecart({ ratio, className }: { ratio: number | null; className?: string }) {
  if (ratio == null) return <span className={cn("text-muted-foreground", className)}>—</span>;
  const pct = Math.round((ratio - 1) * 100);
  return (
    <span
      className={cn(
        "tabular-nums font-medium",
        pct > 10 ? "text-destructive" : pct < -10 ? "text-success" : "text-muted-foreground",
        className,
      )}
      title={`Réel = ${ratio} × prévu`}
    >
      {pct > 0 ? "+" : ""}{pct} %
    </span>
  );
}

const h = (v: number) => `${Math.round(v * 10) / 10} h`;
const j = (v: number) => `${Math.round(v * 100) / 100} j`;

const LIGNES: { cle: keyof Postes; libelle: string; f: (v: number) => string; detail?: boolean }[] = [
  { cle: "heures", libelle: "Heures-personnes", f: h, detail: true },
  { cle: "joursChantier", libelle: "Jours de chantier", f: j, detail: true },
  { cle: "mainOeuvre", libelle: "Main-d'œuvre (65 $/h)", f: formatCAD, detail: true },
  { cle: "repas", libelle: "Repas", f: formatCAD, detail: true },
  { cle: "materiaux", libelle: "Matériaux", f: formatCAD, detail: true },
  { cle: "location", libelle: "Location / carburant équipement", f: formatCAD, detail: true },
  { cle: "sousTraitance", libelle: "Sous-traitance", f: formatCAD, detail: true },
  { cle: "autres", libelle: "Autres frais rattachés", f: formatCAD, detail: true },
  // Taux affiché sous chaque montant = celui réellement utilisé par le calcul (montant ÷ jours).
  { cle: "fraisFixes", libelle: "Frais fixes", f: formatCAD, detail: true },
  { cle: "coutTotal", libelle: "Coût total", f: formatCAD },
];

/** Taux de frais fixes réellement appliqué (jamais un nombre écrit à la main dans le libellé). */
function TauxParJour({ montant, jours }: { montant: number; jours: number }) {
  if (!(jours > 0) || !(montant > 0)) return null;
  return <span className="block text-xs text-muted-foreground" data-taux-frais-fixes>{Math.round(montant / jours)} $/jour</span>;
}

/** Pastille de provenance d'une ligne quand un budget interne existe. */
function Provenance({ source, horsTotal }: { source?: "budget" | "soumission"; horsTotal: boolean }) {
  if (!source) return null;
  return (
    <span className={cn("ml-1.5 rounded px-1 py-px text-2xs font-normal", source === "budget" ? "bg-primary/15 text-foreground" : "bg-muted text-muted-foreground")} data-provenance={source}>
      {source === "budget" ? "interne" : horsTotal ? "soumission · hors total" : "soumission"}
    </span>
  );
}

export function TableauPrevuReel({ c, action }: { c: Comparaison; /** Bouton « Modifier le prévu » (fiche du projet). */ action?: React.ReactNode }) {
  const interne = c.prevu?.source === "interne" || c.prevu?.source === "mixte";
  const detaille = c.prevu?.source === "soumission" || interne;
  const horsTotal = new Set<string>(c.prevu?.horsTotal ?? []);
  const reelBudgete = interne && horsTotal.size ? reelSurPostesBudgetes(c) : null;
  return (
    <div className="space-y-3" data-prevu-reel>
      {action ? <div className="flex justify-end">{action}</div> : null}
      <p className="text-xs text-muted-foreground" data-source-prevu={c.prevu?.source ?? "aucun"}>
        {c.prevu?.source === "interne" ? (
          <>Prévu : <b>budget interne</b>{c.prevu.soumission ? <> (soumission {c.prevu.soumission} pour le prix de vente)</> : null}.</>
        ) : c.prevu?.source === "mixte" ? (
          <>Prévu : <b>mixte</b> — budget interne sur les postes marqués « interne » ; les autres montrent la soumission <b>{c.prevu.soumission}</b> et ne comptent pas dans le coût prévu.</>
        ) : c.prevu?.source === "soumission" ? (
          <>Prévu : soumission <b>{c.prevu.soumission}</b> ({c.prevu.options?.join(" + ")}).</>
        ) : c.prevu?.source === "budget" ? (
          <>Prévu = prix de vente ÷ 1,25 (aucune soumission détaillée liée au projet).</>
        ) : (
          <>Aucun prévu : ni budget interne, ni soumission liée, ni budget.</>
        )}{" "}
        Réel = heures pointées + dépenses et factures fournisseurs rattachées au projet (HT).
      </p>
      {c.typeChantier ? (
        <p className="text-xs text-muted-foreground" data-frais-fixes-reels={c.typeChantier.type}>
          Frais fixes réels : <b>{c.typeChantier.coutReelParJour} $/jour pointé</b> (
          {c.typeChantier.type === "RENOVATION_INTERIEURE" ? "rénovation intérieure" : "travaux extérieurs"}, type{" "}
          {c.typeChantier.source === "soumission" ? "de la soumission" : c.typeChantier.source === "mots du projet" ? "déduit des mots du projet" : "par défaut"}).
          {c.typeChantier.type === "RENOVATION_INTERIEURE"
            ? " L'estimation compte moins par jour (taux commercial) : l'écart sur cette ligne est l'administration absorbée volontairement."
            : null}
        </p>
      ) : null}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="py-1.5 pr-3 font-medium">Poste</th>
              <th className="py-1.5 pr-3 text-right font-medium">Prévu</th>
              <th className="py-1.5 pr-3 text-right font-medium">Réel</th>
              <th className="py-1.5 text-right font-medium">Écart</th>
            </tr>
          </thead>
          <tbody>
            {LIGNES.filter((l) => detaille || !l.detail || c.reel[l.cle] > 0).map((l) => {
              const p = c.prevu && (detaille || !l.detail) ? c.prevu[l.cle] : null;
              const r = c.reel[l.cle];
              return (
                <tr key={l.cle} className={cn("border-b last:border-0", l.cle === "coutTotal" && "font-semibold")}>
                  <td className="py-1.5 pr-3">
                    {l.cle === "coutTotal" && interne ? "Coût prévu (budget interne) / coût réel" : l.libelle}
                    {interne ? <Provenance source={c.prevu?.sources?.[l.cle]} horsTotal={horsTotal.has(l.cle)} /> : null}
                  </td>
                  <td className={cn("py-1.5 pr-3 text-right tabular-nums", horsTotal.has(l.cle) && "text-muted-foreground")}>
                    {p == null ? "—" : l.f(p)}
                    {l.cle === "fraisFixes" && p != null ? <TauxParJour montant={p} jours={c.prevu?.joursChantier ?? 0} /> : null}
                  </td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">
                    {l.f(r)}
                    {l.cle === "fraisFixes" ? <TauxParJour montant={r} jours={c.reel.joursChantier} /> : null}
                  </td>
                  <td className="py-1.5 text-right"><Ecart ratio={p && p > 0 && r > 0 ? Math.round((r / p) * 100) / 100 : null} /></td>
                </tr>
              );
            })}
            {interne && reelBudgete != null ? (
              // Comparaison à postes égaux : le coût réel compte aussi les postes non budgétés (repas, frais fixes par jour pointé…).
              <tr className="text-muted-foreground" data-reel-postes-budgetes>
                <td className="py-1.5 pr-3">Réel sur les postes budgétés seulement</td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{formatCAD(c.prevu?.coutTotal ?? 0)}</td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{formatCAD(reelBudgete)}</td>
                <td className="py-1.5 text-right"><Ecart ratio={(c.prevu?.coutTotal ?? 0) > 0 && reelBudgete > 0 ? Math.round((reelBudgete / c.prevu!.coutTotal) * 100) / 100 : null} /></td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      {c.prixVenduHT != null && c.margePrevue != null && (
        <p className="text-sm" data-marge-prevue>
          Prix vendu {formatCAD(c.prixVenduHT)} HT − coût prévu {formatCAD(c.prevu?.coutTotal ?? 0)} → marge prévue <b>{formatCAD(c.margePrevue)}</b>{" "}
          <span className="text-muted-foreground">({c.margePrevuePct} %)</span>
        </p>
      )}
      {c.prixVenduHT != null && c.margeReellePct != null && (
        <p className="text-sm">
          Prix vendu {formatCAD(c.prixVenduHT)} HT → marge réelle{" "}
          <b className={cn(c.margeReellePct < 15 ? "text-destructive" : c.margeReellePct >= 20 ? "text-success" : "")}>
            {c.margeReellePct} %
          </b>{" "}
          <span className="text-muted-foreground">(cible 20 % = coût × 1,25)</span>
        </p>
      )}
      <Fiabilite c={c} />
    </div>
  );
}

export function Fiabilite({ c, compact = false }: { c: Comparaison; compact?: boolean }) {
  if (c.fiable && !c.manques.length) {
    return (
      <p className="flex items-center gap-1.5 text-xs text-success">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" /> {compact ? "Sert à l'apprentissage" : "Ce chantier sert à calibrer les prochaines soumissions IA."}
      </p>
    );
  }
  return (
    <div className="space-y-0.5 text-xs text-warning" data-manques>
      {c.manques.map((m) => (
        <p key={m} className="flex items-start gap-1.5"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {m}</p>
      ))}
      {!compact && !c.fiable && c.statut !== "TERMINE" && <p className="text-muted-foreground">Le projet servira à l&apos;apprentissage une fois TERMINÉ.</p>}
      {!compact && c.fiable && <p className="text-success">Sert quand même à calibrer les heures des prochaines soumissions.</p>}
    </div>
  );
}

export function Categories({ cats }: { cats: string[] }) {
  if (!cats.length) return <span className="text-muted-foreground">—</span>;
  return <span>{cats.map(libelleCategorie).join(", ")}</span>;
}

export const lienProjet = (c: Comparaison) => (
  <Link href={`/projets/${c.projectId}`} className="font-medium hover:underline">{c.nom}</Link>
);
