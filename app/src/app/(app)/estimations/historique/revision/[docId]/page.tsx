import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { requireRole } from "@/lib/session";
import { alertesDe, champsCorriges, chaineFiltres, jourDe, parserFiltres } from "@/lib/historique/revision";
import { groupesVersions, idsFile, modeHistorique } from "@/lib/historique/revision-donnees";
import { EditeurRevision } from "../editeur";
import type { DocumentUI } from "../types";

export const dynamic = "force-dynamic";

const n = (d: unknown) => (d === null || d === undefined ? null : Number(d));

function apercuDe(mime: string | null, nom: string): DocumentUI["apercu"] {
  if (mime === "application/pdf") return "pdf";
  if (mime === "image/jpeg" || mime === "image/png") return "image";
  if (/\.(docx|xlsx|xls|ods|csv)$/i.test(nom)) return "office";
  return "aucun";
}

/** Révision d'un document : original à gauche, extraction modifiable à droite, décision, navigation dans la file. */
export default async function RevisionDocumentPage({ params, searchParams }: { params: { docId: string }; searchParams: Record<string, string | string[] | undefined> }) {
  await requireRole("ADMIN", "OFFICE");
  const orgId = await getOrgId();
  const db = prismaPourOrg(prisma, orgId);
  const doc = await db.documentHistorique.findUnique({
    where: { id: params.docId, organizationId: orgId },
    include: {
      import: { select: { id: true, nom: true } },
      pieces: { orderBy: { createdAt: "asc" }, include: { lignes: { orderBy: { ordre: "asc" } } } },
      observations: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!doc) notFound();
  const filtres = parserFiltres(searchParams);
  const [mode, ids, { groupes, versionDe }] = await Promise.all([modeHistorique(orgId), idsFile(orgId, filtres), groupesVersions(orgId)]);
  const autres = [...(groupes.get(doc.id) ?? [])];
  const [versions, noms] = await Promise.all([
    autres.length
      ? db.documentHistorique.findMany({ where: { organizationId: orgId, id: { in: autres } }, select: { id: true, nom: true, pieces: { select: { date: true, total: true }, take: 1 } } })
      : Promise.resolve([]),
    prisma.user.findMany({
      where: { id: { in: [doc.revuParId, ...doc.pieces.map((p) => p.valideParId)].filter((x): x is string => !!x) } },
      select: { id: true, name: true, email: true },
    }),
  ]);
  const qui = new Map(noms.map((u) => [u.id, u.name || u.email]));
  const i = ids.indexOf(doc.id);
  // Document hors de la file filtrée (déjà décidé) : la navigation reprend au premier document de la file.
  const navigation = {
    precedent: i > 0 ? ids[i - 1] : null,
    suivant: i >= 0 ? ids[i + 1] ?? null : ids.find((x) => x !== doc.id) ?? null,
    position: i >= 0 ? i + 1 : null,
    total: ids.length,
    requete: chaineFiltres(filtres),
  };
  const ui: DocumentUI = {
    id: doc.id, nom: doc.nom, chemin: doc.chemin, statut: doc.statut, typeDetecte: doc.typeDetecte, confiance: doc.confiance, nbAlertes: doc.nbAlertes,
    aRevoir: doc.aRevoir, noteRevision: doc.noteRevision, versionDeId: doc.versionDeId, version: doc.updatedAt.toISOString(),
    revuPar: doc.revuParId ? qui.get(doc.revuParId) ?? null : null, revuLe: doc.revuLe?.toISOString() ?? null, modele: doc.modele,
    lot: doc.import, apercu: doc.cleStockage ? apercuDe(doc.mime, doc.nom) : "aucun",
    pieces: doc.pieces.map((p) => ({
      id: p.id, typeDocument: p.typeDocument, source: p.source, statut: p.statut, date: jourDe(p.date), numero: p.numero, ville: p.ville, region: p.region,
      typeSoumission: p.typeSoumission, categorie: p.categorie, sousTotal: n(p.sousTotal), tps: n(p.tps), tvq: n(p.tvq), total: n(p.total), acompte: n(p.acompte),
      issue: p.issue, fournisseur: p.fournisseur, groupe: p.groupe, alertes: alertesDe(p.alertes),
      validePar: p.valideParId ? qui.get(p.valideParId) ?? null : null, valideLe: p.valideLe?.toISOString() ?? null, corrigeLe: p.corrigeLe?.toISOString() ?? null,
      lignes: p.lignes.map((l) => {
        const v = { description: l.description, quantite: n(l.quantite), uniteBrute: l.uniteBrute, prixUnitaire: n(l.prixUnitaire), montant: n(l.montant) };
        return {
          id: l.id, description: l.description, quantite: v.quantite, unite: l.uniteBrute, uniteNormalisee: l.unite, prixUnitaire: v.prixUnitaire, montant: v.montant,
          nature: l.nature, categorie: l.categorie, groupe: l.groupe, heures: n(l.heures), taux: n(l.taux), confiance: l.confiance,
          corriges: champsCorriges(l.origine, v), origine: l.origine && typeof l.origine === "object" ? (l.origine as Record<string, unknown>) : null,
        };
      }),
    })),
    observations: doc.observations.map((o) => ({ id: o.id, tache: o.tache, quantite: n(o.quantite), unite: o.unite, heuresPersonne: n(o.heuresPersonne), date: jourDe(o.date) })),
    versions: versions.map((v) => ({ id: v.id, nom: v.nom, date: jourDe(v.pieces[0]?.date ?? null), total: n(v.pieces[0]?.total ?? null), versionDeId: versionDe.get(v.id) ?? null })),
  };
  return (
    <div className="space-y-3">
      <nav className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        <Link href="/estimations/historique" className="hover:underline">Historique</Link>
        <span>›</span>
        <Link href={`/estimations/historique/revision${navigation.requete}`} className="hover:underline">File de révision</Link>
        <span>›</span>
        <Link href={`/estimations/historique/${doc.import.id}`} className="hover:underline">{doc.import.nom}</Link>
      </nav>
      <EditeurRevision key={`${doc.id}:${ui.version}`} doc={ui} navigation={navigation} lectureSeule={mode === "lecture"} />
    </div>
  );
}
