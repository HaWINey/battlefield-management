/**
 * « Votre estimateur d'après votre historique » (lot H4) — accès à la base. UNE organisation explicite, toujours
 * (prismaPourOrg + RLS) ; aucune statistique commune à plusieurs entreprises.
 *
 *   - analyserHistorique : regroupe les lignes VALIDÉES en postes (PosteHistorique, LigneHistorique.posteId), passe IA
 *     de fusion des cas ambigus (facultative), puis écrit une NOUVELLE version de PropositionEstimateur avec ses
 *     PropositionHistorique et la validation (recalcul d'anciennes soumissions). Rien n'est écrit au catalogue.
 *   - accepterValeurs / refuserValeurs : seule voie d'écriture au catalogue de l'estimateur (PricingPolicy en nouvelle
 *     version, Material + VendorPrice, WorkTask, Assembly + AssemblyLine), avec une ProvenanceHistorique par valeur.
 *   - reperesEditeur : repères « vos soumissions : 42–55 $/pi² » par assemblage, pour l'éditeur d'estimation.
 */
import { Prisma, type NatureLigneHistorique } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { journal } from "@/lib/journal";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { chargerCatalogue } from "@/lib/estimate/charger";
import type { Catalogue, TypeSoumission } from "@/lib/estimate/types";
import { POLITIQUE_GENERIQUE } from "@/lib/organisation/catalogue-depart";
import { donneesValidees } from "./revision-donnees";
import { SERIE_INDICE_DEFAUT, type IndiceMensuel } from "./inflation";
import { regrouperLignes, type LignePoste, type StatistiquesPoste } from "./postes";
import { fusionnerParIa } from "./fusion-ia";
import { reglerRemplacees, revoirApresAnalyse } from "./suivi";
import { proposerGabarits, type GabaritActuel } from "./gabarits";
import {
  construireProposition, typeDePiece, validerProposition, type ObservationProposition, type PieceProposition, type ValeurProposee,
} from "./estimateur-propose";

export class PropositionRefusee extends Error {
  constructor(message: string, readonly statut = 400) {
    super(message);
    this.name = "PropositionRefusee";
  }
}

const db = (orgId: string) => prismaPourOrg(prisma, orgId);
const num = (d: Prisma.Decimal | null | undefined) => (d === null || d === undefined ? null : Number(d));
const TYPES: TypeSoumission[] = ["EXTERIEUR", "RENOVATION_INTERIEURE"];
const jourUtc = (d: Date) => new Date(d.toISOString().slice(0, 10));

/** Indices de prix de la plateforme (série par défaut). Table de PLATEFORME : aucune organisation. */
export async function indicesPrix(serie = SERIE_INDICE_DEFAUT): Promise<IndiceMensuel[]> {
  const rows = await prisma.indicePrix.findMany({ where: { serie }, orderBy: { mois: "asc" } });
  return rows.map((r) => ({ mois: r.mois.toISOString().slice(0, 7), valeur: Number(r.valeur) }));
}

/** Saisie d'un indice mensuel par la plateforme (script ponctuel ou console). */
export async function enregistrerIndice(mois: string, valeur: number, source: string | null = null, serie = SERIE_INDICE_DEFAUT, saisiParId: string | null = null) {
  if (!/^\d{4}-\d{2}$/.test(mois) || !(valeur > 0)) throw new PropositionRefusee("Indice invalide (mois AAAA-MM, valeur positive).");
  const d = new Date(`${mois}-01T00:00:00Z`);
  return prisma.indicePrix.upsert({ where: { serie_mois: { serie, mois: d } }, create: { serie, mois: d, valeur, source, saisiParId }, update: { valeur, source, saisiParId } });
}

