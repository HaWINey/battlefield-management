import { requireFinance } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { Button } from "@/components/ui/button";
import { ListeCherchable } from "@/components/ui/liste-cherchable";
import { RAPPORTS, lireOptions, rapportGrandLivre } from "@/lib/accounting/rapports-detail";
import { CourbeSolde } from "../../graphiques";
import { CarteGraphique, PageRapport } from "../page-rapport";

type Db = Parameters<typeof rapportGrandLivre>[0];

/** Grand livre d'un compte : solde d'ouverture, mouvements de la période (lien vers l'écriture), évolution du solde. */
export default async function GrandLivrePage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  await requireFinance();
  const def = RAPPORTS["grand-livre"];
  const o = lireOptions(searchParams);
  const db = prismaPourOrg(prisma, await getOrgId());
  const comptes = await db.account.findMany({ orderBy: { numero: "asc" }, select: { id: true, numero: true, nom: true } });
  const t = await rapportGrandLivre(db as unknown as Db, o);
  const choix = (
    <form method="get" action="/comptabilite/rapports/grand-livre" className="mb-3 flex flex-wrap items-end gap-3 print:hidden">
      <input type="hidden" name="periode" value={o.periode} />
      {o.periode === "perso" && <><input type="hidden" name="du" value={o.du} /><input type="hidden" name="au" value={o.au} /></>}
      <div className="space-y-1">
        <label className="text-xs text-muted-foreground">Compte</label>
        <ListeCherchable name="compte" defaultValue={o.compte} className="w-80" vide="Choisir un compte…" options={comptes.map((c) => ({ valeur: c.id, libelle: `${c.numero} · ${c.nom}` }))} />
      </div>
      <Button type="submit" variant="outline" size="sm">Afficher</Button>
    </form>
  );
  const graphiques = t.points.length > 1 ? <CarteGraphique titre="Évolution du solde"><CourbeSolde points={t.points} /></CarteGraphique> : undefined;
  return <PageRapport def={def} o={o} t={t} avant={choix} graphiques={graphiques} />;
}
