/**
 * Suivi des valeurs acceptées au catalogue (lot H5) — accès à la base, UNE organisation explicite (prismaPourOrg, RLS).
 *
 * Une valeur acceptée (PropositionHistorique ACCEPTEE) garde sa provenance (ProvenanceHistorique : lignes et documents
 * sources). Elle passe « À revoir » (raison + date), SANS que le catalogue change, quand :
 *   - un document source est rejeté, rouvert, corrigé, supprimé (seul ou avec son lot) ou marqué ancienne version ;
 *   - une nouvelle analyse propose une valeur différente (au-delà de 2 %) pour la même clé.
 * L'entreprise décide ensuite dans l'écran « valeurs à revoir » : garder, remplacer (accepter la nouvelle proposition)
 * ou retirer du catalogue. « Supprimer tout l'historique » peut aussi effacer les valeurs acceptées (case à cocher).
 */
import { Prisma } from "@prisma/client";
import { prisma, sqlOrg } from "@/lib/prisma";
import { journal } from "@/lib/journal";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { POLITIQUE_GENERIQUE } from "@/lib/organisation/catalogue-depart";
import { RAISONS, changementValeur, cumulerRaison, plusRecentesParCle, type RaisonSource } from "./suivi-regles";

const db = (orgId: string) => prismaPourOrg(prisma, orgId);
type Tx = Prisma.TransactionClient;

export class SuiviRefuse extends Error {
  constructor(message: string, readonly statut = 400) {
    super(message);
    this.name = "SuiviRefuse";
  }
}

// ─── Signalements ────────────────────────────────────────────────────────────

/** Propositions acceptées dont la provenance cite au moins un de ces documents. */
async function propositionsCitant(orgId: string, documentIds: string[]): Promise<string[]> {
  if (!documentIds.length) return [];
  const rows = await sqlOrg(orgId).$queryRaw<{ propositionId: string | null }[]>`
    SELECT DISTINCT "propositionId" FROM "ProvenanceHistorique"
    WHERE "organizationId" = ${orgId} AND "propositionId" IS NOT NULL
      AND jsonb_typeof(sources->'documents') = 'array' AND jsonb_exists_any(sources->'documents', ${documentIds}::text[])`;
  return rows.map((r) => r.propositionId).filter((x): x is string => !!x);
}

/** Met « À revoir » (raison cumulée, date) les propositions ACCEPTÉES ou déjà à revoir de cette liste. */
async function mettreARevoir(orgId: string, ids: string[], raison: string, maintenant: Date): Promise<number> {
  if (!ids.length) return 0;
  const d = db(orgId);
  const vs = await d.propositionHistorique.findMany({ where: { organizationId: orgId, id: { in: ids }, statut: { in: ["ACCEPTEE", "A_REVOIR"] } }, select: { id: true, raisonRevoir: true, statut: true } });
  for (const v of vs) {
    await d.propositionHistorique.update({
      where: { id: v.id, organizationId: orgId },
      data: { statut: "A_REVOIR", raisonRevoir: cumulerRaison(v.statut === "A_REVOIR" ? v.raisonRevoir : null, raison), aRevoirLe: maintenant },
    });
  }
  return vs.length;
}

/**
 * Un ou plusieurs documents sources ont changé : chaque valeur acceptée qui en dépend passe « À revoir ». Le catalogue
 * n'est jamais touché. Renvoie le nombre de valeurs signalées. Au mieux pour l'appelant (une erreur est journalisée).
 */
export async function signalerDocuments(orgId: string, documentIds: string[], raison: RaisonSource, maintenant = new Date()): Promise<number> {
  const ids = await propositionsCitant(orgId, documentIds);
  const n = await mettreARevoir(orgId, ids, RAISONS[raison], maintenant);
  if (n) journal.info("[historique] valeurs acceptées à revoir", { orgId, raison, documents: documentIds.length, valeurs: n });
  return n;
}

/** Après une suppression : la provenance dont AUCUN document source n'existe plus devient « historique supprimé ». */
export async function marquerSourcesSupprimees(orgId: string): Promise<number> {
  return sqlOrg(orgId).$executeRaw`
    UPDATE "ProvenanceHistorique" p SET "sourceSupprimee" = true
    WHERE p."organizationId" = ${orgId} AND p."sourceSupprimee" = false
      AND jsonb_typeof(p.sources->'documents') = 'array' AND jsonb_array_length(p.sources->'documents') > 0
      AND NOT EXISTS (
        SELECT 1 FROM "DocumentHistorique" d
        WHERE d."organizationId" = ${orgId} AND jsonb_exists(p.sources->'documents', d.id))`;
}