/** Catalogue actuel de l'organisation par type ; sans politique active, la politique générique (catalogue vide). */
export async function chargerBase(orgId: string, maintenant: Date): Promise<Record<TypeSoumission, Catalogue>> {
  const out = {} as Record<TypeSoumission, Catalogue>;
  for (const t of TYPES) {
    try {
      out[t] = await chargerCatalogue(t, maintenant, orgId);
    } catch {
      const autre = t === "EXTERIEUR" ? null : out.EXTERIEUR;
      out[t] = {
        taches: autre?.taches ?? {}, equipements: autre?.equipements ?? {}, materiaux: autre?.materiaux ?? {}, livraisons: {}, sousTraitance: {},
        assemblages: {}, facteurs: autre?.facteurs ?? {}, constantes: autre?.constantes ?? {},
        politique: {
          id: "GENERIQUE", typeSoumission: t, ...POLITIQUE_GENERIQUE, fraisFixesParJour: [], heuresParJour: 8, tailleEquipeMax: 3, fraisFixesAvecMarkup: true, tps: 0.05, tvq: 0.09975,
        },
      };
    }
  }
  return out;
}

type Donnees = Awaited<ReturnType<typeof donneesValidees>>;

/** Données validées → entrées du module pur (nombres, origine des lignes, type de soumission résolu). */
export function entreesDepuisDonnees(d: Donnees): { pieces: PieceProposition[]; lignes: LignePoste[]; observations: ObservationProposition[] } {
  const pieces: PieceProposition[] = [];
  const lignes: LignePoste[] = [];
  for (const p of d.pieces) {
    const origine = p.typeDocument === "SOUMISSION" ? "SOUMISSION" : p.typeDocument === "FACTURE_FOURNISSEUR" ? "FACTURE" : p.typeDocument === "LISTE_PRIX" ? "LISTE" : null;
    const type = typeDePiece(p.typeSoumission, p.lignes.map((l) => l.categorie));
    const ls: LignePoste[] = origine ? p.lignes.map((l) => ({
      id: l.id, documentId: p.documentId, origine, description: l.description, unite: l.unite, nature: l.nature as NatureLigneHistorique,
      categorie: l.categorie ?? p.categorie ?? null, quantite: num(l.quantite), prixUnitaire: num(l.prixUnitaire), montant: num(l.montant),
      heures: num(l.heures), taux: num(l.taux), date: p.date, issue: p.issue, typeSoumission: type, sku: l.sku,
    })) : [];
    lignes.push(...ls);
    pieces.push({
      documentId: p.documentId, nom: p.document.nom, date: p.date, typeDocument: p.typeDocument, typeSoumission: type,
      sousTotal: num(p.sousTotal), total: num(p.total), acompte: num(p.acompte), issue: p.issue, lignes: ls,
    });
  }
  const observations = d.observations.map((o) => ({ id: o.id, documentId: o.documentId, tache: o.tache, quantite: num(o.quantite), unite: o.unite, heuresPersonne: num(o.heuresPersonne), date: o.date }));
  return { pieces, lignes, observations };
}

// ─── Analyse (nouvelle version de proposition) ───────────────────────────────

export interface BilanAnalyse { propositionId: string; version: number; mode: "CONSTRUIRE" | "ADAPTER"; postes: number; valeurs: number; fusionsIa: number; coutIaUsd: number; aRevoir: number }

/**
 * Analyse TOUT l'historique validé de l'organisation : postes, statistiques, proposition d'estimateur (nouvelle version,
 * la précédente devient REMPLACEE) et validation. N'écrit RIEN dans les tables de l'estimateur.
 */
