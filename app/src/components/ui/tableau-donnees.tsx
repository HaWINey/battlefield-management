"use client";

/**
 * Socle de design (lot 2) : tableau commun du CRM. Tri par colonne, recherche, état vide, en-tête collant,
 * ligne de totaux, export CSV (Excel en français : « ; », virgule décimale, BOM) et cartes empilées sur téléphone.
 *
 * Utilisable depuis une page serveur : on passe des DONNÉES, pas de fonctions.
 *   <TableauDonnees
 *     colonnes={[{ cle: "nom", titre: "Nom" }, { cle: "total", titre: "Total", type: "montant", total: "somme" }]}
 *     lignes={factures.map((f) => ({ id: f.id, href: `/comptabilite/factures/${f.id}`,
 *       cellules: { nom: f.client, total: Number(f.total) } }))}
 *     exportCsv="factures" recherche />
 * Une cellule = une valeur brute (texte, nombre, date ISO, null) qui sert au tri, à la recherche et au CSV ;
 * pour un affichage riche (pastille, lien, icône) : { v: valeur, aff: <Badge …/> }.
 *
 * L11-01 (tout facultatif, rien ne change pour les tableaux existants) :
 *  - `filtres` : pastilles au-dessus du tableau ; chaque ligne porte les clés qu'elle satisfait (`filtres: ["retard"]`),
 *    le test reste côté serveur. Même `groupe` = « ou », groupes différents = « et ».
 *  - `selection` : cases à cocher, « tout sélectionner » (lignes visibles), Échap vide la sélection, barre d'actions.
 *    Une action émet un événement nommé (window, `detail: { ids, vider }`) que le composant client de la page écoute,
 *    ou ouvre `href?ids=a,b`. Ex. : window.addEventListener("clients:archiver", (e) => …(e as CustomEvent).detail.ids).
 *  - `urlEtat` : tri, recherche et pastilles gardés dans l'adresse (`?tri=nom.desc&q=…&f=a,b`) : lien partageable,
 *    « retour » retrouve la vue.
 *  - `vide` accepte <EtatVide …/> (components/ui/etat-vide.tsx).
 */
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, ArrowUpDown, Download, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  afficherValeur, appliquerFiltres, basculerLigne, basculerTout, celluleValeur, comparer, compterFiltres, ecrireEtatUrl, etatCaseTout,
  filtrerLignes, hrefAvecIds, lireEtatUrl, selectionVisible, totalColonne, versCsv,
  type Cellule, type ColonneTableau, type FiltreTableau, type LigneTableau, type SensTri,
} from "./tableau-donnees-logique";

export type { Cellule, ColonneTableau, FiltreTableau, LigneTableau } from "./tableau-donnees-logique";

/** Action groupée sur les lignes cochées : événement nommé (écouté par la page) OU page à ouvrir (`href?ids=`). */
export interface ActionGroupee {
  libelle: string;
  evenement?: string;
  href?: string;
  /** Bouton rouge (suppression, archivage). La confirmation reste à la page qui écoute l'événement. */
  danger?: boolean;
}

/** Détail de l'événement d'une action groupée. `vider()` décoche tout (à appeler quand l'action a réussi). */
export interface DetailActionGroupee {
  ids: string[];
  vider: () => void;
}

