/**
 * Audit « 2e organisation » — AIDES des tests « objets » (objets-*.int.test.ts) : B (propriétaire ADMIN) vise les objets
 * de A et de Exemple par leur id, crée des objets qui pointent vers un parent étranger, lit les listes / rapports / exports.
 *
 * Complète le banc (banc.ts, NON modifié) :
 *  - `ouvrirTout(org)` : donne à l'organisation le plan OPERATEUR (toutes les fonctions) ; sans ça, le plan TEST_MINIMAL de
 *    B refuse presque toutes les actions par « Fonction non incluse » AVANT de toucher la base, et ces tests ne
 *    prouveraient rien sur l'isolation (le contrôle des plans a ses propres tests). À SIGNALER : écart voulu au banc.
 *  - `semerExtras()` : objets que le banc ne sème pas (fournisseur, facture fournisseur, paiement, bon de commande,
 *    article de la liste d'achat, RDV, estimation + option, demande de service, dossier, ressource, facture ENVOYÉE et
 *    écriture COMPTABILISÉE « témoins » à montant unique) dans A, B et Exemple, textes marqués ; effacés par `nettoyerExtras()`.
 *  - `lireLigne()` : relecture d'une ligne par le rôle propriétaire (RLS contourné) = vérité de la base.
 *  - `issueDe()` / `issueRoute()` : réponse classée (refus ou non) + texte complet pour chercher une fuite.
 *  - `jetonsEtrangers()` / `fuites()` : marqueur, ids, courriels et montant témoin d'une organisation.
 */
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll } from "vitest";
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { attribuerPlan } from "@/lib/acces/administration";
import { invaliderDroits } from "@/lib/acces/droits";
import { viderCacheAppartenance } from "@/lib/organisation/session";
import { journal } from "@/lib/journal";
import type { Banc, OrgBanc } from "./banc";
import { appelerAction, appelerRoute, sortants, viderSortants, type ReponseRoute, type ResultatAppel } from "./aides";

// ── Plan ────────────────────────────────────────────────────────────────────────

/** Donne à `orgId` le plan OPERATEUR (à défaut BETA) : toutes les fonctions, pour atteindre le code d'isolation. */
export async function ouvrirTout(b: Banc, orgId: string): Promise<string> {
  const plan =
    (await prisma.plan.findUnique({ where: { code: "OPERATEUR" }, select: { id: true, code: true, actif: true } })) ??
    (await prisma.plan.findUnique({ where: { code: "BETA" }, select: { id: true, code: true, actif: true } }));
  if (!plan) throw new Error("Aucun plan OPERATEUR ni BETA dans la base jetable.");
  await attribuerPlan(orgId, plan.id, { id: b.superviseur.id, name: b.superviseur.nom });
  invaliderDroits();
  viderCacheAppartenance();
  return plan.code;
}

// ── Objets supplémentaires ──────────────────────────────────────────────────────

export interface ExtrasOrg {
  vendorId: string;
  /** Facture fournisseur À PAYER, montant témoin. */
  billId: string;
  /** Paiement reçu (1,23 $) sur la facture BROUILLON du banc. */
  paymentId: string;
  purchaseOrderId: string;
  purchaseOrderNumero: string;
  /** Article de la liste d'achat (A_ACHETER, sans bon de commande). */
  shoppingItemId: string;
  appointmentId: string;
  estimateId: string;
  estimateOptionId: string;
  demandeServiceId: string;
  folderId: string;
  resourceId: string;
  /** Facture client ENVOYÉE, total = montant témoin. */
  factureTemoinId: string;
  /** Écriture COMPTABILISÉE (5000 / 1000), montant témoin, description marquée. */
  ecritureTemoinId: string;
  /** Montant unique de l'organisation (chercher ce texte dans un rapport = fuite). */
  montantTemoin: string;
}

export type Cible = OrgBanc & { x: ExtrasOrg };

const extras = new Map<string, ExtrasOrg>();
const MONTANTS: Record<string, string> = { Alpha: "91234.56", Bravo: "71234.58", Exemple: "81234.57" };