export async function analyserHistorique(orgId: string, userId: string | null, opts: { avecIa?: boolean; maintenant?: Date } = {}): Promise<BilanAnalyse> {
  const maintenant = opts.maintenant ?? new Date();
  const d = db(orgId);
  const donnees = await donneesValidees(orgId);
  const { pieces, lignes, observations } = entreesDepuisDonnees(donnees);
  if (!pieces.length && !observations.length) throw new PropositionRefusee("Aucune donnée validée : révisez et validez d'abord vos documents.", 409);

  let { postes, ambigues, libelles } = regrouperLignes(lignes);
  let fusionsIa = 0, coutIaUsd = 0;
  if (opts.avecIa !== false && ambigues.length) {
    const r = await fusionnerParIa(ambigues, libelles);
    coutIaUsd = r.coutUsd;
    if (r.fusions.length) {
      fusionsIa = r.fusions.length;
      ({ postes, ambigues } = regrouperLignes(lignes, r.fusions));
    }
  }
  const [base, indices] = await Promise.all([chargerBase(orgId, maintenant), indicesPrix()]);
  const entree = { postes, pieces, observations, base, maintenant, indices };
  const prop = construireProposition(entree);
  const validation = validerProposition(entree);
  // Gabarits de soumission (textes habituels, titres d'options, validité, garantie) : lus en code, sans IA, masqués.
  prop.valeurs.push(...(await gabaritsProposes(orgId, donnees, pieces)));
  const statsParCle = new Map(prop.postes.map((p) => [p.cle, p]));

  // Postes : recréés à chaque analyse (clés stables), lignes reliées.
  await d.$transaction(async (tx) => {
    await tx.ligneHistorique.updateMany({ where: { organizationId: orgId, posteId: { not: null } }, data: { posteId: null } });
    await tx.posteHistorique.deleteMany({ where: { organizationId: orgId } });
    for (const p of postes) {
      const r = statsParCle.get(p.cle);
      const poste = await tx.posteHistorique.create({
        data: {
          organizationId: orgId, cle: p.cle, libelle: p.libelle.slice(0, 200), unite: p.unite, nature: p.nature, categorie: p.categorie,
          assemblyCode: r?.lien?.type === "Assembly" ? r.lien.code : null, materialCode: r?.lien?.type === "Material" ? r.lien.code : null,
          nbSources: new Set(p.lignes.map((l) => l.documentId)).size,
          statistiques: { ...(r?.stats ?? {}), ecartEstimateurPct: r?.ecartEstimateurPct ?? null, lien: r?.lien ?? null } as unknown as Prisma.InputJsonValue,
        },
      });
      await tx.ligneHistorique.updateMany({ where: { organizationId: orgId, id: { in: p.lignes.map((l) => l.id) } }, data: { posteId: poste.id } });
    }
  }, { timeout: 60_000 });

  const derniere = await d.propositionEstimateur.findFirst({ where: { organizationId: orgId }, orderBy: { version: "desc" }, select: { version: true } });
  const version = (derniere?.version ?? 0) + 1;
  const dates = pieces.map((p) => p.date).filter((x): x is Date => !!x).sort((a, b) => a.getTime() - b.getTime());
  const cree = await d.$transaction(async (tx) => {
    await tx.propositionEstimateur.updateMany({ where: { organizationId: orgId, statut: { not: "REMPLACEE" } }, data: { statut: "REMPLACEE" } });
    const pe = await tx.propositionEstimateur.create({
      data: {
        organizationId: orgId, version, mode: prop.mode, statut: "A_REVISER", nbDocuments: new Set([...pieces.map((p) => p.documentId), ...observations.map((o) => o.documentId).filter(Boolean)]).size,
        documentsJusquau: dates.length ? dates[dates.length - 1] : null,
        resume: { ...prop.resume, ambiguesRestantes: ambigues.length, fusionsIa } as unknown as Prisma.InputJsonValue,
        validation: validation as unknown as Prisma.InputJsonValue, coutIaUsd, creeParId: userId,
      },
    });
    if (prop.valeurs.length) {
      await tx.propositionHistorique.createMany({ data: prop.valeurs.map((v, ordre) => versLigne(orgId, pe.id, v, ordre)) });
    }
    return pe;
  }, { timeout: 60_000 });
  // Lot H5 : valeurs déjà acceptées que cette analyse ne confirme pas → « à revoir » (le catalogue ne change pas).
  const aRevoir = await revoirApresAnalyse(orgId, cree.id, version, maintenant);
  journal.info("[historique] proposition d'estimateur", { aRevoir, orgId, version, mode: prop.mode, postes: postes.length, valeurs: prop.valeurs.length, validation: validation.ecartMoyenPct });
  return { propositionId: cree.id, version, mode: prop.mode, postes: postes.length, valeurs: prop.valeurs.length, fusionsIa, coutIaUsd, aRevoir };
}

