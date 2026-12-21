import Link from "next/link";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight } from "lucide-react";
import { cn, formatCAD } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  LISTES, PERIODES, TAILLE_PAGE, lireParams, versRecherche,
  type Colonne, type DefinitionListe, type Ligne, type ParamsListe,
} from "@/lib/accounting/listes";
import { FiltresCompta } from "./filtres-compta";

type Db = Parameters<DefinitionListe["charger"]>[0];

const dateCourte = new Intl.DateTimeFormat("fr-CA", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const entier = new Intl.NumberFormat("fr-CA");

function cellule(c: Colonne, l: Ligne) {
  const v = l.valeurs[c.cle];
  if (c.type === "badge") {
    const b = l.badges?.[c.cle];
    return b ? <Badge variant={b.variant}>{b.label}</Badge> : (v ?? "—");
  }
  if (v === null || v === undefined || v === "") return <span className="text-muted-foreground">—</span>;
  if (c.type === "montant") return formatCAD(Number(v));
  if (c.type === "nombre") return entier.format(Number(v));
  if (c.type === "date") return dateCourte.format(new Date(`${v}T00:00:00Z`));
  return String(v);
}

/**
 * Liste comptable façon QuickBooks (lot 0) : filtres, tri par colonne, pagination côté serveur, ligne de totaux
 * de toute la vue filtrée, colonne d'action et export Excel. Les données viennent de `lib/accounting/listes.ts`.
 */
export async function TableauCompta({
  liste,
  db,
  searchParams,
  basePath,
}: {
  liste: keyof typeof LISTES | string;
  db: Db;
  searchParams: Record<string, string | string[] | undefined>;
  basePath: string;
}) {
  const def = LISTES[liste];
  const p = lireParams(searchParams, def);
  const r = await def.charger(db, p);
  const pages = Math.max(1, Math.ceil(r.total / TAILLE_PAGE));
  const avecAction = r.lignes.some((l) => l.action);
  const avecTotaux = Object.keys(r.totaux).length > 0 && r.total > 0;
  const exportHref = `/api/export/compta/${def.nom}${versRecherche({ ...p, page: 1 }, def)}`;
  const premiereCle = def.colonnes[0]?.cle;

  return (
    <div>
      <FiltresCompta
        recherche={def.recherche}
        statuts={def.statuts}
        periodes={PERIODES}
        avecPeriode={def.periode !== false}
        exportHref={exportHref}
      />
      {r.total === 0 ? (
        <p className="rounded-lg border border-dashed py-12 text-center text-sm text-muted-foreground">
          {p.q || p.statut || p.periode !== "tout" ? "Rien ne correspond aux filtres." : "Aucune ligne pour le moment."}
        </p>
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                {def.colonnes.map((c) => (
                  <TableHead key={c.cle} className={cn(c.secondaire && "hidden md:table-cell", (c.type === "montant" || c.type === "nombre") && "text-right")}>
                    {c.tri ? <EnTeteTri c={c} p={p} def={def} basePath={basePath} /> : c.label}
                  </TableHead>
                ))}
                {avecAction && <TableHead className="text-right"><span className="sr-only">Action</span></TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {r.lignes.map((l) => (
                <TableRow key={l.id}>
                  {def.colonnes.map((c) => (
                    <TableCell
                      key={c.cle}
                      className={cn(
                        c.secondaire && "hidden md:table-cell",
                        (c.type === "montant" || c.type === "nombre") && "text-right tabular-nums",
                        c.cle === premiereCle && "font-medium",
                      )}
                    >
                      {c.lien && l.href ? (
                        <Link href={l.href} className="hover:underline">{cellule(c, l)}</Link>
                      ) : (
                        cellule(c, l)
                      )}
                      {c.cle === premiereCle && l.marque && <span className="ml-1.5" title="Reçu attaché">{l.marque}</span>}
                    </TableCell>
                  ))}
                  {avecAction && (
                    <TableCell className="text-right">
                      {l.action && (
                        <Link href={l.action.href} className="whitespace-nowrap text-sm font-medium text-primary hover:underline">
                          {l.action.label}
                        </Link>
                      )}
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
            {avecTotaux && (
              <TableBody className="border-t-2 bg-muted/40">
                <TableRow className="hover:bg-transparent">
                  {def.colonnes.map((c, i) => (
                    <TableCell
                      key={c.cle}
                      className={cn(c.secondaire && "hidden md:table-cell", c.type === "montant" && "text-right tabular-nums", "font-semibold")}
                    >
                      {i === 0 ? `Total (${entier.format(r.total)})` : c.cle in r.totaux ? formatCAD(r.totaux[c.cle]) : ""}
                    </TableCell>
                  ))}
                  {avecAction && <TableCell />}
                </TableRow>
              </TableBody>
            )}
          </Table>
        </div>
      )}
      {r.total > 0 && (
        <div className="mt-3 flex items-center justify-between text-sm text-muted-foreground">
          <span>
            {entier.format((p.page - 1) * TAILLE_PAGE + 1)}–{entier.format(Math.min(p.page * TAILLE_PAGE, r.total))} sur {entier.format(r.total)}
          </span>
          {pages > 1 && (
            <div className="flex items-center gap-1">
              <LienPage p={p} def={def} basePath={basePath} page={p.page - 1} actif={p.page > 1}><ChevronLeft className="h-4 w-4" /> Précédent</LienPage>
              <span className="px-2">Page {p.page} / {pages}</span>
              <LienPage p={p} def={def} basePath={basePath} page={p.page + 1} actif={p.page < pages}>Suivant <ChevronRight className="h-4 w-4" /></LienPage>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function EnTeteTri({ c, p, def, basePath }: { c: Colonne; p: ParamsListe; def: DefinitionListe; basePath: string }) {
  const actif = p.tri === c.tri;
  const sens = actif ? (p.sens === "asc" ? "desc" : "asc") : c.type === "montant" || c.type === "date" || c.type === "nombre" ? "desc" : "asc";
  return (
    <Link href={`${basePath}${versRecherche(p, def, { tri: c.tri!, sens, page: 1 })}`} scroll={false} className={cn("inline-flex items-center gap-1 hover:text-foreground", actif && "text-foreground")}>
      {c.label}
      {actif && (p.sens === "asc" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
    </Link>
  );
}

function LienPage({ p, def, basePath, page, actif, children }: { p: ParamsListe; def: DefinitionListe; basePath: string; page: number; actif: boolean; children: React.ReactNode }) {
  if (!actif) return <span className="inline-flex items-center gap-1 rounded-md px-2 py-1 opacity-40">{children}</span>;
  return (
    <Link href={`${basePath}${versRecherche(p, def, { page })}`} scroll={false} className="inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-muted hover:text-foreground">
      {children}
    </Link>
  );
}