/** OrgBanc + ses objets supplémentaires. */
export function cible(o: OrgBanc): Cible {
  const x = extras.get(o.id);
  if (!x) throw new Error(`Objets supplémentaires non semés pour ${o.nom} (semerExtras).`);
  return { ...o, x };
}

const etiquetteDe = (o: OrgBanc): string => o.marqueur.split("-")[2];

async function semerUne(b: Banc, o: OrgBanc, numeroBc: string): Promise<ExtrasOrg> {
  const org = o.id;
  const m = o.marqueur;
  const t = etiquetteDe(o).toLowerCase();
  const sfx = b.suffixe;
  const d = o.donnees;
  const montantTemoin = MONTANTS[etiquetteDe(o)] ?? "61234.59";
  const db = prismaPourOrg(prisma, org);

  const vendor = await db.vendor.create({ data: { organizationId: org, nom: `Fournisseur ${m}`, notes: m, courriel: `fournisseur-${t}-${sfx}@test.local` } });
  const bill = await db.bill.create({
    data: { organizationId: org, numero: `FF-ZZ-${sfx}-${t}`, vendorId: vendor.id, projectId: d.projectId, statut: "A_PAYER", sousTotal: montantTemoin, total: montantTemoin, notes: `Facture fournisseur ${m}`, dateEcheance: new Date("2026-01-15T17:00:00Z") },
  });
  const facture = await db.invoice.create({
    data: { organizationId: org, numero: `FAC-ZZ2-${sfx}-${t}`, clientId: d.clientId, projectId: d.projectId, statut: "ENVOYEE", sousTotal: montantTemoin, total: montantTemoin, notes: `Facture envoyée ${m}`, dateEcheance: new Date("2026-01-15T17:00:00Z") },
  });
  const paiement = await db.payment.create({ data: { organizationId: org, numero: `PAY-ZZ-${sfx}-${t}`, sens: "RECU", montant: "1.23", compteBanqueId: d.compteBanqueId, invoiceId: d.invoiceId, note: `Paiement ${m}` } });
  const bc = await db.purchaseOrder.create({ data: { organizationId: org, projectId: d.projectId, fournisseur: `Fournisseur ${m}`, numero: numeroBc } });
  const achat = await db.shoppingItem.create({
    data: { organizationId: org, projectId: d.projectId, origine: "MANUEL", description: `Achat ${m}`, quantite: "2", unite: "u", modeApprovisionnement: "LIVRAISON", vendorId: vendor.id, note: m },
  });
  const rdv = await db.appointment.create({ data: { organizationId: org, leadId: d.leadId, dateHeure: new Date("2027-02-01T15:00:00Z"), adresse: `Adresse ${m}` } });
  const estimation = await db.estimate.create({ data: { organizationId: org, titre: `Estimation ${m}`, typeSoumission: "CUISINE", clientId: d.clientId, leadId: d.leadId, ficheIds: [], questionsClient: [], hypotheses: [] } });
  const option = await db.estimateOption.create({ data: { organizationId: org, estimateId: estimation.id, numero: 1, titre: `Option ${m}`, description: m } });
  const demande = await db.demandeService.create({ data: { organizationId: org, numero: `SAV-ZZ-${sfx}-${t}`, clientId: d.clientId, projectId: d.projectId, titre: `Service ${m}`, description: m } });
  const dossier = await db.folder.create({ data: { organizationId: org, nom: `Dossier ${m}`, projectId: d.projectId } });
  const ressource = await db.resource.create({ data: { organizationId: org, nom: `Ressource ${m}`, type: "EQUIPE" } });
  const ecriture = await db.journalEntry.create({
    data: { organizationId: org, numero: `EJ-ZZ2-${sfx}-${t}`, date: new Date(Date.now() - 24 * 3600 * 1000), description: `Écriture comptabilisée ${m}`, statut: "COMPTABILISE" },
  });
  await db.journalLine.createMany({
    data: [
      { organizationId: org, journalEntryId: ecriture.id, accountId: d.compteDepenseId, debit: montantTemoin, credit: "0", description: m },
      { organizationId: org, journalEntryId: ecriture.id, accountId: d.compteBanqueId, debit: "0", credit: montantTemoin, description: m },
    ],
  });
  return {
    vendorId: vendor.id, billId: bill.id, paymentId: paiement.id, purchaseOrderId: bc.id, purchaseOrderNumero: numeroBc, shoppingItemId: achat.id,
    appointmentId: rdv.id, estimateId: estimation.id, estimateOptionId: option.id, demandeServiceId: demande.id, folderId: dossier.id,
    resourceId: ressource.id, factureTemoinId: facture.id, ecritureTemoinId: ecriture.id, montantTemoin,
  };
}