/** Valeurs de gabarit d'après les soumissions validées (texte lu en code des documents, titres d'options des lignes). */
async function gabaritsProposes(orgId: string, donnees: Donnees, pieces: PieceProposition[]) {
  const d = db(orgId);
  const soum = donnees.pieces.filter((p) => p.typeDocument === "SOUMISSION");
  if (!soum.length) return [];
  const docs = await d.documentHistorique.findMany({ where: { organizationId: orgId, id: { in: [...new Set(soum.map((p) => p.documentId))] } }, select: { id: true, texte: true } });
  const texte = new Map(docs.map((x) => [x.id, x.texte]));
  const type = new Map(pieces.map((p) => [p.documentId, p.typeSoumission]));
  // Un document = une soumission (plusieurs pièces d'un même document : leurs options s'additionnent).
  const parDoc = new Map<string, { documentId: string; typeSoumission: TypeSoumission; texte: string | null; options: string[] }>();
  for (const p of soum) {
    const x = parDoc.get(p.documentId) ?? { documentId: p.documentId, typeSoumission: type.get(p.documentId) ?? "EXTERIEUR", texte: texte.get(p.documentId) ?? null, options: [] };
    x.options.push(...p.lignes.map((l) => l.groupe).filter((g): g is string => !!g));
    parDoc.set(p.documentId, x);
  }
  const actuels: Partial<Record<TypeSoumission, GabaritActuel>> = {};
  for (const g of await d.gabaritSoumissionOrganisation.findMany({ where: { organizationId: orgId } })) {
    if (g.typeSoumission === "EXTERIEUR" || g.typeSoumission === "RENOVATION_INTERIEURE") actuels[g.typeSoumission] = g;
  }
  return proposerGabarits([...parDoc.values()], actuels);
}

const json = (v: unknown) => (v === null || v === undefined ? Prisma.JsonNull : (v as Prisma.InputJsonValue));
function versLigne(orgId: string, peId: string, v: ValeurProposee, ordre: number): Prisma.PropositionHistoriqueCreateManyInput {
  return {
    organizationId: orgId, propositionEstimateurId: peId, cibleType: v.cibleType, cibleId: v.cibleId, champ: v.champ,
    valeurActuelle: json(v.valeurActuelle), valeurProposee: v.valeurProposee as Prisma.InputJsonValue, origine: v.origine, confiance: v.confiance,
    nbSources: v.nbSources, periodeDebut: v.periodeDebut ? new Date(v.periodeDebut) : null, periodeFin: v.periodeFin ? new Date(v.periodeFin) : null,
    explication: v.explication.slice(0, 2000), cle: v.cle, section: v.section, titre: v.titre.slice(0, 300), posteCle: v.posteCle,
    sources: v.sources as unknown as Prisma.InputJsonValue, indicative: v.indicative, dependances: v.dependances ?? [], ordre,
  };
}

// ─── Lecture ─────────────────────────────────────────────────────────────────

/** Version courante (la plus récente non remplacée) et ses valeurs proposées, dans l'ordre. */
export async function propositionCourante(orgId: string) {
  const d = db(orgId);
  const pe = await d.propositionEstimateur.findFirst({ where: { organizationId: orgId, statut: { not: "REMPLACEE" } }, orderBy: { version: "desc" } });
  if (!pe) return null;
  const valeurs = await d.propositionHistorique.findMany({ where: { organizationId: orgId, propositionEstimateurId: pe.id }, orderBy: [{ ordre: "asc" }, { id: "asc" }] });
  const postes = await d.posteHistorique.findMany({ where: { organizationId: orgId }, orderBy: [{ nbSources: "desc" }, { libelle: "asc" }], take: 500 });
  return { proposition: pe, valeurs, postes };
}

/** Des documents ont-ils été validés après la dernière analyse ? (proposer une ré-analyse) */
export async function nouveauxDocumentsDepuis(orgId: string, depuis: Date): Promise<number> {
  return db(orgId).documentHistorique.count({ where: { organizationId: orgId, statut: "VALIDE", revuLe: { gt: depuis } } });
}

export interface Repere { mediane: number; p25: number; p75: number; documents: number; unite: string | null; ancien: boolean }

/**
 * Repères de l'éditeur : pour chaque assemblage relié à un poste vendu, la fourchette de VOS soumissions (P25-P75,
 * dollars d'aujourd'hui). Lecture seule : le prix calculé par le moteur ne change jamais.
 */
