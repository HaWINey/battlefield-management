import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { DonneesWidget, LigneWidget, TailleWidget, Ton } from "@/lib/widgets/types";

/**
 * Widgets (vague 18) — AFFICHAGE commun des données d'un widget : un rendu par `genre`. Composant neutre (ni hooks ni
 * « use client ») : utilisable côté serveur comme dans la planche client. Couleurs en jetons seulement, texte ≥ 12 px,
 * zones à toucher ≥ 44 px, lisible à 320 px.
 */

const TEXTE_TON: Record<Ton, string> = { neutre: "text-foreground", bon: "text-success", attention: "text-warning", alerte: "text-destructive" };
const FOND_TON: Record<Ton, string> = { neutre: "bg-primary", bon: "bg-success", attention: "bg-warning", alerte: "bg-destructive" };
const PASTILLE_TON: Record<Ton, string> = { neutre: "bg-muted-foreground/40", bon: "bg-success", attention: "bg-warning", alerte: "bg-destructive" };

/** Seulement les chemins internes (« /x »), jamais « //hôte » ni une adresse externe. */
export const lienInterne = (l?: string): string | undefined => (l && l.startsWith("/") && !l.startsWith("//") ? l : undefined);

function Lien({ href, className, children }: { href?: string; className?: string; children: ReactNode }) {
  const h = lienInterne(href);
  return h ? <Link href={h} className={cn("rounded-md hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring", className)}>{children}</Link> : <div className={className}>{children}</div>;
}

function ToutVoir({ href, texte = "Tout voir" }: { href?: string; texte?: string }) {
  const h = lienInterne(href);
  if (!h) return null;
  return (
    <Link href={h} className="mt-1 inline-flex min-h-11 items-center text-sm font-medium text-primary hover:underline">
      {texte} →
    </Link>
  );
}

function Chiffre({ d }: { d: Extract<DonneesWidget, { genre: "chiffre" }> }) {
  return (
    <Lien href={d.lien} className="block p-1">
      <p className={cn("text-3xl font-semibold leading-tight tabular-nums", TEXTE_TON[d.ton ?? "neutre"])}>{d.valeur}</p>
      <p className="text-sm text-muted-foreground">{d.libelle}</p>
      {d.sous && <p className="text-xs text-muted-foreground">{d.sous}</p>}
      {d.tendance && (
        <p className={cn("mt-1 text-xs font-medium", d.tendance.sens === "hausse" ? "text-success" : d.tendance.sens === "baisse" ? "text-destructive" : "text-muted-foreground")}>
          <span aria-hidden>{d.tendance.sens === "hausse" ? "▲ " : d.tendance.sens === "baisse" ? "▼ " : "■ "}</span>
          {d.tendance.texte}
        </p>
      )}
    </Lien>
  );
}

function Ligne({ l }: { l: LigneWidget }) {
  return (
    <li>
      <Lien href={l.lien} className="flex min-h-11 items-center gap-2 px-1 py-1.5">
        {l.ton && l.ton !== "neutre" && <span className={cn("h-2 w-2 shrink-0 rounded-full", PASTILLE_TON[l.ton])} aria-hidden />}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{l.titre}</span>
          {l.sous && <span className="block truncate text-xs text-muted-foreground">{l.sous}</span>}
        </span>
        {l.valeur && <span className={cn("shrink-0 text-sm tabular-nums", l.ton ? TEXTE_TON[l.ton] : "text-muted-foreground")}>{l.valeur}</span>}
      </Lien>
    </li>
  );
}

function Liste({ d, taille }: { d: Extract<DonneesWidget, { genre: "liste" }>; taille: TailleWidget }) {
  const max = taille === "petit" ? 3 : taille === "moyen" ? 6 : 12;
  const lignes = d.lignes.slice(0, max);
  const plus = (d.plus ?? 0) + (d.lignes.length - lignes.length);
  return (
    <div>
      <ul className="divide-y divide-border">{lignes.map((l, i) => <Ligne key={`${l.titre}-${i}`} l={l} />)}</ul>
      {plus > 0 && <p className="px-1 pt-1 text-xs text-muted-foreground">+ {plus} de plus</p>}
      <ToutVoir href={d.lien} />
    </div>
  );
}

function Progression({ d }: { d: Extract<DonneesWidget, { genre: "progression" }> }) {
  const pct = d.cible > 0 ? Math.max(0, Math.min(100, Math.round((d.valeur / d.cible) * 100))) : 0;
  return (
    <Lien href={d.lien} className="block p-1">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm font-medium">{d.libelle}</p>
        <p className={cn("text-sm tabular-nums", TEXTE_TON[d.ton ?? "neutre"])}>{pct} %</p>
      </div>
      <div className="mt-2 h-3 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={d.libelle}>
        <div className={cn("h-full rounded-full", FOND_TON[d.ton ?? "neutre"])} style={{ width: `${pct}%` }} />
      </div>
      {d.texte && <p className="mt-1 text-xs text-muted-foreground">{d.texte}</p>}
    </Lien>
  );
}