/**
 * Après une NOUVELLE analyse (version `propositionEstimateurId`) : chaque valeur acceptée (la plus récente par clé)
 * est comparée à la valeur proposée de même clé. Valeur différente (au-delà de 2 %) → « À revoir ».
 */
export async function revoirApresAnalyse(orgId: string, propositionEstimateurId: string, version: number, maintenant = new Date()): Promise<number> {
  const d = db(orgId);
  const acceptees = plusRecentesParCle(await d.propositionHistorique.findMany({
    where: { organizationId: orgId, statut: "ACCEPTEE", propositionEstimateurId: { not: propositionEstimateurId }, cle: { not: null } },
    select: { id: true, cle: true, cibleType: true, valeurProposee: true, decideLe: true },
  }));
  if (!acceptees.length) return 0;
  const nouvelles = await d.propositionHistorique.findMany({
    where: { organizationId: orgId, propositionEstimateurId, cle: { in: acceptees.map((a) => a.cle!) } },
    select: { cle: true, valeurProposee: true },
  });
  const parCle = new Map(nouvelles.map((n) => [n.cle!, n.valeurProposee]));
  let n = 0;
  for (const a of acceptees) {
    const nouvelle = parCle.get(a.cle!);
    // Clé absente : l'analyse ne repropose pas une valeur déjà égale au catalogue (H4) ; une source disparue, elle, est
    // signalée par le document lui-même (signalerDocuments). Seule une valeur DIFFÉRENTE remet donc « à revoir ».
    if (nouvelle === undefined) continue;
    const raison = changementValeur(a.cibleType, a.valeurProposee, nouvelle);
    if (!raison) continue;
    n += await mettreARevoir(orgId, [a.id], `${raison} (version ${version})`, maintenant);
  }
  if (n) journal.info("[historique] valeurs acceptées à revoir après analyse", { orgId, version, valeurs: n });
  return n;
}

/** Une acceptation plus récente de la même clé règle les anciennes valeurs « à revoir » (remplacées au catalogue). */
export async function reglerRemplacees(tx: Tx, orgId: string, cles: string[], userId: string, maintenant: Date): Promise<number> {
  if (!cles.length) return 0;
  const r = await tx.propositionHistorique.updateMany({
    where: { organizationId: orgId, statut: "A_REVOIR", cle: { in: cles } },
    // decideLe d'origine gardé : la nouvelle acceptation reste « la plus récente » de la clé (plusRecentesParCle).
    data: { statut: "ACCEPTEE", raisonRevoir: null, aRevoirLe: null },
  });
  journal.info("[historique] valeurs à revoir remplacées", { orgId, userId, valeurs: r.count, le: maintenant.toISOString() });
  return r.count;
}

// ─── Écran « valeurs à revoir » ──────────────────────────────────────────────

/** Valeurs à revoir de l'organisation, avec la proposition courante de même clé (pour « Remplacer »), s'il y en a une. */
export async function valeursARevoir(orgId: string) {
  const d = db(orgId);
  const vs = await d.propositionHistorique.findMany({ where: { organizationId: orgId, statut: "A_REVOIR" }, orderBy: [{ aRevoirLe: "desc" }, { id: "asc" }], take: 1000 });
  if (!vs.length) return [];
  const courante = await d.propositionEstimateur.findFirst({ where: { organizationId: orgId, statut: { not: "REMPLACEE" } }, orderBy: { version: "desc" }, select: { id: true, version: true } });
  const cles = vs.map((v) => v.cle).filter((x): x is string => !!x);
  const remplacantes = courante && cles.length
    ? await d.propositionHistorique.findMany({ where: { organizationId: orgId, propositionEstimateurId: courante.id, cle: { in: cles }, statut: "PROPOSEE" } })
    : [];
  const parCle = new Map(remplacantes.map((r) => [r.cle!, r]));
  const provs = await d.provenanceHistorique.findMany({ where: { organizationId: orgId, propositionId: { in: vs.map((v) => v.id) } }, select: { propositionId: true, sourceSupprimee: true } });
  return vs.map((v) => ({
    valeur: v,
    remplacante: v.cle && courante ? parCle.get(v.cle) ?? null : null,
    propositionCouranteId: courante?.id ?? null,
    versionCourante: courante?.version ?? null,
    sourceSupprimee: provs.some((p) => p.propositionId === v.id && p.sourceSupprimee),
  }));
}