export async function reperesEditeur(orgId: string, codes: string[]): Promise<Record<string, Repere>> {
  if (!codes.length) return {};
  const postes = await db(orgId).posteHistorique.findMany({ where: { organizationId: orgId, assemblyCode: { in: codes } }, select: { assemblyCode: true, unite: true, statistiques: true, nbSources: true } });
  const out: Record<string, Repere> = {};
  for (const p of postes) {
    const v = (p.statistiques as unknown as StatistiquesPoste | null)?.vendu;
    if (!v || !p.assemblyCode) continue;
    // Plusieurs postes reliés au même assemblage : le plus documenté gagne.
    if (out[p.assemblyCode] && out[p.assemblyCode].documents >= v.documents) continue;
    out[p.assemblyCode] = { mediane: v.mediane, p25: v.p25, p75: v.p75, documents: v.documents, unite: p.unite, ancien: v.ancien };
  }
  return out;
}

// ─── Acceptation : seule écriture au catalogue de l'estimateur ───────────────

type Tx = Prisma.TransactionClient;
type Ligne = Awaited<ReturnType<ReturnType<typeof db>["propositionHistorique"]["findMany"]>>[number];
const ACCEPTABLES = ["PricingPolicy", "Material", "WorkTask", "Assembly", "GabaritSoumission"];

export interface BilanAcceptation { acceptees: number; politiques: number; materiaux: number; taches: number; assemblages: number; gabarits: number }

/**
 * Accepte des valeurs (ids) ou « tout » (valeurs non indicatives seulement, jamais les écarts qui ne sont que des
 * repères). Les dépendances (matériau d'un poste type) sont acceptées avec. Écrit dans les VRAIES tables de l'estimateur
 * de l'organisation, avec une ProvenanceHistorique par valeur, dans une transaction.
 */
export async function accepterValeurs(orgId: string, userId: string, propositionEstimateurId: string, choix: string[] | "tout", maintenant = new Date()): Promise<BilanAcceptation> {
  const d = db(orgId);
  const pe = await d.propositionEstimateur.findUnique({ where: { id: propositionEstimateurId, organizationId: orgId } });
  if (!pe) throw new PropositionRefusee("Proposition introuvable.", 404);
  if (pe.statut === "REMPLACEE") throw new PropositionRefusee("Cette version a été remplacée par une analyse plus récente : rechargez la page.", 409);
  const toutes = await d.propositionHistorique.findMany({ where: { organizationId: orgId, propositionEstimateurId: pe.id }, orderBy: [{ ordre: "asc" }, { id: "asc" }] });
  const parCle = new Map(toutes.filter((v) => v.cle).map((v) => [v.cle!, v]));
  let retenues = toutes.filter((v) => v.statut === "PROPOSEE" && ACCEPTABLES.includes(v.cibleType) && (choix === "tout" ? !v.indicative : choix.includes(v.id)));
  if (choix !== "tout") {
    const inconnues = choix.filter((id) => !toutes.some((v) => v.id === id));
    if (inconnues.length) throw new PropositionRefusee("Valeur introuvable dans cette proposition.", 404);
    if (toutes.some((v) => choix.includes(v.id) && !ACCEPTABLES.includes(v.cibleType))) throw new PropositionRefusee("Un écart est un repère : il ne s'accepte pas (corrigez les coûts, taux ou marges proposés).");
  }
  // Dépendances : le matériau créé d'un poste type entre avec lui.
  const ids = new Set(retenues.map((v) => v.id));
  for (const v of [...retenues]) for (const cle of v.dependances) {
    const dep = parCle.get(cle);
    if (dep && dep.statut !== "ACCEPTEE" && !ids.has(dep.id)) { ids.add(dep.id); retenues.push(dep); }
  }
  // Ordre d'écriture : matériaux et tâches, puis politiques, puis postes types (qui s'appuient sur les matériaux).
  const rang: Record<string, number> = { Material: 0, WorkTask: 1, PricingPolicy: 2, Assembly: 3, GabaritSoumission: 4 };
  retenues = retenues.sort((a, b) => rang[a.cibleType] - rang[b.cibleType] || a.ordre - b.ordre);
  const bilan: BilanAcceptation = { acceptees: 0, politiques: 0, materiaux: 0, taches: 0, assemblages: 0, gabarits: 0 };
  if (!retenues.length) return bilan;

  await d.$transaction(async (tx) => {
    const politiques = retenues.filter((v) => v.cibleType === "PricingPolicy");
    for (const v of retenues.filter((x) => x.cibleType === "Material")) { await ecrireMateriau(tx, orgId, userId, v, maintenant); bilan.materiaux++; }
    for (const v of retenues.filter((x) => x.cibleType === "WorkTask")) { await ecrireTache(tx, orgId, userId, v); bilan.taches++; }
    for (const t of TYPES) {
      const champs = politiques.filter((v) => (v.valeurProposee as { typeSoumission?: string }).typeSoumission === t);
      if (champs.length) { await ecrirePolitique(tx, orgId, userId, t, champs, maintenant); bilan.politiques++; }
    }
    for (const v of retenues.filter((x) => x.cibleType === "Assembly")) { await ecrireAssemblage(tx, orgId, userId, v); bilan.assemblages++; }
    for (const v of retenues.filter((x) => x.cibleType === "GabaritSoumission")) { await ecrireGabarit(tx, orgId, userId, v); bilan.gabarits++; }
    await tx.propositionHistorique.updateMany({ where: { organizationId: orgId, id: { in: retenues.map((v) => v.id) } }, data: { statut: "ACCEPTEE", decideParId: userId, decideLe: maintenant } });
    // Lot H5 : une ancienne valeur « à revoir » de même clé est remplacée par celle-ci (réglée).
    await reglerRemplacees(tx, orgId, retenues.map((v) => v.cle).filter((x): x is string => !!x), userId, maintenant);
  }, { timeout: 60_000 });
  bilan.acceptees = retenues.length;
  await majStatutProposition(orgId, pe.id);
  return bilan;
}

