import Link from "next/link";
import { requireComptabilite } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { TableauDonnees } from "@/components/ui/tableau-donnees";
import { formatCAD, formatDate, formatDateTime } from "@/lib/utils";
import { LIBELLE_CATEGORIE, type CategorieBanque } from "@/lib/banque/cataloguer";
import { responsableCourant } from "@/lib/finances-privees/verrou";
import { ComptabiliteNav } from "../../comptabilite-nav";
import { ImporterAuto } from "../importer-auto";
import { tresorerieEnDirect } from "../tresorerie-actions";

export const dynamic = "force-dynamic";

const GRAVITE = { critique: "destructive", attention: "default", info: "secondary" } as const;

/** Plan 20 phase 2b : trésorerie en direct (soldes lus sur le portail bancaire, prévision 30 jours, alertes). */
export default async function TresoreriePage() {
  await requireComptabilite();
  const r = await tresorerieEnDirect();
  if (!r.ok) return <p className="py-16 text-center text-sm text-muted-foreground">{r.error}</p>;
  const t = r.tresorerie;
  const services = await responsableCourant();
  const critiques = t.alertes.filter((a) => a.gravite === "critique").length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Trésorerie en direct"
        description={`Soldes lus sur la banque au dernier import, sinon le grand livre. Calculé le ${formatDateTime(new Date(r.genereLe))}.`}
        stats={[
          { label: "Liquidités", valeur: t.liquidites, format: "cad", alerte: t.liquidites < 0 },
          { label: "Dettes (carte, marge)", valeur: t.dettes, format: "cad" },
          { label: "Net du mois", valeur: t.mois.net, format: "cad", positif: t.mois.net > 0, alerte: t.mois.net < 0, detail: `${formatCAD(t.mois.entrees)} entrés · ${formatCAD(t.mois.sorties)} sortis` },
          { label: `Dans ${t.prevision.jours} jours`, valeur: t.prevision.fin, format: "cad", alerte: t.prevision.pointBas < 0, detail: `point bas ${formatCAD(t.prevision.pointBas)} le ${formatDate(t.prevision.pointBasLe)}` },
          { label: "Alertes", valeur: t.alertes.length, alerte: critiques > 0 },
        ]}
      />
      <ComptabiliteNav />
      <p className="text-sm"><Link className="underline" href="/comptabilite/banque">← Comptes bancaires</Link></p>
      {services && <ImporterAuto />}

      {t.alertes.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="text-base">Alertes</CardTitle></CardHeader>
          <CardContent>
            <ul className="space-y-2 text-sm">
              {t.alertes.map((a, i) => (
                <li key={i} className="flex items-start gap-2">
                  <Badge variant={GRAVITE[a.gravite]}>{a.gravite}</Badge>
                  <span>{a.message}{a.bankAccountId && <> — <Link className="underline" href={`/comptabilite/banque/${a.bankAccountId}`}>voir</Link></>}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">Comptes</CardTitle></CardHeader>
          <CardContent>
            <TableauDonnees
              data-tableau="tresorerie-comptes"
              exportCsv="tresorerie-comptes"
              dense
              colonnes={[
                { cle: "compte", titre: "Compte" },
                { cle: "banque", titre: "Banque", type: "montant" },
                { cle: "gl", titre: "Grand livre", type: "montant" },
                { cle: "ecart", titre: "Écart", type: "montant" },
              ]}
              lignes={t.comptes.map((c) => ({
                id: c.id,
                href: `/comptabilite/banque/${c.id}`,
                cellules: {
                  compte: {
                    v: c.nom,
                    aff: (
                      <>
                        {c.nom}
                        <div className="text-xs font-normal text-muted-foreground">{c.glNumero} · {c.nature === "PASSIF" ? "dette" : "disponible"}{c.soldeLe ? ` · lu le ${formatDateTime(c.soldeLe)}` : " · jamais lu"}</div>
                      </>
                    ),
                  },
                  banque: c.soldeBanque,
                  gl: c.soldeGL,
                  ecart: c.ecart === null ? null : { v: c.ecart, aff: <span className={c.ecart && Math.abs(c.ecart) >= 1 ? "text-destructive" : ""}>{formatCAD(c.ecart)}</span> },
                },
              }))}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Prévision {t.prevision.jours} jours</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm tabular-nums">
            <div className="flex justify-between"><span>Liquidités aujourd&apos;hui</span><span>{formatCAD(t.prevision.depart)}</span></div>
            <div className="flex justify-between"><span>+ Clients à encaisser (retards inclus)</span><span>{formatCAD(t.prevision.encaissements)}</span></div>
            <div className="flex justify-between"><span>− Fournisseurs à payer (retards inclus)</span><span>{formatCAD(t.prevision.decaissements)}</span></div>
            <div className="flex justify-between border-t pt-1 font-medium"><span>Dans {t.prevision.jours} jours</span><span>{formatCAD(t.prevision.fin)}</span></div>
            <div className={`flex justify-between ${t.prevision.pointBas < 0 ? "text-destructive" : "text-muted-foreground"}`}><span>Point bas</span><span>{formatCAD(t.prevision.pointBas)} le {formatDate(t.prevision.pointBasLe)}</span></div>
            <p className="pt-2 text-xs text-muted-foreground">
              Basé sur les échéances des <Link className="underline" href="/comptabilite/factures">factures clients</Link> et des <Link className="underline" href="/comptabilite/fournisseurs">factures fournisseurs</Link>. Les dépenses récurrentes ne sont pas encore comptées.
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">Sorties du mois par catégorie</CardTitle></CardHeader>
        <CardContent>
          {t.depensesParCategorie.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aucune sortie importée ce mois-ci.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {t.depensesParCategorie.map((d) => {
                const max = t.depensesParCategorie[0].total || 1;
                return (
                  <li key={d.categorie} className="grid grid-cols-[10rem_1fr_7rem] items-center gap-3">
                    <span>{LIBELLE_CATEGORIE[d.categorie as CategorieBanque] ?? d.categorie} <span className="text-xs text-muted-foreground">({d.nombre})</span></span>
                    <span className="h-2 rounded bg-primary/70" style={{ width: `${Math.max(2, (d.total / max) * 100)}%` }} />
                    <span className="text-right tabular-nums">{formatCAD(d.total)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