/** Numéros de bon de commande semés : A « BC-0001 » (même numéro que la 1re de B), Exemple « BC-7xxx », B hors série BC-. */
export async function semerExtras(b: Banc): Promise<void> {
  extras.set(b.A.id, await semerUne(b, b.A, "BC-0001"));
  extras.set(b.B.id, await semerUne(b, b.B, `PO-ZZ-${b.suffixe}`));
  extras.set(b.rose.id, await semerUne(b, b.rose, `BC-${7000 + Math.floor(Math.random() * 999)}`));
}

const auMieux = async (quoi: string, f: () => Promise<unknown>): Promise<void> => {
  try {
    await f();
  } catch (e) {
    journal.warn(`[objets] nettoyage incomplet (${quoi}) : ${(e as Error).message.split("\n").slice(-2).join(" ").slice(0, 300)} — base jetable.`);
  }
};

/**
 * Efface ce que ces tests ont posé AVANT le démontage du banc (afterAll en pile : enregistré après preparerBanc, il passe
 * avant lui). A et B : toutes les lignes à clé RESTRICT (paiements, factures fournisseurs, factures, dépenses, écritures),
 * y compris celles qu'un test aurait créées en pointant chez Exemple. Exemple : nos lignes, par id.
 */
export async function nettoyerExtras(b: Banc | null): Promise<void> {
  if (!b) return;
  for (const o of [b.A, b.B]) {
    const db = prismaPourOrg(prismaPlateforme, o.id);
    await auMieux(`${o.nom} : comptabilité`, async () => {
      await db.payment.deleteMany({});
      await db.bill.deleteMany({});
      await db.invoice.deleteMany({});
      await db.expense.deleteMany({});
      await db.journalEntry.deleteMany({});
    });
  }
  const x = extras.get(b.rose.id);
  if (x) {
    const db = prismaPourOrg(prismaPlateforme, b.rose.id);
    await auMieux("Exemple : objets supplémentaires", async () => {
      await db.payment.deleteMany({ where: { id: x.paymentId } });
      await db.bill.deleteMany({ where: { id: x.billId } });
      await db.invoice.deleteMany({ where: { id: x.factureTemoinId } });
      await db.journalEntry.deleteMany({ where: { id: x.ecritureTemoinId } });
      await db.shoppingItem.deleteMany({ where: { id: x.shoppingItemId } });
      await db.purchaseOrder.deleteMany({ where: { id: x.purchaseOrderId } });
      await db.appointment.deleteMany({ where: { id: x.appointmentId } });
      await db.estimate.deleteMany({ where: { id: x.estimateId } });
      await db.demandeService.deleteMany({ where: { id: x.demandeServiceId } });
      await db.folder.deleteMany({ where: { id: x.folderId } });
      await db.resource.deleteMany({ where: { id: x.resourceId } });
      await db.vendor.deleteMany({ where: { id: x.vendorId } });
    });
  }
  extras.clear();
}

/**
 * beforeAll / afterAll des fichiers « objets » (à appeler APRÈS preparerBanc) : plan OPERATEUR pour les organisations
 * données (défaut : B), objets supplémentaires semés ; nettoyage avant le démontage du banc.
 */