export async function refuserValeurs(orgId: string, userId: string, propositionEstimateurId: string, ids: string[]): Promise<number> {
  const d = db(orgId);
  const pe = await d.propositionEstimateur.findUnique({ where: { id: propositionEstimateurId, organizationId: orgId }, select: { id: true, statut: true } });
  if (!pe) throw new PropositionRefusee("Proposition introuvable.", 404);
  if (pe.statut === "REMPLACEE") throw new PropositionRefusee("Cette version a été remplacée par une analyse plus récente : rechargez la page.", 409);
  const r = await d.propositionHistorique.updateMany({ where: { organizationId: orgId, propositionEstimateurId: pe.id, id: { in: ids }, statut: "PROPOSEE" }, data: { statut: "REFUSEE", decideParId: userId, decideLe: new Date() } });
  await majStatutProposition(orgId, pe.id);
  return r.count;
}

async function majStatutProposition(orgId: string, id: string) {
  const d = db(orgId);
  const vs = await d.propositionHistorique.findMany({ where: { organizationId: orgId, propositionEstimateurId: id, cibleType: { in: ACCEPTABLES } }, select: { statut: true } });
  const acceptees = vs.filter((v) => v.statut === "ACCEPTEE").length;
  const restantes = vs.filter((v) => v.statut === "PROPOSEE").length;
  const statut = acceptees === 0 ? "A_REVISER" : restantes === 0 && acceptees === vs.length ? "ACCEPTEE" : "ACCEPTEE_PARTIELLEMENT";
  await d.propositionEstimateur.update({ where: { id, organizationId: orgId }, data: { statut } });
}

async function provenance(tx: Tx, orgId: string, userId: string, v: Ligne, cibleType: string, cibleId: string, champ: string | null) {
  await tx.provenanceHistorique.create({
    data: { organizationId: orgId, cibleType, cibleId, champ, propositionId: v.id, sources: (v.sources ?? { lignes: [], documents: [] }) as Prisma.InputJsonValue, creeParId: userId },
  });
}

async function ecrireMateriau(tx: Tx, orgId: string, userId: string, v: Ligne, maintenant: Date) {
  const p = v.valeurProposee as { code: string; nom: string; categorie: string; unite: string; prixUnitaire: number; source: "FACTURE" | "DEDUITE" };
  let m = await tx.material.findUnique({ where: { organizationId_code: { organizationId: orgId, code: p.code } } });
  if (!m) {
    m = await tx.material.create({ data: { organizationId: orgId, code: p.code, nom: p.nom, categorie: p.categorie || "AUTRE", unite: p.unite, uniteAchat: p.unite, incrementAchat: 0.01 } });
    await provenance(tx, orgId, userId, v, "Material", m.id, null);
  }
  const facture = p.source === "FACTURE";
  const prix = await tx.vendorPrice.create({
    data: {
      organizationId: orgId, materialId: m.id, prixUnitaire: p.prixUnitaire, valideDu: jourUtc(maintenant), source: facture ? "FACTURE" : "MANUEL", rangSource: facture ? 1 : 5,
      note: facture
        ? `Import de l'historique : coût médian de vos factures (${v.nbSources} document(s)), en dollars d'aujourd'hui`
        : `Import de l'historique : coût DÉDUIT du prix vendu et de la marge estimée (confiance ${Math.round((v.confiance ?? 0) * 100)} %)`,
    },
  });
  await provenance(tx, orgId, userId, v, "VendorPrice", prix.id, "prixUnitaire");
}