export async function nombreARevoir(orgId: string): Promise<number> {
  return db(orgId).propositionHistorique.count({ where: { organizationId: orgId, statut: "A_REVOIR" } });
}

/** « Garder » : la valeur reste au catalogue telle quelle et redevient « Acceptée » (décision tracée). */
export async function garderValeurs(orgId: string, userId: string, ids: string[], maintenant = new Date()): Promise<number> {
  const r = await db(orgId).propositionHistorique.updateMany({
    where: { organizationId: orgId, id: { in: ids }, statut: "A_REVOIR" },
    data: { statut: "ACCEPTEE", raisonRevoir: null, aRevoirLe: null, decideParId: userId, decideLe: maintenant },
  });
  return r.count;
}

// ─── Retrait du catalogue ────────────────────────────────────────────────────

type Valeur = Awaited<ReturnType<ReturnType<typeof db>["propositionHistorique"]["findMany"]>>[number];
type Provenance = Awaited<ReturnType<ReturnType<typeof db>["provenanceHistorique"]["findMany"]>>[number];

const CHAMPS_POLITIQUE = ["tauxHoraireVendu", "markupMateriaux", "mobilisationForfait", "prixMinimumProjet", "acomptePct"] as const;
const jourUtc = (d: Date) => new Date(d.toISOString().slice(0, 10));

/** Après le retrait d'une politique active : la version la plus récente qui reste redevient active. */
async function reactiverPolitique(tx: Tx, orgId: string, type: string): Promise<void> {
  if (await tx.pricingPolicy.count({ where: { organizationId: orgId, typeSoumission: type, actif: true } })) return;
  const prec = await tx.pricingPolicy.findFirst({ where: { organizationId: orgId, typeSoumission: type }, orderBy: [{ valideDu: "desc" }, { createdAt: "desc" }] });
  if (prec) await tx.pricingPolicy.update({ where: { id: prec.id }, data: { actif: true } });
}

/** Version de politique écrite par l'historique : supprimée (désactivée si une estimation la cite), la précédente revient. */
async function retirerVersionPolitique(tx: Tx, orgId: string, id: string): Promise<void> {
  const p = await tx.pricingPolicy.findFirst({ where: { id, organizationId: orgId }, select: { id: true, typeSoumission: true } });
  if (!p) return;
  const citee = await tx.estimate.count({ where: { organizationId: orgId, pricingPolicyId: id } });
  if (citee) await tx.pricingPolicy.update({ where: { id }, data: { actif: false } });
  else await tx.pricingPolicy.delete({ where: { id } });
  await reactiverPolitique(tx, orgId, p.typeSoumission);
}

/** Un seul champ de politique retiré : nouvelle version (datée d'aujourd'hui) où ce champ reprend sa valeur d'avant. */
async function revenirChampPolitique(tx: Tx, orgId: string, v: Valeur, maintenant: Date): Promise<void> {
  const type = String((v.valeurProposee as { typeSoumission?: string }).typeSoumission ?? "");
  const champ = v.champ as (typeof CHAMPS_POLITIQUE)[number];
  if (!(CHAMPS_POLITIQUE as readonly string[]).includes(champ)) return;
  const a = await tx.pricingPolicy.findFirst({ where: { organizationId: orgId, typeSoumission: type, actif: true }, orderBy: [{ valideDu: "desc" }, { createdAt: "desc" }] });
  if (!a) return;
  const avant = v.valeurActuelle === null || v.valeurActuelle === undefined ? Number(POLITIQUE_GENERIQUE[champ]) : Number(v.valeurActuelle);
  if (!Number.isFinite(avant)) return;
  const { id: _id, createdAt: _c, updatedAt: _u, ...copie } = a;
  await tx.pricingPolicy.updateMany({ where: { organizationId: orgId, typeSoumission: type, actif: true }, data: { actif: false } });
  await tx.pricingPolicy.create({ data: { ...copie, fraisFixesParJour: copie.fraisFixesParJour as Prisma.InputJsonValue, valideDu: jourUtc(maintenant), actif: true, [champ]: avant } });
}