export interface TableauDonneesProps {
  colonnes: ColonneTableau[];
  lignes: LigneTableau[];
  /** true ou texte d'invite : champ de recherche (sur toutes les colonnes cherchables). */
  recherche?: boolean | string;
  /** Nom du fichier (sans .csv) : bouton « Exporter ». */
  exportCsv?: string;
  triInitial?: { cle: string; sens?: SensTri };
  /** Message quand il n'y a aucune ligne (avant filtre). */
  vide?: React.ReactNode;
  /** Sur téléphone : « cartes » (une carte par ligne) ou « defilement » (tableau qui défile de côté). */
  mobile?: "cartes" | "defilement";
  /** Contenu ajouté dans la barre d'outils (filtres, boutons). */
  outils?: React.ReactNode;
  /** Au-delà, bouton « Afficher plus » (défaut 200). */
  parPage?: number;
  /** Ligne de totaux déjà calculée (taux, totaux du serveur) : remplace la somme pour ces colonnes ; la ligne
   *  s'affiche même sans colonne « total ». */
  totaux?: Record<string, Cellule>;
  /** Lignes serrées (listes comptables longues). */
  dense?: boolean;
  className?: string;
  /** Attribut data-* de repérage pour les tests de bout en bout. */
  "data-tableau"?: string;
  /** L11-01 : pastilles de filtre (voir l'en-tête du fichier). */
  filtres?: FiltreTableau[];
  /** L11-01 : cases à cocher et actions groupées. L11-08 : sélection tenue par la page (`coches` + `surCoches`, p. ex.
   *  partagée avec des raccourcis clavier) et `barre: false` quand la page affiche sa propre barre d'actions. */
  selection?: { actions: ActionGroupee[]; coches?: ReadonlySet<string>; surCoches?: (s: Set<string>) => void; barre?: boolean };
  /** L11-01 : tri, recherche et pastilles dans l'adresse. Un seul tableau par page avec cette option. */
  urlEtat?: boolean;
  /** L11-07 : recherche déjà tapée à l'ouverture (lien qui vise une ligne). L'adresse (`urlEtat`, `?q=`) a priorité. */
  rechercheInitiale?: string;
  /** L11-08 : tri tenu par la page (lignes déjà triées, p. ex. tri partagé avec d'autres vues et gardé dans les
   *  préférences) : l'en-tête montre `cle` / `sens` et un clic appelle `surTri` ; le tableau ne retrie pas. */
  triControle?: { cle: string | null; sens: SensTri; surTri: (cle: string) => void };
  /** L11-07 : ids des lignes qui passent les pastilles et la recherche (action « sur les lignes affichées » de la page). */
  surFiltre?: (ids: string[]) => void;
}

const ALIGN_DROITE = new Set(["montant", "nombre", "pourcent"]);

