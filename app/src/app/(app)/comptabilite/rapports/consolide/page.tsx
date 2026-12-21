import Link from "next/link";
import { requireRole } from "@/lib/session";
import { rolesPour } from "@/lib/securite/permissions";
import { formatCAD } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  bilanConsolide,
  comptesPourMarquage,
  ConsolidationRefusee,
  organisationsConsolidables,
  organisationsPermises,
  resultatsConsolides,
  type OrgConsolidable,
  type Section,
} from "@/lib/accounting/consolidation";
import { ComptabiliteNav } from "../../comptabilite-nav";
import { resolvePeriod } from "../period-form";
import { MarquageIntercompagnie } from "./marquage";

/** Étape 7 T7.12 (R10) — états consolidés de plusieurs organisations (lecture comptable dans chacune). */
export default async function ConsolidePage({ searchParams }: { searchParams: { vue?: string; from?: string; to?: string; orgs?: string | string[] } }) {
  const user = await requireRole(...rolesPour("comptabilite.lecture", "lire"));
  const vue = searchParams.vue === "resultats" ? "resultats" : "bilan";
  const { from, to, fromStr, toStr } = resolvePeriod(searchParams);
  const demandees = ([] as string[]).concat(searchParams.orgs ?? []).flatMap((s) => s.split(",")).filter(Boolean);
  const toutes = await organisationsConsolidables(user.id);

  let orgs: OrgConsolidable[] = [];
  let refus: string | null = null;
  try {
    orgs = await organisationsPermises(user.id, demandees);
  } catch (e) {
    if (!(e instanceof ConsolidationRefusee)) throw e;
    refus = toutes.length < 2 ? "La consolidation demande au moins deux entreprises où vous avez accès à la comptabilité." : e.message;
  }

  return (
    <div>
      <PageHeader title="États consolidés" description={vue === "bilan" ? `Bilan consolidé au ${toStr}` : `Résultats consolidés du ${fromStr} au ${toStr}`} />
      <ComptabiliteNav />
      <p className="mb-4 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
        Outil de travail, pas des états financiers officiels : addition ligne à ligne des entreprises et élimination des comptes
        marqués « intercompagnie ». La méthode (une participation dans une SENC n&apos;est pas forcément consolidée ligne à ligne)
        est à valider avec votre comptable.
      </p>

      <form method="get" action="/comptabilite/rapports/consolide" className="mb-6 flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">Rapport</label>
          <select name="vue" defaultValue={vue} className="h-9 rounded-md border border-input bg-background px-2 text-sm">
            <option value="bilan">Bilan</option>
            <option value="resultats">État des résultats</option>
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">Du (résultats)</label>
          <input type="date" name="from" defaultValue={fromStr} className="h-9 rounded-md border border-input bg-background px-2 text-sm" />
        </div>
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">Au</label>
          <input type="date" name="to" defaultValue={toStr} className="h-9 rounded-md border border-input bg-background px-2 text-sm" />
        </div>
        {toutes.length > 0 && (
          <fieldset className="flex flex-wrap gap-3 text-sm">
            {toutes.map((o) => (
              <label key={o.id} className="flex items-center gap-1">
                <input type="checkbox" name="orgs" value={o.id} defaultChecked={orgs.length ? orgs.some((x) => x.id === o.id) : true} />
                {o.nom}
              </label>
            ))}
          </fieldset>
        )}
        <Button type="submit" variant="outline" size="sm">Appliquer</Button>
      </form>

      {refus ? (
        <Card><CardContent className="pt-6 text-sm text-muted-foreground">{refus} <Link className="underline" href="/comptabilite/rapports">Retour aux rapports</Link></CardContent></Card>
      ) : vue === "bilan" ? (
        <BilanVue orgs={orgs} dateTo={to} />
      ) : (
        <ResultatsVue orgs={orgs} dateFrom={from} dateTo={to} />
      )}

      {!refus && (
        <Card className="mt-6">
          <CardContent className="space-y-4 pt-6">
            <h3 className="font-semibold">Comptes intercompagnies</h3>
            <p className="text-sm text-muted-foreground">
              Comptes dont le solde est éliminé à la consolidation (à recevoir/à payer entre les entreprises, ventes/achats entre elles,
              participation/capital). Marquage réservé au droit d&apos;écriture comptable dans l&apos;entreprise.
            </p>
            <div className="grid gap-6 lg:grid-cols-2">
              {await Promise.all(orgs.map(async (o) => (
                <MarquageIntercompagnie key={o.id} organizationId={o.id} nom={o.nom} ecriture={o.ecriture} comptes={await comptesPourMarquage(o.id)} />
              )))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

const n = (v: unknown) => formatCAD(Number(v));

function Tableau({ titre, s, orgs, totalLabel }: { titre: string; s: Section; orgs: OrgConsolidable[]; totalLabel: string }) {
  return (
    <div className="overflow-x-auto">
      <h3 className="mb-1 font-semibold">{titre}</h3>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-xs text-muted-foreground">
            <th className="py-1 text-left font-normal">Compte</th>
            {orgs.map((o) => <th key={o.id} className="py-1 text-right font-normal">{o.nom}</th>)}
            <th className="py-1 text-right font-normal">Éliminations</th>
            <th className="py-1 text-right font-normal">Consolidé</th>
          </tr>
        </thead>
        <tbody>
          {s.lignes.map((l) => (
            <tr key={l.numero} className="border-b border-border/40">
              <td className="py-0.5 text-muted-foreground">{l.numero} · {l.nom}{l.intercompagnie && <Badge variant="outline" className="ml-2 text-xs">interco</Badge>}</td>
              {l.parOrg.map((v, i) => <td key={i} className="py-0.5 text-right tabular-nums">{n(v)}</td>)}
              <td className="py-0.5 text-right tabular-nums">{l.elimination.isZero() ? "" : n(l.elimination)}</td>
              <td className="py-0.5 text-right font-medium tabular-nums">{n(l.consolide)}</td>
            </tr>
          ))}
          <tr className="font-medium">
            <td className="pt-1">{totalLabel}</td>
            {s.totalParOrg.map((v, i) => <td key={i} className="pt-1 text-right tabular-nums">{n(v)}</td>)}
            <td className="pt-1 text-right tabular-nums">{n(s.totalElimination)}</td>
            <td className="pt-1 text-right tabular-nums">{n(s.totalConsolide)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

async function BilanVue({ orgs, dateTo }: { orgs: OrgConsolidable[]; dateTo: Date }) {
  const b = await bilanConsolide(orgs, { dateTo });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {b.equilibre
          ? <Badge variant="default">Équilibré : Actif = Passif + Capitaux</Badge>
          : <Badge variant="destructive">Déséquilibre : écart {n(b.ecart)}</Badge>}
        {!b.ecartElimination.isZero() && <Badge variant="destructive">Soldes intercompagnies non concordants : écart {n(b.ecartElimination)}</Badge>}
        {orgs.map((o, i) => !b.equilibreParOrg[i] && <Badge key={o.id} variant="destructive">Bilan de {o.nom} déséquilibré</Badge>)}
      </div>
      <Card><CardContent className="pt-6"><Tableau titre="ACTIF" s={b.actif} orgs={orgs} totalLabel="Total de l'actif" /></CardContent></Card>
      <Card>
        <CardContent className="space-y-4 pt-6">
          <Tableau titre="PASSIF" s={b.passif} orgs={orgs} totalLabel="Total du passif" />
          <Tableau titre="CAPITAUX PROPRES" s={b.capitaux} orgs={orgs} totalLabel="Capitaux (comptes)" />
          <table className="w-full text-sm">
            <tbody>
              <tr>
                <td className="text-muted-foreground">Résultat de l&apos;exercice</td>
                {b.resultatParOrg.map((v, i) => <td key={i} className="text-right tabular-nums">{n(v)}</td>)}
                <td className="text-right tabular-nums">{b.resultatElimination.isZero() ? "" : n(b.resultatElimination)}</td>
                <td className="text-right font-medium tabular-nums">{n(b.resultatNet)}</td>
              </tr>
            </tbody>
          </table>
          <div className="flex justify-between border-t-2 pt-2 font-bold">
            <span>Total passif + capitaux (consolidé)</span>
            <span className="tabular-nums">{n(b.totalPassifEtCapitaux)}</span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

async function ResultatsVue({ orgs, dateFrom, dateTo }: { orgs: OrgConsolidable[]; dateFrom: Date; dateTo: Date }) {
  const r = await resultatsConsolides(orgs, { dateFrom, dateTo });
  return (
    <div className="space-y-4">
      {!r.ecartElimination.isZero() && (
        <Badge variant="destructive">Ventes et achats intercompagnies non concordants : écart {n(r.ecartElimination)}</Badge>
      )}
      <Card>
        <CardContent className="space-y-4 pt-6">
          <Tableau titre="PRODUITS" s={r.produits} orgs={orgs} totalLabel="Total des produits" />
          <Tableau titre="CHARGES" s={r.charges} orgs={orgs} totalLabel="Total des charges" />
          <div className="flex justify-between border-t-2 pt-2 font-bold">
            <span>Résultat net consolidé</span>
            <span className="tabular-nums">{n(r.resultatNet)}</span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