/** Champ d'un gabarit de soumission vidé (la ligne disparaît si plus rien n'y reste). */
async function viderChampGabarit(tx: Tx, orgId: string, id: string, champ: string | null): Promise<void> {
  const g = await tx.gabaritSoumissionOrganisation.findFirst({ where: { id, organizationId: orgId } });
  if (!g || !champ) return;
  const vide: Record<string, unknown> = { hypothesesParDefaut: [], exclusionsParDefaut: [], inclusionsParDefaut: [], sectionsTypes: [], validite: null, garantie2ans: null };
  if (!(champ in vide)) return;
  const apres = { ...g, [champ]: vide[champ] };
  const restant = apres.hypothesesParDefaut.length + apres.exclusionsParDefaut.length + apres.inclusionsParDefaut.length + apres.sectionsTypes.length
    + (apres.validite ? 1 : 0) + (apres.garantie2ans !== null ? 1 : 0);
  if (restant === 0) await tx.gabaritSoumissionOrganisation.delete({ where: { id } });
  else await tx.gabaritSoumissionOrganisation.update({ where: { id }, data: { [champ]: vide[champ] } });
}

/**
 * Retire du catalogue ce qu'une valeur acceptée y a écrit (d'après sa provenance), dans la transaction donnée.
 * `politique` : « champ » = seul ce champ revient à sa valeur d'avant (retrait d'une valeur) ; « version » = la version
 * de politique entière est retirée (effacement de tout).
 */
async function retirerDuCatalogue(tx: Tx, orgId: string, v: Valeur, provs: Provenance[], politique: "champ" | "version", maintenant: Date, politiquesFaites: Set<string>): Promise<void> {
  const materiaux = new Set<string>();
  for (const p of provs) {
    switch (p.cibleType) {
      case "Assembly": await tx.assembly.deleteMany({ where: { id: p.cibleId, organizationId: orgId } }); break;
      case "VendorPrice": {
        const prix = await tx.vendorPrice.findFirst({ where: { id: p.cibleId, organizationId: orgId }, select: { materialId: true } });
        if (prix) { materiaux.add(prix.materialId); await tx.vendorPrice.delete({ where: { id: p.cibleId } }); }
        break;
      }
      case "Material": materiaux.add(p.cibleId); break;
      case "WorkTask": {
        if (v.valeurActuelle === null || v.valeurActuelle === undefined) await tx.workTask.deleteMany({ where: { id: p.cibleId, organizationId: orgId } });
        else await tx.workTask.updateMany({ where: { id: p.cibleId, organizationId: orgId }, data: { tauxProduction: Number(v.valeurActuelle), tauxSource: "DEPART_A_CALIBRER", tauxEchantillons: 0 } });
        break;
      }
      case "PricingPolicy": {
        if (politique === "champ") await revenirChampPolitique(tx, orgId, v, maintenant);
        else if (!politiquesFaites.has(p.cibleId)) { politiquesFaites.add(p.cibleId); await retirerVersionPolitique(tx, orgId, p.cibleId); }
        break;
      }
      case "GabaritSoumission": await viderChampGabarit(tx, orgId, p.cibleId, p.champ); break;
      default: break;
    }
  }
  // Matériau créé par l'historique : supprimé seulement s'il ne lui reste aucun prix ni lien produit (sinon il reste).
  for (const id of materiaux) {
    const m = await tx.material.findFirst({ where: { id, organizationId: orgId }, select: { id: true, _count: { select: { prix: true, liensProduits: true } } } });
    if (m && m._count.prix === 0 && m._count.liensProduits === 0) await tx.material.delete({ where: { id } });
  }
  await tx.provenanceHistorique.deleteMany({ where: { organizationId: orgId, propositionId: v.id } });
}

/**
 * « Retirer du catalogue » des valeurs à revoir (ou acceptées) : ce qu'elles ont écrit est retiré (prix, tâche créée,
 * poste type, champ de politique remis à sa valeur d'avant, texte de gabarit), leur provenance aussi. La valeur reste
 * visible, « Refusée », avec la date du retrait. Les dépendances acceptées avec elle ne sont pas touchées.
 */