export function preparerObjets(banc: () => Banc, ouvrir: (b: Banc) => OrgBanc[] = (b) => [b.B]): void {
  let monte: Banc | null = null;
  beforeAll(async () => {
    monte = banc();
    for (const o of ouvrir(monte)) await ouvrirTout(monte, o.id);
    await semerExtras(monte);
  }, 180_000);
  afterAll(async () => {
    await nettoyerExtras(monte);
  }, 180_000);
}

// ── Lecture de la base (vérité) ─────────────────────────────────────────────────

type Delegue = {
  findUnique(a: unknown): Promise<unknown>;
  findMany(a: unknown): Promise<unknown[]>;
  count(a: unknown): Promise<number>;
};
const delegue = (org: string, modele: string): Delegue => {
  const d = (prismaPourOrg(prismaPlateforme, org) as unknown as Record<string, Delegue>)[modele];
  if (!d) throw new Error(`Modèle Prisma inconnu : ${modele}`);
  return d;
};

/** La ligne `id` de `modele` dans `org`, lue par le rôle propriétaire (RLS contourné) ; null si absente. */
export function lireLigne(org: string, modele: string, id: string): Promise<unknown> {
  return delegue(org, modele).findUnique({ where: { id } });
}

/** Nombre de lignes de `org` dont `champ` vaut `valeur` (rôle propriétaire : ce que la base contient VRAIMENT). */
export function compter(org: string, modele: string, champ: string, valeur: string): Promise<number> {
  return delegue(org, modele).count({ where: { [champ]: valeur } });
}

/**
 * Identifiants des lignes de `org` dont `champ` vaut `valeur` (rôle propriétaire). Sert à mesurer ce qu'UN appel a créé
 * ou modifié (différence avant / après) : un simple compte global attribuerait à un cas les lignes laissées par un cas
 * précédent qui vise le même parent. Ligne sans `id` (clé composée) : son JSON.
 */
export async function idsDe(org: string, modele: string, champ: string, valeur: string): Promise<string[]> {
  const lignes = (await delegue(org, modele).findMany({ where: { [champ]: valeur } })) as Record<string, unknown>[];
  return lignes.map((l) => (typeof l.id === "string" ? l.id : texteDe(l)));
}

// ── Réponses ────────────────────────────────────────────────────────────────────

/** JSON lisible de n'importe quoi (Decimal, Date, BigInt, Buffer). */
export function texteDe(v: unknown): string {
  try {
    return JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x)) ?? String(v);
  } catch {
    return String(v);
  }
}

export interface Issue {
  /** true = la demande a été refusée (exception, notFound, null, { ok:false }, statut HTTP ≥ 400, ou critère du cas). */
  refuse: boolean;
  /** Résumé pour le message d'échec. */
  resume: string;
  /** Tout ce que B a reçu (valeur, message d'erreur, corps HTTP) + les sortants capturés pendant l'appel. */
  texte: string;
}

/** Classe une valeur rendue par une action ; `refusSi` remplace le critère par défaut (ex. compteur à 0). */
export function issueDe(r: ResultatAppel<unknown>, refusSi?: (v: unknown) => boolean): Issue {
  if (!r.ok) return { refuse: true, resume: `exception : ${r.message.slice(0, 200)}${r.introuvable ? " (notFound)" : ""}${r.redirection ? ` (redirection ${r.redirection})` : ""}`, texte: r.message };
  const v = r.valeur as unknown;
  const texte = texteDe(v);
  let refuse: boolean;
  if (refusSi) refuse = refusSi(v);
  else if (v === null || v === undefined || v === false) refuse = true;
  else if (Array.isArray(v)) refuse = v.length === 0;
  else if (typeof v === "object") {
    const o = v as { ok?: unknown; error?: unknown };
    refuse = o.ok === false || (o.ok === undefined && !!o.error);
  } else refuse = false;
  return { refuse, resume: `rendu : ${texte.slice(0, 240)}`, texte };
}

export function issueRoute(r: ReponseRoute): Issue {
  if (r.erreur) return { refuse: true, resume: `exception : ${r.erreur.message.slice(0, 200)}`, texte: r.erreur.message };
  return { refuse: r.status >= 400, resume: `HTTP ${r.status} : ${r.texte.slice(0, 240)}`, texte: r.texte };
}

