/**
 * Révision humaine de l'historique (lot H3) — accès à la base. Tout passe par l'organisation EXPLICITE (prismaPourOrg) :
 * un document d'une autre organisation est introuvable (RLS + garde Prisma), même avec son identifiant.
 *
 *   - décision par document : Valider (pièces et observations VALIDE, avec qui et quand), Rejeter, Marquer à revoir
 *     (rouvre un document décidé) ; correction en ligne de l'en-tête, des lignes et des observations (trace : `origine`) ;
 *   - validation en lot des documents sans alerte (ni alerte, ni confiance basse, ni version douteuse) ;
 *   - versions d'une même soumission (quasi-doublons) : l'ancienne version ne compte pas ;
 *   - suppression d'un document, d'un lot (depot.ts) ou de TOUT l'historique, fichiers stockés compris ;
 *   - `donneesValidees` : LE point d'entrée de H4 (postes, repères, proposition d'estimateur).
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { journal } from "@/lib/journal";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { etatFonction } from "@/lib/acces/garde";
import { stockage, prefixeOrganisation } from "@/lib/storage";
import { prefixeLot, recalculerLot } from "./depot";
import { TYPE_JOB_EXTRACTION } from "./extraction";
import { effacerValeursAcceptees, marquerSourcesSupprimees, signalerDocuments } from "./suivi";
import type { Alerte } from "./controles";
import {
  MAX_VALIDATION_LOT, alertesApresCorrection, alertesDe, conditionFiltres, dateJour, estSansAlerte, quasiDoublonOuvert, quasiDoublons,
  unitesDe, type Correction, type Filtres,
} from "./revision";

export class RevisionRefusee extends Error {
  constructor(message: string, readonly statut = 400) {
    super(message);
    this.name = "RevisionRefusee";
  }
}

const db = (orgId: string) => prismaPourOrg(prisma, orgId);
const dec = (n: number | null) => (n === null ? null : new Prisma.Decimal(n));
const num = (d: Prisma.Decimal | null) => (d === null ? null : Number(d));
const json = (v: unknown) => (v === null || v === undefined ? Prisma.JsonNull : (v as Prisma.InputJsonValue));

async function documentDe(orgId: string, documentId: string) {
  const doc = await db(orgId).documentHistorique.findUnique({ where: { id: documentId, organizationId: orgId }, select: { id: true, importId: true, statut: true, updatedAt: true, nom: true } });
  if (!doc) throw new RevisionRefusee("Document introuvable.", 404);
  return doc;
}

/** Lot à réviser ↔ terminé selon qu'il lui reste des documents à décider. */
async function majStatutLot(orgId: string, importId: string): Promise<void> {
  const d = db(orgId);
  const lot = await d.importHistorique.findUnique({ where: { id: importId, organizationId: orgId }, select: { statut: true } });
  if (!lot || !["A_REVISER", "TERMINE"].includes(lot.statut)) return;
  const reste = await d.documentHistorique.count({ where: { organizationId: orgId, importId, statut: { in: ["A_REVISER", "LU", "EN_ANALYSE"] } } });
  const statut = reste > 0 ? "A_REVISER" : "TERMINE";
  if (statut !== lot.statut) await d.importHistorique.update({ where: { id: importId, organizationId: orgId }, data: { statut } });
}

// ─── Décisions ──────────────────────────────────────────────────────────────

export type Decision = "VALIDE" | "REJETE" | "A_REVOIR";

/**
 * Valider : le document et TOUTES ses pièces et observations passent VALIDE, avec qui et quand (données retenues pour
 * l'estimateur). Rejeter : rien ne compte. À revoir : le document revient « à réviser », marqué, avec une note ; c'est
 * aussi ainsi qu'on rouvre un document validé ou rejeté pour le corriger.
 */