export async function retirerValeurs(orgId: string, userId: string, ids: string[], maintenant = new Date()): Promise<number> {
  const d = db(orgId);
  const vs = await d.propositionHistorique.findMany({ where: { organizationId: orgId, id: { in: ids }, statut: { in: ["A_REVOIR", "ACCEPTEE"] } } });
  if (vs.length !== new Set(ids).size) throw new SuiviRefuse("Valeur introuvable ou déjà décidée : rechargez la page.", 404);
  // Un matériau dont dépend un poste type encore au catalogue ne se retire pas seul (le poste type perdrait son matériau).
  const cles = vs.map((v) => v.cle).filter((x): x is string => !!x);
  if (cles.length) {
    const dependants = await d.propositionHistorique.findMany({
      where: { organizationId: orgId, statut: { in: ["ACCEPTEE", "A_REVOIR"] }, id: { notIn: ids }, dependances: { hasSome: cles } }, select: { titre: true }, take: 3,
    });
    if (dependants.length) throw new SuiviRefuse(`Retirez aussi le poste type qui l'utilise : ${dependants.map((x) => `« ${x.titre ?? "poste type"} »`).join(", ")}.`, 409);
  }
  const provs = await d.provenanceHistorique.findMany({ where: { organizationId: orgId, propositionId: { in: vs.map((v) => v.id) } } });
  const ordre: Record<string, number> = { Assembly: 0, GabaritSoumission: 1, Material: 2, WorkTask: 3, PricingPolicy: 4 };
  const tries = [...vs].sort((a, b) => (ordre[a.cibleType] ?? 9) - (ordre[b.cibleType] ?? 9));
  await d.$transaction(async (tx) => {
    const faites = new Set<string>();
    for (const v of tries) {
      await retirerDuCatalogue(tx, orgId, v, provs.filter((p) => p.propositionId === v.id), "champ", maintenant, faites);
      await tx.propositionHistorique.update({
        where: { id: v.id, organizationId: orgId },
        data: { statut: "REFUSEE", raisonRevoir: `retirée du catalogue le ${maintenant.toISOString().slice(0, 10)}`, decideParId: userId, decideLe: maintenant },
      });
    }
  }, { timeout: 60_000 });
  journal.info("[historique] valeurs retirées du catalogue", { orgId, valeurs: vs.length });
  return vs.length;
}

/**
 * Efface TOUTES les valeurs que l'historique a écrites au catalogue (case de « Supprimer tout l'historique ») : prix,
 * matériaux, tâches, postes types, versions de politique (la précédente redevient active), textes de gabarit, puis
 * provenances, propositions et versions d'estimateur proposées. Renvoie le nombre de valeurs effacées.
 */
export async function effacerValeursAcceptees(orgId: string, maintenant = new Date()): Promise<number> {
  const d = db(orgId);
  const provs = await d.provenanceHistorique.findMany({ where: { organizationId: orgId } });
  // Toute valeur qui a écrit au catalogue (provenance), quel que soit son statut (une valeur remplacée a aussi écrit).
  const ids = [...new Set(provs.map((p) => p.propositionId).filter((x): x is string => !!x))];
  const vs = ids.length ? await d.propositionHistorique.findMany({ where: { organizationId: orgId, id: { in: ids } } }) : [];
  const ordre: Record<string, number> = { Assembly: 0, GabaritSoumission: 1, Material: 2, WorkTask: 3, PricingPolicy: 4 };
  const tries = [...vs].sort((a, b) => (ordre[a.cibleType] ?? 9) - (ordre[b.cibleType] ?? 9));
  await d.$transaction(async (tx) => {
    const faites = new Set<string>();
    for (const v of tries) await retirerDuCatalogue(tx, orgId, v, provs.filter((p) => p.propositionId === v.id), "version", maintenant, faites);
    // Provenances orphelines (proposition déjà effacée) : leurs cibles restent, la provenance disparaît.
    await tx.provenanceHistorique.deleteMany({ where: { organizationId: orgId } });
    await tx.propositionHistorique.deleteMany({ where: { organizationId: orgId } });
    await tx.propositionEstimateur.deleteMany({ where: { organizationId: orgId } });
  }, { timeout: 120_000 });
  journal.info("[historique] valeurs acceptées effacées du catalogue", { orgId, valeurs: vs.length });
  return vs.length;
}