/** Appelle l'action `nom` du module chargé, en tant que propriétaire de B dans B ; les sortants capturés vont dans le texte. */
export async function agirCommeB(b: Banc, charger: () => Promise<Record<string, unknown>>, nom: string, args: unknown[], refusSi?: (v: unknown) => boolean): Promise<Issue> {
  const mod = await charger();
  const fn = mod[nom] as ((...a: unknown[]) => Promise<unknown>) | undefined;
  if (typeof fn !== "function") throw new Error(`Export « ${nom} » absent du module (signature changée ?).`);
  viderSortants();
  const issue = issueDe(await appelerAction(b.B.utilisateurs.proprietaire, b.B.id, fn, ...args), refusSi);
  const s = await sortants();
  viderSortants();
  return s.length ? { ...issue, texte: `${issue.texte}\n[sortants] ${texteDe(s)}` } : issue;
}

/** Appelle une route en tant que propriétaire de B (session de B). */
export async function routeCommeB(b: Banc, methode: string, chemin: string, corps?: unknown): Promise<Issue> {
  viderSortants();
  const issue = issueRoute(await appelerRoute(methode, chemin, { utilisateur: b.B.utilisateurs.proprietaire, org: b.B.id, corps }));
  const s = await sortants();
  viderSortants();
  return s.length ? { ...issue, texte: `${issue.texte}\n[sortants] ${texteDe(s)}` } : issue;
}

// ── Fuites ──────────────────────────────────────────────────────────────────────

/** Tout ce qui identifie une donnée de `o` : marqueur, id de l'organisation, ids semés, courriels, montant témoin. */
export function jetonsEtrangers(b: Banc, o: OrgBanc): string[] {
  const t = etiquetteDe(o).toLowerCase();
  // L'id de l'organisation seulement s'il est aléatoire (« org_principale » est une constante connue de tout le code).
  const j = new Set<string>([o.marqueur, ...(o.id.length > 12 ? [o.id] : []), `client-${t}-${b.suffixe}@test.local`, `st-${t}-${b.suffixe}@test.local`, `fournisseur-${t}-${b.suffixe}@test.local`]);
  for (const v of Object.values(o.donnees)) if (typeof v === "string" && v.length >= 8) j.add(v);
  for (const u of Object.values(o.utilisateurs)) j.add(u.email);
  const x = extras.get(o.id);
  if (x) {
    for (const [k, v] of Object.entries(x)) if (typeof v === "string" && v.length >= 8 && k !== "purchaseOrderNumero") j.add(v);
    j.add(x.montantTemoin);
  }
  return [...j];
}

/** Jetons de A et de Exemple présents dans `texte` (vide = aucune fuite). */
export function fuites(b: Banc, texte: string, orgs: OrgBanc[] = [b.A, b.rose]): string[] {
  const trouves: string[] = [];
  for (const o of orgs) for (const j of jetonsEtrangers(b, o)) if (texte.includes(j)) trouves.push(`${etiquetteDe(o)}:${j}`);
  return trouves;
}

/**
 * Comme `fuites`, sans les jetons que B a lui-même fournis dans sa demande (ids visés) : une réponse qui répète l'id
 * reçu (« Compte introuvable (<id>) », `{ ok, id }`) ne révèle rien que B ne savait déjà.
 */
export function fuitesHors(b: Banc, texte: string, fournis: string[], orgs: OrgBanc[] = [b.A, b.rose]): string[] {
  return fuites(b, texte, orgs).filter((f) => !fournis.includes(f.slice(f.indexOf(":") + 1)));
}

/** FormData d'un formulaire (valeurs tableau = champ répété). */
export function fd(champs: Record<string, string | string[] | undefined | null>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(champs)) {
    if (v === undefined || v === null) continue;
    for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  }
  return f;
}

/** Suffixe court aléatoire (noms uniques des objets créés par un test). */
export const unique = (): string => randomBytes(3).toString("hex");