async function ecrireTache(tx: Tx, orgId: string, userId: string, v: Ligne) {
  const p = v.valeurProposee as { code: string; nom: string; unite: string; tauxProduction: number; echantillons: number };
  const t = await tx.workTask.findUnique({ where: { organizationId_code: { organizationId: orgId, code: p.code } } });
  const data = { tauxProduction: p.tauxProduction, tauxSource: "CALIBRE", tauxEchantillons: p.echantillons };
  const res = t
    ? await tx.workTask.update({ where: { id: t.id }, data })
    : await tx.workTask.create({ data: { organizationId: orgId, code: p.code, nom: p.nom, categorie: "AUTRE", unite: p.unite, ordre: 900, prerequisCodes: [], ...data } });
  await provenance(tx, orgId, userId, v, "WorkTask", res.id, "tauxProduction");
}

const CHAMPS_POLITIQUE = ["tauxHoraireVendu", "markupMateriaux", "mobilisationForfait", "prixMinimumProjet", "acomptePct"] as const;

/** Nouvelle VERSION de la politique du type (valideDu = aujourd'hui) : copie de l'actuelle + champs acceptés. */
async function ecrirePolitique(tx: Tx, orgId: string, userId: string, type: TypeSoumission, champs: Ligne[], maintenant: Date) {
  const a = await tx.pricingPolicy.findFirst({ where: { organizationId: orgId, typeSoumission: type, actif: true }, orderBy: [{ valideDu: "desc" }, { createdAt: "desc" }] });
  const G = POLITIQUE_GENERIQUE;
  const valeurs: Record<string, number> = {};
  for (const v of champs) {
    if (!v.champ || !(CHAMPS_POLITIQUE as readonly string[]).includes(v.champ)) throw new PropositionRefusee(`Champ de politique inconnu (${v.champ}).`);
    valeurs[v.champ] = Number((v.valeurProposee as { valeur: number }).valeur);
  }
  // Une seule politique active par type : l'ancienne reste (historique des versions), désactivée.
  await tx.pricingPolicy.updateMany({ where: { organizationId: orgId, typeSoumission: type, actif: true }, data: { actif: false } });
  const nouvelle = await tx.pricingPolicy.create({
    data: {
      organizationId: orgId, typeSoumission: type, valideDu: jourUtc(maintenant), actif: true,
      tauxHoraireCout: a?.tauxHoraireCout ?? G.tauxHoraireCout, tauxHoraireVendu: a?.tauxHoraireVendu ?? G.tauxHoraireVendu,
      repasParPersonneJour: a?.repasParPersonneJour ?? G.repasParPersonneJour, fraisFixesParJour: (a?.fraisFixesParJour ?? []) as Prisma.InputJsonValue,
      heuresParJour: a?.heuresParJour ?? 8, tailleEquipeMax: a?.tailleEquipeMax ?? 3,
      markupMateriaux: a?.markupMateriaux ?? G.markupMateriaux, markupEquipement: a?.markupEquipement ?? G.markupEquipement,
      markupSousTraitance: a?.markupSousTraitance ?? G.markupSousTraitance, markupMainOeuvre: a?.markupMainOeuvre ?? G.markupMainOeuvre,
      fraisFixesAvecMarkup: a?.fraisFixesAvecMarkup ?? true, margeBruteMinPct: a?.margeBruteMinPct ?? G.margeBruteMinPct,
      contingenceDefautPct: a?.contingenceDefautPct ?? G.contingenceDefautPct, mobilisationForfait: a?.mobilisationForfait ?? G.mobilisationForfait,
      prixMinimumProjet: a?.prixMinimumProjet ?? G.prixMinimumProjet, arrondi: a?.arrondi ?? G.arrondi, acomptePct: a?.acomptePct ?? G.acomptePct,
      rayonInclusKm: a?.rayonInclusKm ?? G.rayonInclusKm, coutKmCamion: a?.coutKmCamion ?? G.coutKmCamion,
      ...valeurs,
    },
  });
  for (const v of champs) await provenance(tx, orgId, userId, v, "PricingPolicy", nouvelle.id, v.champ);
}