function Serie({ d, taille }: { d: Extract<DonneesWidget, { genre: "serie" }>; taille: TailleWidget }) {
  const points = d.points.slice(-(taille === "petit" ? 7 : 31));
  const max = Math.max(1, ...points.map((p) => p.valeur));
  const n = Math.max(1, points.length);
  const larg = 100 / n;
  const etiquettes = n <= 8;
  return (
    <Lien href={d.lien} className="block p-1">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm text-muted-foreground">{d.libelle}</p>
        {d.total && <p className="text-lg font-semibold tabular-nums">{d.total}</p>}
      </div>
      <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="mt-2 h-16 w-full text-primary" role="img" aria-label={`${d.libelle} : ${points.map((p) => `${p.etiquette} ${p.valeur}`).join(", ")}`}>
        {points.map((p, i) => {
          const h = Math.max(p.valeur > 0 ? 1.5 : 0.5, (Math.max(0, p.valeur) / max) * 38);
          return <rect key={i} x={i * larg + larg * 0.15} y={40 - h} width={larg * 0.7} height={h} rx={0.8} className="fill-current" opacity={p.valeur > 0 ? 1 : 0.25} />;
        })}
      </svg>
      {etiquettes ? (
        <div className="mt-1 flex text-xs text-muted-foreground">{points.map((p, i) => <span key={i} className="flex-1 truncate text-center">{p.etiquette}</span>)}</div>
      ) : (
        <div className="mt-1 flex justify-between text-xs text-muted-foreground"><span>{points[0]?.etiquette}</span><span>{points.at(-1)?.etiquette}</span></div>
      )}
    </Lien>
  );
}

/** Opacités successives du jeton principal pour les parts sans ton (aucune couleur codée en dur). */
const FONDS_NEUTRES = ["bg-primary", "bg-primary/80", "bg-primary/60", "bg-primary/45", "bg-primary/30", "bg-primary/20"];

function Repartition({ d }: { d: Extract<DonneesWidget, { genre: "repartition" }> }) {
  const parts = d.parts.filter((p) => p.valeur > 0);
  const total = parts.reduce((s, p) => s + p.valeur, 0);
  const fond = (p: { ton?: Ton }, i: number) => (p.ton && p.ton !== "neutre" ? FOND_TON[p.ton] : FONDS_NEUTRES[i % FONDS_NEUTRES.length]);
  return (
    <Lien href={d.lien} className="block p-1">
      <p className="text-sm text-muted-foreground">{d.libelle}</p>
      {total > 0 ? (
        <>
          <div className="mt-2 flex h-3 w-full overflow-hidden rounded-full bg-muted" role="img" aria-label={parts.map((p) => `${p.etiquette} ${p.valeur}`).join(", ")}>
            {parts.map((p, i) => <div key={i} className={fond(p, i)} style={{ width: `${(p.valeur / total) * 100}%` }} />)}
          </div>
          <ul className="mt-2 grid grid-cols-1 gap-1 text-xs min-[360px]:grid-cols-2">
            {parts.map((p, i) => (
              <li key={i} className="flex items-center gap-1.5">
                <span className={cn("h-2.5 w-2.5 shrink-0 rounded-sm", fond(p, i))} aria-hidden />
                <span className="truncate">{p.etiquette}</span>
                <span className="ml-auto tabular-nums text-muted-foreground">{p.valeur}</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">Rien pour l&apos;instant.</p>
      )}
    </Lien>
  );
}

function Actions({ d, icones }: { d: Extract<DonneesWidget, { genre: "actions" }>; icones?: Record<string, ReactNode> }) {
  const boutons = d.boutons.filter((b) => lienInterne(b.lien));
  return (
    <div className="grid grid-cols-2 gap-2">
      {boutons.map((b) => (
        <Link key={b.lien + b.libelle} href={b.lien} className="flex min-h-12 items-center gap-2 rounded-md border bg-background px-3 text-sm font-medium hover:bg-muted">
          {b.icone && icones?.[b.icone]}
          <span className="truncate">{b.libelle}</span>
        </Link>
      ))}
    </div>
  );
}

/** Rendu des données d'un widget. `icones` : éléments déjà rendus (nom lucide → élément) pour les boutons d'actions. */
export function RenduWidget({ donnees, taille, icones }: { donnees: DonneesWidget; taille: TailleWidget; icones?: Record<string, ReactNode> }) {
  switch (donnees.genre) {
    case "chiffre":
      return <Chiffre d={donnees} />;
    case "liste":
      return donnees.lignes.length ? <Liste d={donnees} taille={taille} /> : <Vide message="Rien à montrer." lien={donnees.lien} />;
    case "progression":
      return <Progression d={donnees} />;
    case "serie":
      return <Serie d={donnees} taille={taille} />;
    case "repartition":
      return <Repartition d={donnees} />;
    case "actions":
      return <Actions d={donnees} icones={icones} />;
    case "texte":
      return (
        <Lien href={donnees.lien} className="block p-1">
          <p className="whitespace-pre-line text-sm">{donnees.texte}</p>
          {donnees.sous && <p className="mt-1 text-xs text-muted-foreground">{donnees.sous}</p>}
        </Lien>
      );
    case "vide":
    default:
      return <Vide message={(donnees as { message?: string }).message ?? "Rien à montrer."} lien={(donnees as { lien?: string }).lien} />;
  }
}

function Vide({ message, lien }: { message: string; lien?: string }) {
  return (
    <div className="p-1">
      <p className="text-sm text-muted-foreground">{message}</p>
      <ToutVoir href={lien} texte="Ouvrir" />
    </div>
  );
}
