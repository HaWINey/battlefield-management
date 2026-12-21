import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, Copy, FileCheck2, Files, Sparkles } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { requireRole } from "@/lib/session";
import { recalculerLot } from "@/lib/historique/depot";
import type { Devis } from "@/lib/historique/devis";
import { PAGES_MAX_SANS_CHOIX } from "@/lib/historique/constantes";
import { PageHeader } from "@/components/page-header";
import { formatDateQuebec } from "@/lib/utils";
import { TableauDonnees } from "@/components/ui/tableau-donnees";
import { DepotHistorique } from "./depot";
import { BoutonLancer, BoutonRelancer, BoutonReprendre, BoutonSupprimer, RafraichirPendantAnalyse } from "./boutons";
import { TYPE_JOB_EXTRACTION } from "@/lib/historique/extraction";
import { COULEUR_DOC, STATUT_DOC, STATUT_LOT, TYPE_DOC } from "../libelles";
import { modeHistorique } from "@/lib/historique/revision-donnees";
import { BoutonSupprimerDocument } from "../revision/boutons";

const EN_REVISION = ["A_REVISER", "VALIDE", "REJETE"];

export const dynamic = "force-dynamic";

const usd = (n: number) => `${n.toLocaleString("fr-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $ US`;

/** Suivi d'un lot d'historique : dépôt, statuts par fichier, devis du coût estimé avant l'analyse IA. */
export default async function LotHistoriquePage({ params }: { params: { id: string } }) {
  await requireRole("ADMIN", "OFFICE");
  const orgId = await getOrgId();
  const db = prismaPourOrg(prisma, orgId);
  const lot = await db.importHistorique.findUnique({ where: { id: params.id, organizationId: orgId } });
  if (!lot) notFound();
  const [devis, documents] = await Promise.all([
    // Lot ouvert : devis recalculé (enveloppes du moment) ; lancé : devis figé au lancement.
    lot.statut === "OUVERT" || !lot.devis ? recalculerLot(orgId, lot.id) : Promise.resolve(lot.devis as unknown as Devis),
    db.documentHistorique.findMany({
      where: { organizationId: orgId, importId: lot.id },
      orderBy: { createdAt: "desc" },
      take: 500,
      select: { id: true, nom: true, chemin: true, statut: true, raison: true, typeDetecte: true, lecture: true, pages: true, pagesSansTexte: true, modele: true, coutUsd: true, _count: { select: { pieces: true } } },
    }),
  ]);
  const lecture = (await modeHistorique(orgId)) === "lecture";
  const ouvert = lot.statut === "OUVERT";
  const enCours = ["EN_ATTENTE", "EN_ANALYSE"].includes(lot.statut);
  // Suivi de l'analyse IA : progression, coût réel, documents en erreur (raison + relance), job actif.
  const [parStatut, jobActif, enErreur] = await Promise.all([
    db.documentHistorique.groupBy({ by: ["statut"], where: { organizationId: orgId, importId: lot.id }, _count: true }),
    enCours ? db.scheduledJob.findFirst({ where: { organizationId: orgId, type: TYPE_JOB_EXTRACTION, status: { in: ["PENDING", "RUNNING"] }, payload: { path: ["importId"], equals: lot.id } }, select: { id: true } }) : Promise.resolve(null),
    db.documentHistorique.findMany({ where: { organizationId: orgId, importId: lot.id, statut: "ECHEC" }, orderBy: { updatedAt: "desc" }, take: 100, select: { id: true, nom: true, raison: true, lecture: true } }),
  ]);
  const compte = (s: string) => parStatut.find((x) => x.statut === s)?._count ?? 0;
  const aTraiter = compte("LU") + compte("EN_ANALYSE");
  const traites = compte("A_REVISER") + compte("VALIDE") + compte("REJETE") + compte("IGNORE") + compte("ECHEC");
  const progression = traites + aTraiter > 0 ? Math.round((traites / (traites + aTraiter)) * 100) : 0;
  const coutReel = Number(lot.coutReelUsd);
  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Historique et calibration"
        title={lot.nom}
        description={`${STATUT_LOT[lot.statut]}${lot.lanceLe ? ` · lancé le ${formatDateQuebec(lot.lanceLe)}` : ""}`}
        stats={[
          { label: "Fichiers", valeur: devis.fichiers, icone: <Files /> },
          { label: "Lus en code (sans IA)", valeur: devis.enCode, icone: <FileCheck2 />, positif: devis.enCode > 0 },
          { label: "Doublons exacts", valeur: devis.doublons, icone: <Copy /> },
          { label: "Refusés / échecs", valeur: devis.refuses + devis.echecs, icone: <AlertTriangle />, alerte: devis.refuses + devis.echecs > 0 },
        ]}
      >
        <Link href="/estimations/historique" className="rounded-md border px-3 py-2 text-sm hover:bg-muted">Tous les lots</Link>
        {traites > 0 && <Link href={`/estimations/historique/revision?etat=tous&lot=${lot.id}`} className="rounded-md border px-3 py-2 text-sm hover:bg-muted">Réviser ce lot</Link>}
        <BoutonSupprimer importId={lot.id} />
      </PageHeader>

      {ouvert && !lecture && <DepotHistorique importId={lot.id} />}

      {!ouvert && (
        <section data-suivi-historique className="space-y-2 rounded-lg border bg-card p-3 text-sm">
          <RafraichirPendantAnalyse actif={enCours && !!jobActif} />
          <h2 className="flex items-center gap-2 font-semibold"><Sparkles className="size-4" /> Analyse par l&apos;IA</h2>
          <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={progression} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full bg-primary transition-all" style={{ width: `${progression}%` }} />
          </div>
          <p>
            {traites} document(s) traité(s) sur {traites + aTraiter} ({progression} %) : {compte("A_REVISER")} à réviser, {compte("IGNORE")} hors sujet, {compte("ECHEC")} en échec.
            {" "}Coût réel : <strong>{usd(coutReel)}</strong>{devis.coutEstimeUsd ? <> (devis : {usd(devis.coutEstimeUsd)})</> : null}.
          </p>
          {lot.statut === "EN_PAUSE" && (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-warning-bord bg-warning-doux p-2 text-xs text-warning">
              <span className="flex-1">En pause : {lot.raisonPause ?? "enveloppe atteinte"}</span>
              {!lecture && <BoutonReprendre importId={lot.id} />}
            </div>
          )}
          {enCours && !jobActif && aTraiter > 0 && !lecture && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span className="flex-1">L&apos;analyse ne tourne plus (fonction retirée ou erreur répétée).</span>
              <BoutonReprendre importId={lot.id} />
            </div>
          )}
          {enCours && jobActif && <p className="text-xs text-muted-foreground">Un document à la fois ; la page se met à jour toute seule. Vous pouvez la fermer : l&apos;analyse continue et un courriel part quand le lot est prêt à réviser.</p>}
          {enErreur.length > 0 && (
            <div className="space-y-1">
              <h3 className="text-xs font-semibold text-destructive">Documents en erreur</h3>
              <ul className="divide-y rounded-md border text-xs">
                {enErreur.map((d) => (
                  <li key={d.id} className="flex items-start gap-2 p-2" data-document-erreur>
                    <span className="min-w-0 flex-1"><span className="font-medium">{d.nom}</span><span className="block text-muted-foreground">{d.raison}</span></span>
                    {d.lecture && !lecture && <BoutonRelancer documentId={d.id} />}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      <section data-devis-historique className="space-y-2 rounded-lg border bg-card p-3 text-sm">
        <h2 className="font-semibold">Devis de l&apos;analyse</h2>
        <p>
          {devis.aAnalyser} document(s) à analyser par l&apos;IA, environ <strong>{devis.pagesIa} page(s)</strong> ({devis.pagesTexte} en texte, {devis.pagesVision} numérisée(s)),
          environ <strong>{usd(devis.coutEstimeUsd)}</strong> d&apos;IA.
          {devis.pagesRestantes !== null && <> {devis.pagesRestantes} page(s) restante(s) dans votre enveloppe</>}
          {devis.budgetRestantUsd !== null && <>, {usd(devis.budgetRestantUsd)} d&apos;IA restants</>}.
        </p>
        <p className="text-xs text-muted-foreground">
          Par type (classement sans IA) : {Object.entries(devis.parType).filter(([, n]) => n > 0).map(([t, n]) => `${TYPE_DOC[t as keyof typeof TYPE_DOC]} ${n}`).join(" · ") || "aucun"}.
          Les tableurs aux colonnes reconnues sont lus entièrement en code et ne coûtent rien. Estimation à revérifier après le premier lot.
        </p>
        {devis.aChoisir > 0 && <p className="text-xs text-warning">{devis.aChoisir} document(s) de plus de {PAGES_MAX_SANS_CHOIX} pages : seules les {PAGES_MAX_SANS_CHOIX} premières pages sont comptées ; vous choisirez les pages à analyser.</p>}
        {devis.depasse && <p className="text-xs text-destructive">L&apos;analyse dépasserait votre enveloppe d&apos;import : demandez une recharge ou retirez des fichiers.</p>}
        {ouvert && !lecture ? (
          <BoutonLancer importId={lot.id} desactive={devis.fichiers === 0 || devis.depasse} />
        ) : null}
      </section>

      <div>
        <TableauDonnees
          data-tableau="documents-historique"
          exportCsv="documents-historique"
          recherche={documents.length > 15}
          vide="Aucun fichier pour l'instant."
          colonnes={[
            { cle: "fichier", titre: "Fichier" },
            { cle: "type", titre: "Type" },
            { cle: "statut", titre: "Statut" },
            { cle: "pages", titre: "Pages", type: "nombre", total: "somme" },
            { cle: "detail", titre: "Détail", secondaire: true },
            { cle: "cout", titre: "Coût IA", type: "nombre", suffixe: "$ US", total: "somme", secondaire: true },
            { cle: "actions", titre: "", triable: false, cherchable: false, csv: false, align: "droite" },
          ]}
          lignes={documents.map((d) => {
            const detail = d.raison ?? (d._count.pieces ? `${d._count.pieces} pièce(s) extraite(s)` : "");
            return {
              id: d.id,
              cellules: {
                fichier: {
                  v: d.nom,
                  aff: (
                    <>
                      {EN_REVISION.includes(d.statut) ? <Link href={`/estimations/historique/revision/${d.id}?etat=tous&lot=${lot.id}`} className="break-words font-medium hover:underline">{d.nom}</Link> : <span className="break-words font-medium">{d.nom}</span>}
                      {d.chemin && d.chemin !== d.nom && <span className="block text-xs text-muted-foreground">{d.chemin}</span>}
                    </>
                  ),
                },
                type: TYPE_DOC[d.typeDetecte],
                // data-statut : repère des tests (autrefois sur la ligne).
                statut: { v: STATUT_DOC[d.statut], aff: <span className={COULEUR_DOC[d.statut] ?? ""} data-statut={d.statut}>{STATUT_DOC[d.statut]}</span> },
                pages: d.pages === null ? null : {
                  v: d.pages,
                  aff: <>{d.pages}{d.pagesSansTexte ? <span className="text-xs text-muted-foreground"> ({d.pagesSansTexte} num.)</span> : null}</>,
                },
                detail: detail ? { v: detail, aff: <span className="text-xs text-muted-foreground">{detail}</span> } : null,
                cout: d.coutUsd ? { v: Number(d.coutUsd), aff: <span className="text-xs text-muted-foreground" title={d.modele ?? undefined}>{usd(Number(d.coutUsd))}</span> } : null,
                actions: {
                  v: null,
                  aff: (
                    <span className="inline-flex items-center gap-1">
                      {!ouvert && !lecture && d.lecture && ["ECHEC", "IGNORE", "A_REVISER"].includes(d.statut) && d.modele && <BoutonRelancer documentId={d.id} />}
                      {d.statut !== "EN_ANALYSE" && <BoutonSupprimerDocument documentId={d.id} nom={d.nom} />}
                    </span>
                  ),
                },
              },
            };
          })}
        />
        {devis.fichiers > documents.length && <p className="p-2 text-xs text-muted-foreground">Les {documents.length} plus récents sur {devis.fichiers}.</p>}
      </div>
    </div>
  );
}
