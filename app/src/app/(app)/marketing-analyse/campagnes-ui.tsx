// Petits éléments d'affichage des campagnes pub (liste + page détail). Composants serveur, aucun JS client.
import { ecart } from "@/lib/marketing/entonnoir";
import type { Plateforme, Ton } from "@/lib/marketing/campagnes";
import { cn, formatCAD } from "@/lib/utils";

export const nb = (n: number) => new Intl.NumberFormat("fr-CA").format(n);
export const pct = (v: number | null) => (v === null ? "—" : `${String(v).replace(".", ",")} %`);
export const argent = (v: number | null) => (v === null ? "—" : formatCAD(v));

/** Couleurs des marques Meta et Google (identité des plateformes, pas du CRM). */
export const COULEUR_PLATEFORME: Record<Plateforme, string> = { META: "#0866FF", GOOGLE: "#34A853" };
export const NOM_PLATEFORME: Record<Plateforme, string> = { META: "Meta", GOOGLE: "Google" };

export function lienDetail(plateforme: Plateforme, id: string, jours: number) {
  return `/marketing-analyse/campagnes/${plateforme.toLowerCase()}/${encodeURIComponent(id)}?p=${jours}`;
}

export function budget(jour: number | null, total: number | null): string {
  if (total) return `${formatCAD(total)} au total`;
  if (jour) return `${formatCAD(jour)} / jour`;
  return "—";
}

export function PastillePlateforme({ p }: { p: Plateforme }) {
  return (
    <span className="inline-flex shrink-0 items-center rounded px-1.5 py-0.5 text-2xs font-semibold text-white" style={{ background: COULEUR_PLATEFORME[p] }}>
      {NOM_PLATEFORME[p]}
    </span>
  );
}

const TONS: Record<Ton, string> = {
  actif: "bg-success",
  pause: "bg-warning",
  termine: "bg-muted-foreground/50",
  probleme: "bg-destructive",
  autre: "bg-muted-foreground/30",
};

export function PastilleStatut({ s, className }: { s: { libelle: string; ton: Ton }; className?: string }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground", className)} data-statut={s.ton}>
      <span className={cn("h-2 w-2 rounded-full", TONS[s.ton])} />
      {s.libelle}
    </span>
  );
}

/**
 * Écart en % avec la période précédente. sens « plus » : une hausse est bonne (leads, clics) ;
 * « moins » : une baisse est bonne (coût par lead) ; « neutre » : ni l'un ni l'autre (dépense).
 */
export function Delta({ actuel, precedent, sens = "plus" }: { actuel: number | null; precedent: number | null; sens?: "plus" | "moins" | "neutre" }) {
  if (actuel === null || precedent === null) return null;
  const d = ecart(actuel, precedent);
  if (d === null) return null;
  const bon = sens === "neutre" || d === 0 ? null : sens === "plus" ? d > 0 : d < 0;
  return (
    <span className={cn("text-xs font-medium tabular-nums", bon === null ? "text-muted-foreground" : bon ? "text-success" : "text-destructive")}>
      {d > 0 ? "+" : ""}
      {d} %
    </span>
  );
}

/** Mini-courbe de dépense (barres fines). */
export function MiniCourbe({ serie, couleur, titre }: { serie: number[]; couleur: string; titre?: string }) {
  const max = Math.max(...serie, 0);
  const l = 96;
  const h = 24;
  const w = l / Math.max(serie.length, 1);
  return (
    <svg viewBox={`0 0 ${l} ${h}`} className="h-6 w-24 shrink-0" role="img" aria-label={titre ?? "dépense par jour"} preserveAspectRatio="none">
      {max > 0 &&
        serie.map((v, i) => {
          const hb = v > 0 ? Math.max(1.5, (v / max) * h) : 0;
          return <rect key={i} x={i * w + w * 0.1} y={h - hb} width={w * 0.8} height={hb} rx={0.5} fill={couleur} />;
        })}
      <line x1={0} x2={l} y1={h - 0.25} y2={h - 0.25} stroke="currentColor" strokeOpacity={0.15} strokeWidth={0.5} />
    </svg>
  );
}

const jourCourt = (d: Date) => new Intl.DateTimeFormat("fr-CA", { day: "numeric", month: "short", timeZone: "UTC" }).format(d);

/** Graphique de la page détail : barres de dépense par jour (ou semaine), leads en pastilles au-dessus. */
export function BarresJour({ depense, leads, debut, pas, couleur }: { depense: number[]; leads: number[]; debut: Date; pas: number; couleur: string }) {
  const max = Math.max(...depense, 1);
  const n = depense.length;
  const L = 600;
  const H = 160;
  const haut = 18; // place des pastilles de leads
  const w = L / n;
  const date = (i: number) => new Date(debut.getTime() + i * pas * 86_400_000);
  const reperes = [0, Math.floor((n - 1) / 2), n - 1].filter((v, i, a) => a.indexOf(v) === i);
  return (
    <figure className="w-full" data-graphique>
      <svg viewBox={`0 0 ${L} ${H + 2}`} className="h-auto w-full" role="img" aria-label={`Dépense et leads par ${pas === 1 ? "jour" : "semaine"}`}>
        {[0.5, 1].map((f) => (
          <line key={f} x1={0} x2={L} y1={haut + (H - haut) * (1 - f)} y2={haut + (H - haut) * (1 - f)} stroke="currentColor" strokeOpacity={0.08} strokeWidth={1} />
        ))}
        {depense.map((v, i) => {
          const hb = v > 0 ? Math.max(2, (v / max) * (H - haut)) : 0;
          return (
            <g key={i}>
              <title>{`${jourCourt(date(i))}${pas > 1 ? " (semaine)" : ""} : ${formatCAD(v)}${leads[i] ? ` · ${leads[i]} lead${leads[i] > 1 ? "s" : ""}` : ""}`}</title>
              <rect x={i * w} y={0} width={w} height={H} fill="transparent" />
              <rect x={i * w + w * 0.15} y={H - hb} width={w * 0.7} height={hb} rx={Math.min(3, w * 0.2)} fill={couleur} fillOpacity={0.85} />
              {leads[i] > 0 && <circle cx={i * w + w / 2} cy={Math.max(8, H - hb - 8)} r={Math.min(6, Math.max(3, w * 0.3))} className="fill-foreground" />}
            </g>
          );
        })}
        <line x1={0} x2={L} y1={H} y2={H} stroke="currentColor" strokeOpacity={0.2} strokeWidth={1} />
      </svg>
      <div className="mt-1 flex justify-between text-xs tabular-nums text-muted-foreground" aria-hidden>
        {reperes.map((i) => (
          <span key={i}>{jourCourt(date(i))}</span>
        ))}
      </div>
      <figcaption className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: couleur }} /> dépense par {pas === 1 ? "jour" : "semaine"} (max {formatCAD(max)})
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-foreground" /> au moins un lead
        </span>
      </figcaption>
    </figure>
  );
}
