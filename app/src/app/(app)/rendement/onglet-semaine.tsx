import Link from "next/link";
import { ArrowDown, ArrowRight, ArrowUp, ChevronLeft, ChevronRight } from "lucide-react";
import { canEditFinance, requireUser } from "@/lib/session";
import { getOrgId } from "@/lib/organisation/contexte";
import { journal } from "@/lib/journal";
import { cn } from "@/lib/utils";
import { LONGUEUR_MAX_CORRECTION, lireDecalage, lireSemaine, type LigneSemaine, type SemaineRendement, type UniteIndicateur } from "@/lib/rendement/semaine";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Encadre } from "@/components/ui/encadre";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CelluleCible, CorrectionSemaine } from "./semaine-edition";

type Params = Record<string, string | string[] | undefined>;

const SUFFIXE: Record<UniteIndicateur, string> = { nombre: "", minutes: "min", pct: "%", argent: "$", jours: "j", semaines: "sem." };

const premier = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Adresse d'une autre semaine : garde la période choisie (?p=) de la page. */
function versSemaine(searchParams: Params, decalage: number): string {
  const q = new URLSearchParams();
  const p = premier(searchParams.p);
  if (p) q.set("p", p);
  q.set("onglet", "semaine");
  q.set("s", String(decalage));
  return `/rendement?${q.toString()}`;
}

function Tendance({ l }: { l: LigneSemaine }) {
  if (!l.tendance) return <span className="text-muted-foreground">—</span>;
  const monte = (l.semaine.valeur ?? 0) > (l.moyenne.valeur ?? 0);
  const Fleche = l.tendance === "pareil" ? ArrowRight : monte ? ArrowUp : ArrowDown;
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap", l.tendance === "mieux" ? "text-success" : l.tendance === "moins bien" ? "text-destructive" : "text-muted-foreground")}>
      <Fleche className="h-3.5 w-3.5" aria-hidden />
      {l.tendance}
    </span>
  );
}

function Bloc({ titre, description, lignes, admin, bientot }: { titre: string; description: string; lignes: LigneSemaine[]; admin: boolean; bientot?: string[] | null }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{titre}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="min-w-[12rem]">Indicateur</TableHead>
              <TableHead className="text-right">Cette semaine</TableHead>
              <TableHead className="text-right">Moyenne 4 sem.</TableHead>
              <TableHead>Cible</TableHead>
              <TableHead>Tendance</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lignes.map((l) => (
              <TableRow key={l.cle}>
                <TableCell>
                  <span className="cursor-help underline decoration-dotted underline-offset-4" title={l.definition}>{l.libelle}</span>
                  {l.instantane ? <span className="ml-1 text-xs text-muted-foreground">(aujourd&apos;hui)</span> : null}
                </TableCell>
                <TableCell className="text-right">
                  <span className={cn("font-medium tabular-nums", l.atteinte === true && "text-success", l.atteinte === false && "text-destructive")}>{l.semaine.texte}</span>
                  {l.semaine.detail ? <div className="text-xs text-muted-foreground">{l.semaine.detail}</div> : null}
                </TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">
                  {l.instantane || l.semaineSeulement ? <span className="text-xs">s. o.</span> : l.moyenne.texte}
                </TableCell>
                <TableCell>
                  <CelluleCible cle={l.cle} libelle={l.libelle} texte={l.cible.texte} valeur={l.cible.valeur} depart={l.cible.depart} admin={admin} suffixe={SUFFIXE[l.unite]} />
                </TableCell>
                <TableCell>
                  <Tendance l={l} />
                </TableCell>
              </TableRow>
            ))}
            {(bientot ?? []).map((b) => (
              <TableRow key={b}>
                <TableCell>{b}</TableCell>
                <TableCell className="text-right text-muted-foreground" colSpan={4}>
                  bientôt (suivi des projets en cours)
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

/**
 * L7-05 — Onglet « Semaine » de /rendement : tableau de bord hebdomadaire du propriétaire. Semaine dans l'adresse
 * (`?onglet=semaine&s=<décalage>`, 0 = en cours, -1 = semaine précédente complète par défaut). Blocs Leads, Vente et Argent
 * (rôles finance, comme canEditFinance) ; cibles et « La correction de la semaine » modifiables par un admin.
 */
export async function OngletSemaine({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const user = await requireUser();
  const orgId = await getOrgId();
  const decalage = lireDecalage(searchParams.s);
  const finance = canEditFinance(user.role);
  const admin = user.role === "SUPERADMIN" || user.role === "ADMIN";

  let d: SemaineRendement;
  try {
    d = await lireSemaine(orgId, { decalage, avecArgent: finance });
  } catch (e) {
    journal.error("[rendement] lecture de l'onglet Semaine", e);
    return (
      <Encadre ton="destructive" titre="Lecture impossible">
        Les chiffres de la semaine n&apos;ont pas pu être lus. Réessayez dans un moment ; l&apos;erreur est notée dans le journal.
      </Encadre>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link
            href={versSemaine(searchParams, d.semaine.decalage - 1)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-md border hover:bg-muted"
            aria-label="Semaine précédente"
          >
            <ChevronLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-[12rem] text-center">
            <div className="font-semibold">{d.semaine.libelle}</div>
            <div className="text-xs text-muted-foreground">
              lundi au dimanche · {d.semaine.cle}
              {d.semaine.enCours ? " · semaine en cours, pas finie" : ""}
            </div>
          </div>
          {d.semaine.decalage < 0 ? (
            <Link
              href={versSemaine(searchParams, d.semaine.decalage + 1)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-md border hover:bg-muted"
              aria-label="Semaine suivante"
            >
              <ChevronRight className="h-4 w-4" />
            </Link>
          ) : (
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-md border text-muted-foreground opacity-50" aria-hidden>
              <ChevronRight className="h-4 w-4" />
            </span>
          )}
        </div>
        <p className="text-xs text-muted-foreground">Moyenne de : {d.precedentes.map((p) => p.libelle.replace("Semaine du ", "")).join(", ")}</p>
      </div>

      <Bloc titre="Leads" description="Ce qui est arrivé cette semaine : leads, rapidité du premier appel, rendez-vous." lignes={d.blocs.leads} admin={admin} />
      <Bloc titre="Vente" description="Soumissions envoyées et signées cette semaine (montants hors taxes)." lignes={d.blocs.vente} admin={admin} />
      {d.blocs.argent ? (
        <Bloc titre="Argent" description="Coût d'un contrat, carnet de commandes et comptes clients." lignes={d.blocs.argent} admin={admin} bientot={d.bientot} />
      ) : null}

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">La correction de la semaine</CardTitle>
          <CardDescription>Une phrase : ce qu&apos;on change, gardée avec cette semaine.</CardDescription>
        </CardHeader>
        <CardContent>
          <CorrectionSemaine key={d.semaine.cle} semaine={d.semaine.cle} libelleSemaine={d.semaine.libelle} texte={d.correction} admin={admin} longueurMax={LONGUEUR_MAX_CORRECTION} />
        </CardContent>
      </Card>

      <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
        {d.notes.map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>
    </div>
  );
}
