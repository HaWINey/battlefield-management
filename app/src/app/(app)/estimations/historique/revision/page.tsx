import Link from "next/link";
import { AlertTriangle, CheckCircle2, ClipboardCheck, Gauge, RotateCcw } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { requireRole } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { cn } from "@/lib/utils";
import { ETATS, LIBELLE_ETAT, SEUIL_CONFIANCE_BASSE, TYPES_PIECE, chaineFiltres, conditionFiltres, parserFiltres, type Filtres } from "@/lib/historique/revision";
import { compteursRevision, documentsSansAlerte, modeHistorique } from "@/lib/historique/revision-donnees";
import { STATUT_DOC, TYPE_DOC } from "../libelles";
import { BoutonSupprimerDocument, BoutonValiderSansAlerte } from "./boutons";

export const dynamic = "force-dynamic";

const PAR_PAGE = 100;

function Pastille({ href, actif, children }: { href: string; actif: boolean; children: React.ReactNode }) {
  return (
    <Link href={href} aria-current={actif ? "page" : undefined}
      className={cn("inline-flex h-8 items-center rounded-full border px-3 text-xs", actif ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted")}>
      {children}
    </Link>
  );
}

/** File de révision de l'historique : filtres (état, type, alertes, confiance, lot), compteurs, validation en lot. */
export default async function FileRevisionPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  await requireRole("ADMIN", "OFFICE");
  const orgId = await getOrgId();
  const db = prismaPourOrg(prisma, orgId);
  const f = parserFiltres(searchParams);
  const page = Math.max(1, Number(Array.isArray(searchParams.page) ? searchParams.page[0] : searchParams.page) || 1);
  const ou = conditionFiltres(orgId, f);
  const [mode, c, total, docs, lots, eligibles] = await Promise.all([
    modeHistorique(orgId),
    compteursRevision(orgId, f.lot),
    db.documentHistorique.count({ where: ou }),
    db.documentHistorique.findMany({
      where: ou, orderBy: [{ createdAt: "asc" }, { id: "asc" }], skip: (page - 1) * PAR_PAGE, take: PAR_PAGE,
      select: { id: true, nom: true, chemin: true, statut: true, typeDetecte: true, confiance: true, nbAlertes: true, aRevoir: true, versionDeId: true, import: { select: { nom: true } }, _count: { select: { pieces: true } } },
    }),
    db.importHistorique.findMany({ where: { organizationId: orgId }, orderBy: { createdAt: "desc" }, select: { id: true, nom: true }, take: 200 }),
    documentsSansAlerte(orgId, { type: f.type, lot: f.lot }).then((x) => x.length),
  ]);
  const lien = (changements: Partial<Filtres>) => `/estimations/historique/revision${chaineFiltres(f, changements)}`;
  const requete = chaineFiltres(f);
  const nbPages = Math.max(1, Math.ceil(total / PAR_PAGE));
  const compteEtat: Record<(typeof ETATS)[number], number | null> = { a_traiter: c.aReviser, a_revoir: c.aRevoir, valide: c.valides, rejete: c.rejetes, tous: c.aReviser + c.valides + c.rejetes };
  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Historique et calibration"
        title="Révision des documents"
        description="Vérifiez ce qui a été extrait, corrigez au besoin, puis validez : seules les données validées serviront à votre estimateur."
        stats={[
          { label: "À réviser", valeur: c.aReviser, icone: <ClipboardCheck /> },
          { label: "Avec alertes", valeur: c.avecAlertes, icone: <AlertTriangle />, alerte: c.avecAlertes > 0 },
          { label: "Confiance basse", valeur: c.confianceBasse, icone: <Gauge />, alerte: c.confianceBasse > 0 },
          { label: "Validés", valeur: c.valides, icone: <CheckCircle2 />, positif: c.valides > 0 },
        ]}
      >
        <Link href="/estimations/historique" className="rounded-md border px-3 py-2 text-sm hover:bg-muted">Tous les lots</Link>
        <a href="/api/historique/export?quoi=lignes" className="rounded-md border px-3 py-2 text-sm hover:bg-muted">Exporter (CSV)</a>
      </PageHeader>

      <section className="space-y-2 rounded-lg border bg-card p-3" aria-label="Filtres">
        <div className="flex flex-wrap gap-1.5" data-filtre="etat">
          {ETATS.map((e) => <Pastille key={e} href={lien({ etat: e })} actif={f.etat === e}>{LIBELLE_ETAT[e]}{compteEtat[e] !== null && <span className="ml-1 tabular-nums opacity-80">{compteEtat[e]}</span>}</Pastille>)}
        </div>
        <div className="flex flex-wrap gap-1.5" data-filtre="type">
          <Pastille href={lien({ type: null })} actif={!f.type}>Tous les types</Pastille>
          {TYPES_PIECE.filter((x) => x !== "HORS_SUJET").map((x) => <Pastille key={x} href={lien({ type: x })} actif={f.type === x}>{TYPE_DOC[x]}</Pastille>)}
        </div>
        <div className="flex flex-wrap items-center gap-1.5" data-filtre="qualite">
          <Pastille href={lien({ alertes: f.alertes === "avec" ? null : "avec" })} actif={f.alertes === "avec"}>Avec alertes</Pastille>
          <Pastille href={lien({ alertes: f.alertes === "sans" ? null : "sans" })} actif={f.alertes === "sans"}>Sans alerte</Pastille>
          <Pastille href={lien({ confiance: f.confiance ? null : "basse" })} actif={f.confiance === "basse"}>Confiance basse (&lt; {Math.round(SEUIL_CONFIANCE_BASSE * 100)} %)</Pastille>
          {lots.length > 1 && (
            <form className="ml-auto flex items-center gap-1" action="/estimations/historique/revision">
              {f.etat !== "a_traiter" && <input type="hidden" name="etat" value={f.etat} />}
              {f.type && <input type="hidden" name="type" value={f.type} />}
              {f.alertes && <input type="hidden" name="alertes" value={f.alertes} />}
              {f.confiance && <input type="hidden" name="confiance" value={f.confiance} />}
              <select name="lot" defaultValue={f.lot ?? ""} aria-label="Lot" className="h-8 max-w-[14rem] rounded-md border border-input bg-background px-2 text-xs">
                <option value="">Tous les lots</option>
                {lots.map((l) => <option key={l.id} value={l.id}>{l.nom}</option>)}
              </select>
              <button type="submit" className="h-8 rounded-md border px-2 text-xs hover:bg-muted">Filtrer</button>
            </form>
          )}
        </div>
      </section>

      {mode === "permis" && f.etat === "a_traiter" && (
        <section className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-3 text-sm">
          <p className="min-w-0 flex-1 text-muted-foreground">
            {eligibles > 0
              ? <>{eligibles} document(s) à réviser n&apos;ont aucune alerte (totaux et taxes qui balancent, confiance haute, aucune version douteuse){f.type || f.lot ? " dans ce filtre" : ""}. Vous pouvez les valider d&apos;un coup ; les autres se révisent un par un.</>
              : <>Aucun document sans alerte à valider en lot : révisez-les un par un.</>}
          </p>
          <BoutonValiderSansAlerte n={eligibles} type={f.type} lot={f.lot} />
        </section>
      )}

      <ul className="space-y-2" data-file-revision>
        {docs.map((d) => (
          <li key={d.id} className="flex items-start gap-2 rounded-lg border bg-card p-3" data-document={d.id} data-statut={d.statut}>
            <Link href={`/estimations/historique/revision/${d.id}${requete}`} className="min-w-0 flex-1">
              <span className="block break-words font-medium hover:underline">{d.nom}</span>
              <span className="mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                <span>{TYPE_DOC[d.typeDetecte]}</span>
                <span>{d.aRevoir ? "À revoir" : STATUT_DOC[d.statut]}</span>
                <span>{d._count.pieces} pièce(s)</span>
                {d.confiance !== null && <span className={d.confiance < SEUIL_CONFIANCE_BASSE ? "text-orange-700 dark:text-orange-300" : ""}>confiance {Math.round(d.confiance * 100)} %</span>}
                {d.nbAlertes > 0 && <span className="text-amber-700 dark:text-amber-300">{d.nbAlertes} alerte(s)</span>}
                {d.versionDeId && <span>ancienne version</span>}
                <span className="truncate">{d.import.nom}</span>
              </span>
            </Link>
            <BoutonSupprimerDocument documentId={d.id} nom={d.nom} />
          </li>
        ))}
        {docs.length === 0 && <li className="rounded-lg border bg-card p-6 text-center text-sm text-muted-foreground">Aucun document dans ce filtre.</li>}
      </ul>
      {nbPages > 1 && (
        <nav className="flex items-center justify-center gap-2 text-sm">
          {page > 1 && <Link className="rounded-md border px-3 py-1.5 hover:bg-muted" href={`${lien({})}${requete ? "&" : "?"}page=${page - 1}`}>Précédents</Link>}
          <span className="text-xs text-muted-foreground">Page {page} sur {nbPages}</span>
          {page < nbPages && <Link className="rounded-md border px-3 py-1.5 hover:bg-muted" href={`${lien({})}${requete ? "&" : "?"}page=${page + 1}`}>Suivants</Link>}
        </nav>
      )}
      {mode === "lecture" && <p className="text-xs text-muted-foreground"><RotateCcw className="mr-1 inline size-3" />Lecture seule : vous pouvez consulter, exporter et supprimer vos données, mais plus les réviser.</p>}
    </div>
  );
}