async function ecrireAssemblage(tx: Tx, orgId: string, userId: string, v: Ligne) {
  const p = v.valeurProposee as { code: string; nom: string; typeSoumission: string; uniteMesure: string; parametres: unknown; lignes: { type: string; ref: string; quantiteFormule: string; libelle?: string; montantUnitaire?: number; ordre: number }[] };
  for (const l of p.lignes.filter((x) => x.type === "MATERIAU")) {
    if (!(await tx.material.findUnique({ where: { organizationId_code: { organizationId: orgId, code: l.ref } }, select: { id: true } }))) {
      throw new PropositionRefusee(`Le poste type « ${p.nom} » utilise un matériau refusé ou absent (${l.ref}) : acceptez d'abord le matériau.`, 409);
    }
  }
  const derniere = await tx.assembly.findFirst({ where: { organizationId: orgId, code: p.code }, orderBy: { version: "desc" }, select: { version: true } });
  const a = await tx.assembly.create({
    data: {
      organizationId: orgId, code: p.code, nom: p.nom, typeSoumission: p.typeSoumission, uniteMesure: p.uniteMesure, parametres: p.parametres as Prisma.InputJsonValue,
      description: "Poste type construit d'après votre historique de soumissions.", etapesClient: [], version: (derniere?.version ?? 0) + 1,
      lignes: { create: p.lignes.map((l) => ({ organizationId: orgId, type: l.type, ref: l.ref, quantiteFormule: l.quantiteFormule, libelle: l.libelle ?? null, montantUnitaire: l.montantUnitaire ?? null, ordre: l.ordre })) },
    },
  });
  if (v.posteCle) await tx.posteHistorique.updateMany({ where: { organizationId: orgId, cle: v.posteCle }, data: { assemblyCode: p.code } });
  await provenance(tx, orgId, userId, v, "Assembly", a.id, null);
}


const CHAMPS_GABARIT = ["hypothesesParDefaut", "exclusionsParDefaut", "inclusionsParDefaut", "sectionsTypes", "validite", "garantie2ans"] as const;

/** Gabarit de soumission de l'organisation (une ligne par type) : le champ accepté y est écrit, avec sa provenance. */
async function ecrireGabarit(tx: Tx, orgId: string, userId: string, v: Ligne) {
  const p = v.valeurProposee as { typeSoumission: string; champ: string; lignes?: string[]; valeur?: string | boolean };
  const champ = v.champ as (typeof CHAMPS_GABARIT)[number];
  if (!(CHAMPS_GABARIT as readonly string[]).includes(champ) || !TYPES.includes(p.typeSoumission as TypeSoumission)) throw new PropositionRefusee(`Champ de gabarit inconnu (${v.champ}).`);
  const valeur = champ === "validite" ? String(p.valeur ?? "").slice(0, 60) || null
    : champ === "garantie2ans" ? p.valeur === true
    : (p.lignes ?? []).map((x) => String(x).slice(0, 500)).slice(0, 20);
  const g = await tx.gabaritSoumissionOrganisation.upsert({
    where: { organizationId_typeSoumission: { organizationId: orgId, typeSoumission: p.typeSoumission } },
    create: { organizationId: orgId, typeSoumission: p.typeSoumission, [champ]: valeur },
    update: { [champ]: valeur },
  });
  // Le texte d'avant est écrasé : son ancienne provenance (valeur remplacée) ne décrit plus rien au catalogue.
  await tx.provenanceHistorique.deleteMany({ where: { organizationId: orgId, cibleType: "GabaritSoumission", cibleId: g.id, champ } });
  await provenance(tx, orgId, userId, v, "GabaritSoumission", g.id, champ);
}