export async function deciderDocument(orgId: string, userId: string, documentId: string, decision: Decision, note: string | null = null): Promise<void> {
  const doc = await documentDe(orgId, documentId);
  if (!["A_REVISER", "VALIDE", "REJETE"].includes(doc.statut)) throw new RevisionRefusee("Ce document n'a rien à réviser (pas encore extrait, échec, ignoré ou doublon).", 409);
  const maintenant = new Date();
  const d = db(orgId);
  const statutPieces = decision === "A_REVOIR" ? "A_REVISER" : decision;
  const valide = decision === "VALIDE" ? { valideParId: userId, valideLe: maintenant } : { valideParId: null, valideLe: null };
  await d.$transaction([
    d.documentHistorique.update({
      where: { id: documentId, organizationId: orgId },
      data: {
        statut: decision === "A_REVOIR" ? "A_REVISER" : decision, revuParId: userId, revuLe: maintenant,
        aRevoir: decision === "A_REVOIR", noteRevision: decision === "A_REVOIR" ? (note?.trim().slice(0, 500) || null) : null,
      },
    }),
    d.pieceHistorique.updateMany({ where: { organizationId: orgId, documentId }, data: { statut: statutPieces, ...valide } }),
    d.observationHistorique.updateMany({ where: { organizationId: orgId, documentId }, data: { statut: statutPieces, ...valide } }),
  ]);
  // Lot H5 : un document VALIDÉ qui est rejeté ou rouvert → les valeurs acceptées qui en viennent sont « à revoir ».
  if (doc.statut === "VALIDE" && decision !== "VALIDE") await signalerDocuments(orgId, [documentId], decision === "REJETE" ? "rejete" : "rouvert", maintenant);
  await majStatutLot(orgId, doc.importId);
}