export function TableauDonnees({
  colonnes, lignes, recherche, exportCsv, triInitial, vide, mobile = "cartes", outils, parPage = 200, totaux, dense, className,
  filtres, selection, urlEtat, rechercheInitiale, surFiltre, triControle, ...rest
}: TableauDonneesProps) {
  const router = useRouter();
  const [q, setQ] = React.useState(rechercheInitiale ?? "");
  const [tri, setTri] = React.useState<{ cle: string; sens: SensTri } | null>(triInitial ? { cle: triInitial.cle, sens: triInitial.sens ?? "asc" } : null);
  const [limite, setLimite] = React.useState(parPage);
  const [actifs, setActifs] = React.useState<string[]>([]);
  const [cochesInternes, setCochesInternes] = React.useState<Set<string>>(() => new Set());
  const coches: ReadonlySet<string> = selection?.coches ?? cochesInternes;
  const cochesRef = React.useRef(coches);
  cochesRef.current = coches;
  const surCoches = selection?.surCoches;
  const setCoches = React.useCallback((f: (s: ReadonlySet<string>) => Set<string>) => {
    const n = f(cochesRef.current);
    if (surCoches) surCoches(n); else setCochesInternes(n);
  }, [surCoches]);

  // État dans l'adresse : lu une fois au montage (pas pendant le rendu serveur : aucun écart d'hydratation), puis
  // réécrit par history.replaceState (aucun aller-retour au serveur, aucune entrée d'historique en plus).
  const [urlLue, setUrlLue] = React.useState(false);
  React.useEffect(() => {
    if (!urlEtat) return;
    const e = lireEtatUrl(window.location.search, colonnes, filtres);
    if (e.tri) setTri(e.tri);
    if (e.q) setQ(e.q);
    if (e.filtres.length) setActifs(e.filtres);
    setUrlLue(true); // l'écriture attend ce rendu-ci (sinon elle effacerait l'adresse avec l'état initial)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lecture au montage seulement
  }, []);
  React.useEffect(() => {
    if (!urlEtat || !urlLue) return;
    const s = ecrireEtatUrl(window.location.search, { tri, q, filtres: actifs });
    if (s !== window.location.search) window.history.replaceState(window.history.state, "", `${window.location.pathname}${s}${window.location.hash}`);
  }, [urlEtat, urlLue, tri, q, actifs]);

  const filtreesPastilles = React.useMemo(() => (filtres?.length ? appliquerFiltres(lignes, filtres, actifs) : lignes), [lignes, filtres, actifs]);
  const filtrees = React.useMemo(() => filtrerLignes(filtreesPastilles, colonnes, q), [filtreesPastilles, colonnes, q]);
  const surFiltreRef = React.useRef(surFiltre);
  surFiltreRef.current = surFiltre;
  const idsAnnonces = React.useRef<string | null>(null);
  React.useEffect(() => {
    // Annoncé seulement quand la liste d'ids change (les lignes sont souvent recréées à chaque rendu de la page).
    const ids = filtrees.map((l) => l.id);
    const cle = ids.join("\n");
    if (cle === idsAnnonces.current) return;
    idsAnnonces.current = cle;
    surFiltreRef.current?.(ids);
  }, [filtrees]);
  const comptes = React.useMemo(() => (filtres?.length ? compterFiltres(lignes, filtres) : {}), [lignes, filtres]);
  const idsCoches = selection ? selectionVisible(coches, filtrees) : [];
  const caseTout = selection ? etatCaseTout(coches, filtrees) : "aucune";
  const vider = React.useCallback(() => setCoches(() => new Set()), [setCoches]);
  const triAffiche = triControle ? (triControle.cle ? { cle: triControle.cle, sens: triControle.sens } : null) : tri;
  const triees = React.useMemo(() => {
    if (!tri || triControle) return filtrees;
    const col = colonnes.find((c) => c.cle === tri.cle);
    if (!col) return filtrees;
    return [...filtrees].sort((a, b) => comparer(celluleValeur(a.cellules[col.cle]), celluleValeur(b.cellules[col.cle]), tri.sens));
  }, [filtrees, tri, colonnes, triControle]);
  const visibles = triees.slice(0, limite);
  const avecTotaux = (colonnes.some((c) => c.total) || !!totaux) && filtrees.length > 0;
  // Totaux fournis : valeurs de toute la liste, donc seulement quand aucune recherche ne la filtre.
  const totalDe = (c: ColonneTableau): React.ReactNode =>
    totaux && c.cle in totaux && filtrees.length === lignes.length ? afficherValeur(c, totaux[c.cle]) : c.total ? totalColonne(c, filtrees) : null;
  const aUnTotal = (c: ColonneTableau) => !!c.total || (!!totaux && c.cle in totaux);

  function basculerTri(cle: string) {
    if (triControle) return triControle.surTri(cle);
    setTri((t) => (t?.cle !== cle ? { cle, sens: "asc" } : t.sens === "asc" ? { cle, sens: "desc" } : null));
  }

  function exporter() {
    const csv = versCsv(colonnes, triees);
    const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${exportCsv}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function lancer(a: ActionGroupee) {
    if (!idsCoches.length) return;
    if (a.evenement) window.dispatchEvent(new CustomEvent<DetailActionGroupee>(a.evenement, { detail: { ids: idsCoches, vider } }));
    else if (a.href) router.push(hrefAvecIds(a.href, idsCoches));
  }
  const basculerFiltre = (cle: string) => { setActifs((l) => (l.includes(cle) ? l.filter((c) => c !== cle) : [...l, cle])); setLimite(parPage); };
  const surTouche = (e: React.KeyboardEvent) => { if (e.key === "Escape" && coches.size > 0) { e.stopPropagation(); vider(); } };
  const libelleLigne = (l: LigneTableau) => { const c = colonnes[0]; const v = c ? celluleValeur(l.cellules[c.cle]) : null; return `Sélectionner ${v === null || v === undefined || v === "" ? "la ligne" : String(v)}`; };

  const pad = dense ? "px-3 py-1.5" : "px-4 py-2.5 max-sm:px-3";
  const aligne = (c: ColonneTableau) => (c.align ?? (c.type && ALIGN_DROITE.has(c.type) ? "droite" : "gauche")) === "droite" ? "text-right" : c.align === "centre" ? "text-center" : "text-left";
  const ouvrir = (l: LigneTableau) => { if (l.href) router.push(l.href); };

  const barre = (recherche || exportCsv || outils) && (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      {recherche && (
        <div className="relative min-w-[12rem] flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={q} onChange={(e) => { setQ(e.target.value); setLimite(parPage); }} placeholder={typeof recherche === "string" ? recherche : "Rechercher…"} className="h-9 pl-8" aria-label="Rechercher dans le tableau" />
        </div>
      )}
      {outils}
      {exportCsv && (
        <Button type="button" variant="outline" size="sm" className="ml-auto gap-1.5" onClick={exporter} disabled={triees.length === 0} data-exporter-csv>
          <Download className="h-4 w-4" /> Exporter
        </Button>
      )}
    </div>
  );

  const pastilles = filtres && filtres.length > 0 && (
    <div className="mb-3 flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtres" data-tableau-filtres>
      {filtres.map((f) => {
        const actif = actifs.includes(f.cle);
        return (
          <button key={f.cle} type="button" aria-pressed={actif} onClick={() => basculerFiltre(f.cle)}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              actif ? "border-primary/60 bg-primary/10 font-medium text-primary" : "bg-background text-muted-foreground hover:bg-muted hover:text-foreground",
            )}>
            {f.libelle}
            <span className={cn("tabular-nums", !actif && "text-muted-foreground")}>{comptes[f.cle] ?? 0}</span>
          </button>
        );
      })}
      {actifs.length > 0 && (
        <button type="button" onClick={() => { setActifs([]); setLimite(parPage); }} className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <X className="h-3.5 w-3.5" aria-hidden /> Retirer les filtres
        </button>
      )}
    </div>
  );

  const barreSelection = selection && selection.barre !== false && idsCoches.length > 0 && (
    <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-primary/40 bg-primary/5 px-3 py-2 text-sm" role="region" aria-label="Actions sur la sélection" data-tableau-selection>
      <span className="font-medium" aria-live="polite">{idsCoches.length} sélectionnée{idsCoches.length > 1 ? "s" : ""}</span>
      {selection.actions.map((a) => (
        <Button key={a.libelle} type="button" size="sm" variant={a.danger ? "destructive" : "outline"} onClick={() => lancer(a)}>{a.libelle}</Button>
      ))}
      <Button type="button" size="sm" variant="ghost" className="ml-auto" onClick={vider}>Tout désélectionner</Button>
    </div>
  );
  const caseCocheTout = selection && (
    <input type="checkbox" className="h-4 w-4 cursor-pointer accent-primary align-middle" aria-label={`Tout sélectionner (${filtrees.length} lignes affichées)`}
      checked={caseTout === "toutes"} ref={(el) => { if (el) el.indeterminate = caseTout === "partielle"; }}
      onChange={() => setCoches((s) => basculerTout(s, filtrees))} />
  );
  const caseLigne = (l: LigneTableau) => (
    <input type="checkbox" className="h-4 w-4 cursor-pointer accent-primary align-middle" aria-label={libelleLigne(l)}
      checked={coches.has(l.id)} onChange={() => setCoches((s) => basculerLigne(s, l.id))} />
  );

  if (lignes.length === 0) {
    // <div> (et non <p>) : `vide` peut être un <EtatVide> (blocs) ; même rendu pour un texte.
    return (
      <div className={className} {...dataAttr(rest)}>
        {barre}
        <div className="rounded-lg border border-dashed py-12 text-center text-sm text-muted-foreground">{vide ?? "Aucune ligne pour le moment."}</div>
      </div>
    );
  }

  return (
    <div className={className} onKeyDown={selection ? surTouche : undefined} {...dataAttr(rest)}>
      {barre}
      {pastilles}
      {barreSelection}
      {filtrees.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">
          <p>{q.trim() ? <>Rien ne correspond à « {q} »{actifs.length > 0 && " avec ces filtres"}.</> : "Aucune ligne avec ces filtres."}</p>
          <div className="flex flex-wrap justify-center gap-2">
            {q.trim() && <Button type="button" size="sm" variant="outline" onClick={() => { setQ(""); setLimite(parPage); }}>Effacer la recherche</Button>}
            {actifs.length > 0 && <Button type="button" size="sm" variant="outline" onClick={() => { setActifs([]); setLimite(parPage); }}>Retirer les filtres</Button>}
          </div>
        </div>
      ) : (
        <>
          {/* Téléphone : une carte par ligne (titre = 1re colonne, le reste en paires libellé / valeur). */}
          {mobile === "cartes" && (
            <>
            {selection && (
              <label className="mb-2 flex items-center gap-3 px-3 text-sm text-muted-foreground sm:hidden">
                {caseCocheTout} Tout sélectionner ({filtrees.length})
              </label>
            )}
            <ul className="space-y-2 sm:hidden" data-tableau-cartes>
              {visibles.map((l) => {
                const [premiere, ...autres] = colonnes.filter((c) => !c.masquerMobile);
                const contenu = (
                  <>
                    <div className="font-medium">{l.href ? <Link href={l.href} className="hover:underline">{afficherValeur(premiere, l.cellules[premiere.cle])}</Link> : afficherValeur(premiere, l.cellules[premiere.cle])}</div>
                    <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                      {autres.map((c) => (
                        <React.Fragment key={c.cle}>
                          <dt className="text-muted-foreground">{c.titre}</dt>
                          <dd className="min-w-0 text-right">{afficherValeur(c, l.cellules[c.cle])}</dd>
                        </React.Fragment>
                      ))}
                    </dl>
                  </>
                );
                return (
                  <li key={l.id} className={cn("rounded-lg border bg-card p-3", l.ton && TON_LIGNE[l.ton], selection && "flex items-start gap-3")}>
                    {selection ? <><span className="pt-0.5">{caseLigne(l)}</span><div className="min-w-0 flex-1">{contenu}</div></> : contenu}
                  </li>
                );
              })}
              {avecTotaux && (
                <li className="rounded-lg border bg-muted/50 p-3 text-sm font-semibold">
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                    {colonnes.filter(aUnTotal).map((c) => (
                      <React.Fragment key={c.cle}><dt>Total · {c.titre}</dt><dd className="text-right">{totalDe(c)}</dd></React.Fragment>
                    ))}
                  </dl>
                </li>
              )}
            </ul>
            </>
          )}
          <div className={cn("relative w-full overflow-auto rounded-lg border", mobile === "cartes" && "max-sm:hidden")}>
            <table className="w-full caption-bottom text-sm">
              <thead className="sticky top-0 z-[1] bg-card/95 backdrop-blur [&_tr]:border-b">
                <tr>
                  {selection && <th scope="col" className={cn("h-10 w-10", pad)}>{caseCocheTout}</th>}
                  {colonnes.map((c) => {
                    const actif = triAffiche?.cle === c.cle;
                    const Icone = actif ? (triAffiche!.sens === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
                    return (
                      <th key={c.cle} scope="col" aria-sort={actif ? (triAffiche!.sens === "asc" ? "ascending" : "descending") : undefined}
                        className={cn("h-10 whitespace-nowrap font-medium text-muted-foreground", pad, aligne(c), c.secondaire && "hidden md:table-cell", c.largeur)}>
                        {c.triable === false ? c.titre : (
                          <button type="button" onClick={() => basculerTri(c.cle)} className={cn("inline-flex items-center gap-1 rounded hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", actif && "text-foreground", aligne(c) === "text-right" && "flex-row-reverse")}>
                            {c.titre}<Icone className={cn("h-3.5 w-3.5", !actif && "opacity-40")} aria-hidden />
                          </button>
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="[&_tr:last-child]:border-0">
                {visibles.map((l) => (
                  <tr key={l.id}
                    className={cn("border-b transition-colors hover:bg-muted/50", l.href && "cursor-pointer", l.ton && TON_LIGNE[l.ton])}
                    onClick={l.href ? (e) => { if (!(e.target as HTMLElement).closest("a,button,input,select,textarea,label")) ouvrir(l); } : undefined}
                    data-ligne={l.id}>
                    {selection && <td className={cn("w-10 align-middle", pad)}>{caseLigne(l)}</td>}
                    {colonnes.map((c, i) => (
                      <td key={c.cle} className={cn("align-middle", pad, aligne(c), c.type && ALIGN_DROITE.has(c.type) && "whitespace-nowrap tabular-nums", c.secondaire && "hidden md:table-cell")}>
                        {i === 0 && l.href ? <Link href={l.href} className="font-medium hover:underline">{afficherValeur(c, l.cellules[c.cle])}</Link> : afficherValeur(c, l.cellules[c.cle])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              {avecTotaux && (
                <tfoot className="border-t bg-muted/40 font-semibold">
                  <tr>
                    {selection && <td className={pad} />}
                    {colonnes.map((c, i) => (
                      <td key={c.cle} className={cn(pad, aligne(c), "tabular-nums", c.secondaire && "hidden md:table-cell")}>
                        {aUnTotal(c) && i > 0 ? totalDe(c) : i === 0 ? (aUnTotal(c) ? totalDe(c) : `Total (${filtrees.length})`) : null}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          {triees.length > limite && (
            <div className="mt-3 flex justify-center">
              <Button type="button" variant="outline" size="sm" onClick={() => setLimite((n) => n + parPage)}>
                Afficher plus ({triees.length - limite} de plus)
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

const TON_LIGNE = {
  success: "bg-success-doux/60",
  warning: "bg-warning-doux/60",
  destructive: "bg-destructive-doux/60",
  attenue: "opacity-60",
} as const;

function dataAttr(rest: { "data-tableau"?: string }) {
  return rest["data-tableau"] ? { "data-tableau": rest["data-tableau"] } : {};
}

export type { Cellule as CelluleTableau };