/** Documents de l'organisation candidats à la validation en lot (filtres de la file, sauf l'état : toujours « à réviser »). */
export async function documentsSansAlerte(orgId: string, filtres: Pick<Filtres, "type" | "lot">): Promise<string[]> {
  const d = db(orgId);
  const docs = await d.documentHistorique.findMany({
    where: { ...conditionFiltres(orgId, { etat: "a_traiter", type: filtres.type, lot: filtres.lot, alertes: "sans", confiance: null }), aRevoir: false, versionDeId: null },
    select: { id: true, statut: true, nbAlertes: true, confiance: true, aRevoir: true, versionDeId: true, _count: { select: { pieces: true } } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: MAX_VALIDATION_LOT,
  });
  if (docs.length === 0) return [];
  const { groupes, versionDe } = await groupesVersions(orgId);
  return docs
    .filter((x) => estSansAlerte({ ...x, nbPieces: x._count.pieces }, quasiDoublonOuvert(x.id, groupes.get(x.id), versionDe)))
    .map((x) => x.id);
}

/** « Valider les N documents sans alerte » : même effet que Valider, document par document, en une transaction. */
export async function validerSansAlerte(orgId: string, userId: string, filtres: Pick<Filtres, "type" | "lot">): Promise<number> {
  const ids = await documentsSansAlerte(orgId, filtres);
  if (ids.length === 0) return 0;
  const d = db(orgId);
  const maintenant = new Date();
  const lots = await d.documentHistorique.findMany({ where: { organizationId: orgId, id: { in: ids } }, select: { importId: true }, distinct: ["importId"] });
  await d.$transaction([
    // Garde : seulement s'ils sont encore à réviser et sans alerte (rien n'a changé entre la liste et l'écriture).
    d.documentHistorique.updateMany({ where: { organizationId: orgId, id: { in: ids }, statut: "A_REVISER", nbAlertes: 0, aRevoir: false }, data: { statut: "VALIDE", revuParId: userId, revuLe: maintenant } }),
    d.pieceHistorique.updateMany({ where: { organizationId: orgId, documentId: { in: ids }, document: { statut: "VALIDE" } }, data: { statut: "VALIDE", valideParId: userId, valideLe: maintenant } }),
    d.observationHistorique.updateMany({ where: { organizationId: orgId, documentId: { in: ids }, document: { statut: "VALIDE" } }, data: { statut: "VALIDE", valideParId: userId, valideLe: maintenant } }),
  ]);
  for (const l of lots) await majStatutLot(orgId, l.importId);
  return ids.length;
}

// ─── Correction en ligne ─────────────────────────────────────────────────────

/**
 * Enregistre les corrections d'un document « à réviser » : en-têtes, lignes (modifiées, ajoutées, retirées) et
 * observations. La première correction garde l'en-tête extrait dans `origine` ; une ligne garde toujours sa valeur
 * extraite (`origine`). Les contrôles des totaux sont refaits en code et le nombre d'alertes du document est mis à jour.
 */
export async function corrigerDocument(orgId: string, userId: string, c: Correction, maintenant = new Date()): Promise<{ nbAlertes: number }> {
  const doc = await documentDe(orgId, c.documentId);
  if (doc.statut !== "A_REVISER") throw new RevisionRefusee("Document déjà décidé : marquez-le « à revoir » pour le corriger.", 409);
  if (doc.updatedAt.toISOString() !== c.version) throw new RevisionRefusee("Ce document a été modifié entre-temps (autre onglet ou autre personne) : rechargez la page.", 409);
  const d = db(orgId);
  const pieces = await d.pieceHistorique.findMany({
    where: { organizationId: orgId, documentId: doc.id },
    select: {
      id: true, alertes: true, origine: true, typeDocument: true, date: true, numero: true, ville: true, region: true, typeSoumission: true, categorie: true,
      sousTotal: true, tps: true, tvq: true, total: true, acompte: true, issue: true, fournisseur: true,
      lignes: { select: { id: true, confiance: true, quantite: true, prixUnitaire: true, montant: true, description: true, uniteBrute: true, nature: true, categorie: true, groupe: true, heures: true, taux: true } },
    },
  });
  const parId = new Map(pieces.map((p) => [p.id, p]));
  for (const p of c.pieces) if (!parId.has(p.id)) throw new RevisionRefusee("Pièce introuvable dans ce document.", 404);
  const obsIds = new Set((await d.observationHistorique.findMany({ where: { organizationId: orgId, documentId: doc.id }, select: { id: true } })).map((o) => o.id));
  for (const o of c.observations) if (!obsIds.has(o.id)) throw new RevisionRefusee("Observation introuvable dans ce document.", 404);

  let nbAlertes = 0;
  const corrigees = new Set(c.pieces.map((p) => p.id));
  for (const p of pieces) if (!corrigees.has(p.id)) nbAlertes += alertesDe(p.alertes).length;

  await d.$transaction(async (tx) => {
    for (const pc of c.pieces) {
      const avant = parId.get(pc.id)!;
      const lignesAvant = new Map(avant.lignes.map((l) => [l.id, l]));
      for (const l of pc.lignes) if (l.id && !lignesAvant.has(l.id)) throw new RevisionRefusee("Ligne introuvable dans cette pièce.", 404);
      // Confiance : une ligne retouchée par un humain n'est plus « peu lisible ».
      const confiances = pc.lignes.map((l) => {
        if (!l.id) return 1;
        const a = lignesAvant.get(l.id)!;
        const touchee = a.description !== l.description || num(a.quantite) !== l.quantite || num(a.prixUnitaire) !== l.prixUnitaire || num(a.montant) !== l.montant
          || (a.uniteBrute ?? null) !== l.unite || a.nature !== l.nature || (a.categorie ?? null) !== l.categorie;
        return touchee ? 1 : a.confiance;
      });
      const alertes: Alerte[] = alertesApresCorrection(alertesDe(avant.alertes), pc, pc.lignes.map((l, i) => ({ ...l, confiance: confiances[i] })), maintenant);
      nbAlertes += alertes.length;
      const garder = new Set(pc.lignes.filter((l) => l.id).map((l) => l.id!));
      await tx.ligneHistorique.deleteMany({ where: { organizationId: orgId, pieceId: pc.id, id: { notIn: [...garder] } } });
      for (const [i, l] of pc.lignes.entries()) {
        const data = {
          ordre: i, description: l.description, quantite: dec(l.quantite), ...unitesDe(l.unite), prixUnitaire: dec(l.prixUnitaire), montant: dec(l.montant),
          nature: l.nature, categorie: l.categorie, groupe: l.groupe, heures: dec(l.heures), taux: dec(l.taux), confiance: confiances[i],
        };
        if (l.id) await tx.ligneHistorique.update({ where: { id: l.id, organizationId: orgId }, data });
        else await tx.ligneHistorique.create({ data: { ...data, organizationId: orgId, pieceId: pc.id, origine: Prisma.JsonNull } });
      }
      // Trace : l'en-tête tel qu'extrait, gardé une seule fois (à la première correction).
      const origine = avant.origine ?? {
        typeDocument: avant.typeDocument, date: avant.date?.toISOString().slice(0, 10) ?? null, numero: avant.numero, ville: avant.ville, region: avant.region,
        typeSoumission: avant.typeSoumission, categorie: avant.categorie, sousTotal: num(avant.sousTotal), tps: num(avant.tps), tvq: num(avant.tvq),
        total: num(avant.total), acompte: num(avant.acompte), issue: avant.issue, fournisseur: avant.fournisseur,
      };
      await tx.pieceHistorique.update({
        where: { id: pc.id, organizationId: orgId },
        data: {
          typeDocument: pc.typeDocument, date: dateJour(pc.date), numero: pc.numero, ville: pc.ville, region: pc.region, typeSoumission: pc.typeSoumission,
          categorie: pc.categorie, sousTotal: dec(pc.sousTotal), tps: dec(pc.tps), tvq: dec(pc.tvq), total: dec(pc.total), acompte: dec(pc.acompte),
          issue: pc.issue, fournisseur: pc.fournisseur, alertes: alertes.length ? (alertes as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
          // Corrigée à la main : la relance IA ne l'écrasera plus (extraction.ts, relancerDocument).
          source: "MANUEL", origine: json(origine), corrigeParId: userId, corrigeLe: maintenant,
        },
      });
    }
    for (const o of c.observations) {
      await tx.observationHistorique.update({
        where: { id: o.id, organizationId: orgId },
        data: { tache: o.tache, quantite: dec(o.quantite), unite: o.unite, heuresPersonne: dec(o.heuresPersonne), date: dateJour(o.date) },
      });
    }
    const types = c.pieces.map((p) => p.typeDocument).filter((t) => t !== "INCONNU");
    await tx.documentHistorique.update({
      where: { id: doc.id, organizationId: orgId },
      data: { nbAlertes, ...(types.length ? { typeDetecte: types[0] } : {}) },
    });
  });
  // Lot H5 : valeurs acceptées tirées de ce document → « à revoir » (normalement déjà signalées à la réouverture).
  await signalerDocuments(orgId, [doc.id], "corrige", maintenant);
  return { nbAlertes };
}

// ─── Versions d'une même soumission ──────────────────────────────────────────

/** Groupes de quasi-doublons de l'organisation (soumissions à réviser ou validées) et versions déjà réglées. */
export async function groupesVersions(orgId: string) {
  const pieces = await db(orgId).pieceHistorique.findMany({
    where: { organizationId: orgId, typeDocument: "SOUMISSION", document: { statut: { in: ["A_REVISER", "VALIDE"] } } },
    select: { documentId: true, typeDocument: true, numero: true, date: true, total: true, ville: true, document: { select: { versionDeId: true } } },
    take: 20_000,
  });
  const groupes = quasiDoublons(pieces.map((p) => ({ ...p, total: num(p.total) })));
  const versionDe = new Map(pieces.map((p) => [p.documentId, p.document.versionDeId]));
  return { groupes, versionDe };
}

/**
 * « Ce document est une ancienne version de… » : il reste visible mais ne compte plus dans les données validées.
 * `versionDeId` null = il compte de nouveau. Les deux documents doivent appartenir à l'organisation.
 */
export async function marquerVersion(orgId: string, documentId: string, versionDeId: string | null): Promise<void> {
  await documentDe(orgId, documentId);
  if (versionDeId) {
    if (versionDeId === documentId) throw new RevisionRefusee("Un document ne peut pas être une version de lui-même.");
    const autre = await db(orgId).documentHistorique.findUnique({ where: { id: versionDeId, organizationId: orgId }, select: { versionDeId: true } });
    if (!autre) throw new RevisionRefusee("Document introuvable.", 404);
    if (autre.versionDeId === documentId) throw new RevisionRefusee("L'autre document est déjà marqué comme ancienne version de celui-ci.", 409);
  }
  await db(orgId).documentHistorique.update({ where: { id: documentId, organizationId: orgId }, data: { versionDeId } });
  if (versionDeId) await signalerDocuments(orgId, [documentId], "version");
}

// ─── Suppression ─────────────────────────────────────────────────────────────

/** Supprime un document : son original au stockage, puis son extraction (pièces, lignes, observations : cascade). */
export async function supprimerDocument(orgId: string, documentId: string): Promise<void> {
  const d = db(orgId);
  const doc = await d.documentHistorique.findUnique({ where: { id: documentId, organizationId: orgId }, select: { id: true, importId: true, statut: true, cleStockage: true } });
  if (!doc) throw new RevisionRefusee("Document introuvable.", 404);
  if (doc.statut === "EN_ANALYSE") throw new RevisionRefusee("Document en cours d'analyse : attendez la fin ou la pause avant de le supprimer.", 409);
  // Lot H5 : signalé AVANT l'effacement (la provenance cite encore le document), « historique supprimé » après.
  await signalerDocuments(orgId, [documentId], "supprime");
  if (doc.cleStockage) await stockage(orgId).delete(doc.cleStockage);
  await d.$transaction([
    d.documentHistorique.updateMany({ where: { organizationId: orgId, doublonDeId: documentId }, data: { doublonDeId: null } }),
    d.documentHistorique.updateMany({ where: { organizationId: orgId, versionDeId: documentId }, data: { versionDeId: null } }),
    d.documentHistorique.delete({ where: { id: documentId, organizationId: orgId } }),
  ]);
  await marquerSourcesSupprimees(orgId);
  await recalculerLot(orgId, doc.importId).catch((e) => journal.warn("[historique] compteurs du lot", e));
  await majStatutLot(orgId, doc.importId);
}

/**
 * Supprime TOUT l'historique de l'organisation : originaux au stockage (dossier de chaque lot), lots, documents,
 * extractions, postes, propositions non acceptées. Les valeurs DÉJÀ acceptées au catalogue (ou à revoir) appartiennent
 * à l'entreprise : par défaut elles restent, leur provenance devient « historique supprimé ». Avec `effacerValeurs`
 * (case à cocher, lot H5), elles sont AUSSI effacées du catalogue avec leur provenance (suivi.ts). Les enveloppes
 * consommées ne sont pas rendues. Refusé si une analyse est en cours ; les analyses en attente sont annulées.
 */
export async function supprimerToutHistorique(orgId: string, opts: { effacerValeurs?: boolean } = {}): Promise<{ lots: number; documents: number; valeursEffacees: number }> {
  const d = db(orgId);
  if (await d.importHistorique.count({ where: { organizationId: orgId, statut: "EN_ANALYSE" } })) {
    throw new RevisionRefusee("Une analyse est en cours : attendez la fin ou la pause avant de tout supprimer.", 409);
  }
  const valeursEffacees = opts.effacerValeurs ? await effacerValeursAcceptees(orgId) : 0;
  const lots = await d.importHistorique.findMany({ where: { organizationId: orgId }, select: { id: true } });
  const documents = await d.documentHistorique.count({ where: { organizationId: orgId } });
  await d.scheduledJob.updateMany({ where: { organizationId: orgId, type: TYPE_JOB_EXTRACTION, status: "PENDING" }, data: { status: "CANCELLED" } });
  const st = stockage(orgId);
  for (const l of lots) await st.deletePrefix(prefixeOrganisation(orgId) + prefixeLot(l.id));
  // Originaux rangés ailleurs que dans le dossier de leur lot (ne devrait pas arriver) : effacés un par un.
  const restes = await d.documentHistorique.findMany({ where: { organizationId: orgId, cleStockage: { not: null } }, select: { cleStockage: true } });
  for (const r of restes) await st.delete(r.cleStockage!).catch(() => false);
  await d.$transaction([
    d.importHistorique.deleteMany({ where: { organizationId: orgId } }),
    d.observationHistorique.deleteMany({ where: { organizationId: orgId } }),
    d.posteHistorique.deleteMany({ where: { organizationId: orgId } }),
    d.propositionHistorique.deleteMany({ where: { organizationId: orgId, statut: { notIn: ["ACCEPTEE", "A_REVOIR"] } } }),
    d.propositionEstimateur.deleteMany({ where: { organizationId: orgId, propositions: { none: {} } } }),
    d.provenanceHistorique.updateMany({ where: { organizationId: orgId }, data: { sourceSupprimee: true } }),
  ]);
  return { lots: lots.length, documents, valeursEffacees };
}

// ─── Lecture ─────────────────────────────────────────────────────────────────

/** L'organisation a-t-elle de l'historique ? (lecture seule après la fin de l'abonnement : seulement s'il y a des données) */
export async function aDesDonneesHistorique(orgId: string): Promise<boolean> {
  return (await db(orgId).importHistorique.count({ where: { organizationId: orgId } })) > 0;
}

/** Compteurs de la file de révision (organisation entière ou un lot). */
export async function compteursRevision(orgId: string, lot: string | null = null) {
  const d = db(orgId);
  const base = { organizationId: orgId, ...(lot ? { importId: lot } : {}) };
  const [parStatut, aRevoir, avecAlertes, basse] = await Promise.all([
    d.documentHistorique.groupBy({ by: ["statut"], where: { ...base, statut: { in: ["A_REVISER", "VALIDE", "REJETE"] } }, _count: true }),
    d.documentHistorique.count({ where: { ...base, statut: "A_REVISER", aRevoir: true } }),
    d.documentHistorique.count({ where: { ...base, statut: "A_REVISER", nbAlertes: { gt: 0 } } }),
    d.documentHistorique.count({ where: conditionFiltres(orgId, { etat: "a_traiter", type: null, alertes: null, confiance: "basse", lot }) }),
  ]);
  const n = (s: string) => parStatut.find((x) => x.statut === s)?._count ?? 0;
  return { aReviser: n("A_REVISER"), valides: n("VALIDE"), rejetes: n("REJETE"), aRevoir, avecAlertes, confianceBasse: basse };
}

/** Identifiants de la file filtrée, dans l'ordre de révision (navigation précédent / suivant). */
export async function idsFile(orgId: string, f: Filtres, take = 5000): Promise<string[]> {
  const docs = await db(orgId).documentHistorique.findMany({ where: conditionFiltres(orgId, f), select: { id: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take });
  return docs.map((x) => x.id);
}

/**
 * DONNÉES VALIDÉES — point d'entrée de H4 (postes, repères, proposition d'estimateur). Seulement : pièces VALIDE
 * (avec qui et quand) de documents VALIDE qui ne sont pas l'ancienne version d'un autre document. Une seule
 * organisation, toujours.
 */
export async function donneesValidees(orgId: string, opts: { depuis?: Date; types?: ("SOUMISSION" | "FACTURE_FOURNISSEUR" | "RAPPORT" | "LISTE_PRIX")[] } = {}) {
  const d = db(orgId);
  const document = { statut: "VALIDE" as const, versionDeId: null };
  const [pieces, observations] = await Promise.all([
    d.pieceHistorique.findMany({
      where: {
        organizationId: orgId, statut: "VALIDE", document,
        ...(opts.types ? { typeDocument: { in: opts.types } } : {}),
        ...(opts.depuis ? { date: { gte: opts.depuis } } : {}),
      },
      orderBy: [{ date: "asc" }, { id: "asc" }],
      include: { lignes: { orderBy: { ordre: "asc" } }, document: { select: { id: true, nom: true, importId: true } } },
    }),
    d.observationHistorique.findMany({
      where: { organizationId: orgId, statut: "VALIDE", document, ...(opts.depuis ? { date: { gte: opts.depuis } } : {}) },
      orderBy: [{ date: "asc" }, { id: "asc" }],
    }),
  ]);
  return { pieces, observations };
}

/** Lignes de l'export CSV des données validées (anciennes versions comprises, signalées). */
export async function donneesExport(orgId: string) {
  const d = db(orgId);
  const where = { organizationId: orgId, statut: "VALIDE" as const, document: { statut: "VALIDE" as const } };
  const [pieces, observations] = await Promise.all([
    d.pieceHistorique.findMany({
      where, orderBy: [{ date: "asc" }, { id: "asc" }],
      include: { lignes: { orderBy: { ordre: "asc" } }, document: { select: { nom: true, chemin: true, versionDeId: true, import: { select: { nom: true } } } } },
    }),
    d.observationHistorique.findMany({ where, orderBy: [{ date: "asc" }, { id: "asc" }], include: { document: { select: { nom: true, chemin: true, import: { select: { nom: true } } } } } }),
  ]);
  const ids = [...new Set([...pieces.map((p) => p.valideParId), ...observations.map((o) => o.valideParId)].filter((x): x is string => !!x))];
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } }) : [];
  const qui = new Map(users.map((u) => [u.id, u.name || u.email]));
  return { pieces, observations, qui };
}

/** « permis » : révision et corrections ; « lecture » : fonction retirée, données visibles seulement (décision 4). */
export async function modeHistorique(orgId: string): Promise<"permis" | "lecture"> {
  return (await etatFonction("import_historique", orgId)) === "permis" ? "permis" : "lecture";
}
