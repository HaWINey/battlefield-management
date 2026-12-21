/**
 * Audit « 2e organisation » — BANC D'ESSAI partagé des tests d'isolation (src/audit-isolation/LISEZMOI.md).
 *
 * monterBanc() crée, sur la base JETABLE de scripts/tests-integration.sh (refus sinon) :
 *  - le plan TEST_MINIMAL (crm, soumissions, mcp ; tout le reste désactivé ; limites très basses) ;
 *  - A « ZZ-TEST-Alpha-<suffixe> » (plan BETA) et B « ZZ-TEST-Bravo-<suffixe> » (plan TEST_MINIMAL), créées par la VRAIE
 *    création d'entreprise (lib/organisation/creation.ts : plan comptable, taxes, séquences, politiques de prix) ;
 *  - Exemple (org_principale, opératrice) telle que la base jetable la fournit (créée par les migrations ; upsert de secours) ;
 *  - dans A, B et Exemple : un propriétaire (ADMIN), un employé de terrain (FIELD), un sous-traitant du portail
 *    (SOUS_TRAITANT) ; plus UN utilisateur membre de A (ADMIN) ET de B (OFFICE) ;
 *  - dans A, B et Exemple : une ligne de chaque grand module (DonneesOrg), textes marqués « ZZ-TEST-<Org>-<suffixe> ».
 * Exemple : la base jetable ne contient que ce que posent les migrations et les autres fichiers de test ; on y sème TOUJOURS
 * notre propre jeu marqué (ids connus), effacé par demonterBanc(). C'est une base jetable : rien de réel n'est touché.
 *
 * Suffixe aléatoire par fichier : plusieurs fichiers de test tournent l'un après l'autre sur la même base sans se gêner.
 * Idempotent dans un fichier : un 2e appel rend le même banc.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll } from "vitest";
import type { Role } from "@prisma/client";
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { creerOrganisation } from "@/lib/organisation/creation";
import { viderCacheAppartenance } from "@/lib/organisation/session";
import { attribuerPlan, creerPlan, modifierPlan, type DonneesPlan } from "@/lib/acces/administration";
import { invaliderDroits } from "@/lib/acces/droits";
import { CLES_FONCTIONS, type CleFonction, type CleLimite } from "@/lib/acces/fonctions";
import { CHART_ACCOUNTS } from "@/lib/accounting/chart";
import { nouvelleCle, stockage } from "@/lib/storage";
import { journal } from "@/lib/journal";
import { installerFiletFetch, retirerFiletFetch, verifierBaseJetable } from "./aides";

// ── Plan TEST_MINIMAL ───────────────────────────────────────────────────────────

export const CODE_PLAN_MINIMAL = "TEST_MINIMAL";
/** Seules fonctions incluses dans TEST_MINIMAL (toutes les autres clés de FEATURES : false). */
export const FONCTIONS_PLAN_MINIMAL: readonly CleFonction[] = ["crm", "soumissions", "mcp"];
/** Limites de TEST_MINIMAL (toutes les clés de LIMITES). */
export const LIMITES_PLAN_MINIMAL: Record<CleLimite, number> = {
  stockageGo: 1,
  utilisateurs: 2,
  iaBudgetMensuelUsd: 1,
  iaAppelsParJour: 5,
  scrapingRequetesParJour: 5,
  courrielsParJour: 5,
  textosParMois: 5,
  tailleMaxFichierMo: 1,
  historiquePages: 0,
  historiqueBudgetUsd: 0,
};

// ── Types ───────────────────────────────────────────────────────────────────────

export interface UtilisateurBanc {
  id: string;
  email: string;
  nom: string;
  /** User.role (GLOBAL, table de plateforme). */
  roleGlobal: Role;
  /** Rôle du Membership par organisation (orgId → rôle). */
  roles: Record<string, Role>;
  /** Compte du portail : son sous-traitant (dans l'organisation qui l'a créé). */
  sousTraitantId: string | null;
}

export interface UtilisateursOrg {
  /** Propriétaire : Membership ADMIN (User.role ADMIN). Peut obtenir un jeton MCP. */
  proprietaire: UtilisateurBanc;
  /** Employé de terrain : Membership FIELD (User.role FIELD). */
  terrain: UtilisateurBanc;
  /** Sous-traitant du portail : User.role SOUS_TRAITANT, sousTraitantId = donnees.sousTraitantId, Membership SOUS_TRAITANT. */
  sousTraitant: UtilisateurBanc;
}

/** Ids des objets semés dans UNE organisation (tous portent le marqueur de l'organisation dans un champ texte). */
export interface DonneesOrg {
  clientId: string;
  leadId: string;
  /** Soumission (Quote, BROUILLON) du client et du lead. */
  quoteId: string;
  quoteNumero: string;
  /** Modèle de contrat INACTIF (version ≥ 900000) et contrat de la soumission (ContratSoumission). */
  contratModeleId: string;
  contratSoumissionId: string;
  projectId: string;
  projectNumero: string;
  /** Tâche du Gantt (ScheduleTask) du projet. */
  scheduleTaskId: string;
  /** À-faire (Todo) du projet, assigné à l'employé de terrain. */
  todoId: string;
  /** Dépense (Expense, compte 5000 / banque 1000). */
  expenseId: string;
  /** Facture client (Invoice, BROUILLON). */
  invoiceId: string;
  /** Écriture de journal (BROUILLON, 2 lignes équilibrées 1000 / 5000). */
  journalEntryId: string;
  /** Document du projet + fichier réel sur le stockage de test (clé `documentCle`, contenu = marqueur). */
  documentId: string;
  documentCle: string;
  /** Fiche de pièce (FichePiece CUISINE) et un relevé (MesurePrise RUBAN). */
  fichePieceId: string;
  mesurePriseId: string;
  /** Configurateur 3D (scène minimale NON validée) et son partage (lien public `/…/configurateur/<jeton>`). */
  configurateurId: string;
  configurateurPartageId: string;
  configurateurJeton: string;
  vehicleId: string;
  /** Canal de chat interne (propriétaire + terrain membres) et un message du propriétaire. */
  chatCanalId: string;
  chatMessageId: string;
  /** Notification (cloche) du propriétaire. */
  notificationId: string;
  /** Job planifié ANNULÉ, runAt en 2099 (jamais exécuté par le répartiteur). */
  scheduledJobId: string;
  /** Reçu scanné (RecuScan, statut LU) lié au document. */
  recuScanId: string;
  sousTraitantId: string;
  /** Sous-traitant attitré au projet (portail). */
  attributionSousTraitantId: string;
  /** Comptes 1000 (banque) et 5000 (matériaux) de l'organisation. */
  compteBanqueId: string;
  compteDepenseId: string;
}

export interface OrgBanc {
  id: string;
  nom: string;
  /** Texte présent dans les objets semés de cette organisation : le trouver dans une réponse vue par une autre = fuite. */
  marqueur: string;
  /** Code du plan à la fin du montage (BETA, TEST_MINIMAL, OPERATEUR). */
  planCode: string | null;
  utilisateurs: UtilisateursOrg;
  donnees: DonneesOrg;
}

export interface Banc {
  suffixe: string;
  /** true = suite lancée avec RLS_APP=1 (application en crm_app). */
  rls: boolean;
  /** Compte de test SUPERADMIN sans aucun Membership : auteur des créations / plans (journal). */
  superviseur: UtilisateurBanc;
  planMinimalId: string;
  A: OrgBanc;
  B: OrgBanc;
  rose: OrgBanc;
  /** Membre de A (Membership ADMIN) ET de B (Membership OFFICE) ; User.role ADMIN. */
  membreDesDeux: UtilisateurBanc;
  /** Dossier du stockage local de test (UPLOAD_DIR, STORAGE_DRIVER=local). */
  dossierStockage: string;
}

// ── État du fichier ─────────────────────────────────────────────────────────────

let enCours: Promise<Banc> | null = null;
let banc: Banc | null = null;
let suffixeFichier = "";
const neuves: string[] = [];
const utilisateursCrees: string[] = [];
const ENV_TOUCHEES = ["UPLOAD_DIR", "STORAGE_DRIVER", "AUTH_SECRET", "AUTH_URL", "OPENROUTER_API_KEY"] as const;
const envAvant: Partial<Record<(typeof ENV_TOUCHEES)[number], string | undefined>> = {};

const suffixe = (): string => (suffixeFichier ||= `${Date.now().toString(36)}${randomBytes(3).toString("hex")}`);

/** Banc monté (après monterBanc / dans un test de preparerBanc). */
export function bancCourant(): Banc {
  if (!banc) throw new Error("Banc non monté : appeler monterBanc() (ou preparerBanc()) d'abord.");
  return banc;
}

/** Monte le banc (une seule fois par fichier de test). */
export function monterBanc(): Promise<Banc> {
  enCours ??= monter().then((b) => (banc = b));
  return enCours;
}

/**
 * Enregistre beforeAll (garde + filet fetch + montage) et afterAll (démontage) ; rend un accesseur du banc.
 *   const banc = preparerBanc();  it("…", () => banc().A.id)
 */
export function preparerBanc(): () => Banc {
  beforeAll(async () => {
    verifierBaseJetable();
    installerFiletFetch();
    await monterBanc();
  }, 180_000);
  afterAll(async () => {
    await demonterBanc();
    retirerFiletFetch();
  }, 180_000);
  return bancCourant;
}

// ── Montage ─────────────────────────────────────────────────────────────────────

async function monter(): Promise<Banc> {
  verifierBaseJetable();
  const sfx = suffixe();
  for (const c of ENV_TOUCHEES) envAvant[c] = process.env[c];
  const dossierStockage = await mkdtemp(path.join(tmpdir(), "banc-isolation-"));
  process.env.UPLOAD_DIR = dossierStockage;
  process.env.STORAGE_DRIVER = "local";
  process.env.AUTH_SECRET ??= "secret-de-test-du-banc-d-isolation";
  process.env.AUTH_URL ??= "https://crm.example.com";
  // Le filet fetch intercepte OpenRouter : une clé factice laisse les chemins d'IA aller jusqu'à l'appel (capturé).
  process.env.OPENROUTER_API_KEY ??= "cle-de-test-du-banc";

  await prismaPlateforme.organization.upsert({ where: { id: ORG_OPERATEUR_ID }, update: {}, create: { id: ORG_OPERATEUR_ID, nom: "Exemple (test)", estOperateur: true } });
  await assurerModeleComptable();

  const superviseur = await creerUtilisateur("superviseur", "ZZ superviseur", "SUPERADMIN");
  const par = { id: superviseur.id, name: superviseur.nom };
  const planMinimalId = await assurerPlanMinimal();

  // Propriétaires d'abord (creerOrganisation exige un compte existant), puis les deux entreprises par la VRAIE création.
  const propA = await creerUtilisateur("a-proprietaire", `ZZ-TEST-Alpha-${sfx} propriétaire`, "ADMIN");
  const propB = await creerUtilisateur("b-proprietaire", `ZZ-TEST-Bravo-${sfx} propriétaire`, "ADMIN");
  const nomA = `ZZ-TEST-Alpha-${sfx}`;
  const nomB = `ZZ-TEST-Bravo-${sfx}`;
  const A = (await creerOrganisation({ nom: nomA, proprietaireId: propA.id, par })).organizationId;
  const B = (await creerOrganisation({ nom: nomB, proprietaireId: propB.id, par })).organizationId;
  neuves.push(A, B);
  propA.roles[A] = "ADMIN";
  propB.roles[B] = "ADMIN";
  await attribuerPlan(B, planMinimalId, par);

  const propOperatrice = await creerUtilisateur("rose-proprietaire", `ZZ-TEST-Exemple-${sfx} propriétaire`, "ADMIN");
  await adherer(propOperatrice, ORG_OPERATEUR_ID, "ADMIN");

  // Membre des deux : Membership créés directement (B dépasse alors sa limite de 2 utilisateurs, voulu : voir LISEZMOI).
  const membreDesDeux = await creerUtilisateur("a-et-b", `ZZ membre de Alpha et Bravo ${sfx}`, "ADMIN");
  await adherer(membreDesDeux, A, "ADMIN");
  await adherer(membreDesDeux, B, "OFFICE");

  const orgA = await peupler(A, nomA, "Alpha", propA);
  const orgB = await peupler(B, nomB, "Bravo", propB);
  const rose = await peupler(ORG_OPERATEUR_ID, (await prismaPlateforme.organization.findUniqueOrThrow({ where: { id: ORG_OPERATEUR_ID } })).nom, "Exemple", propOperatrice);

  invaliderDroits();
  viderCacheAppartenance();
  return { suffixe: sfx, rls: !!process.env.DATABASE_URL_APP, superviseur, planMinimalId, A: orgA, B: orgB, rose, membreDesDeux, dossierStockage };
}

/** Le modèle de plan comptable (AccountTemplate) est vide sur une base jetable neuve : creerOrganisation l'exige. */
async function assurerModeleComptable(): Promise<void> {
  if ((await prismaPlateforme.accountTemplate.count()) > 0) return;
  await prismaPlateforme.accountTemplate.createMany({
    data: CHART_ACCOUNTS.map((a) => ({ numero: a.numero, nom: a.nom, type: a.type, sousType: a.sousType, soldeNormal: a.soldeNormal, actif: a.actif ?? true })),
    skipDuplicates: true,
  });
}

/** Plan TEST_MINIMAL créé, ou remis à son contenu attendu s'il existe déjà (laissé en base entre les fichiers). */
async function assurerPlanMinimal(): Promise<string> {
  const donnees: DonneesPlan = {
    code: CODE_PLAN_MINIMAL,
    nom: "Test minimal (audit d'isolation)",
    description: "Banc d'isolation : crm, soumissions, mcp seulement ; limites très basses.",
    features: Object.fromEntries(CLES_FONCTIONS.map((c) => [c, FONCTIONS_PLAN_MINIMAL.includes(c)])),
    limites: { ...LIMITES_PLAN_MINIMAL },
    illimite: false,
    actif: true,
  };
  const existant = await prisma.plan.findUnique({ where: { code: CODE_PLAN_MINIMAL }, select: { id: true } });
  if (existant) {
    await modifierPlan(existant.id, donnees);
    return existant.id;
  }
  return creerPlan(donnees);
}

async function creerUtilisateur(cle: string, nom: string, roleGlobal: Role, sousTraitantId?: string): Promise<UtilisateurBanc> {
  const email = `zz-${suffixe()}-${cle}@test.local`.toLowerCase();
  const u = await prisma.user.create({
    data: { email, name: nom, passwordHash: "x", role: roleGlobal, ...(sousTraitantId ? { sousTraitantId } : {}) },
    select: { id: true },
  });
  utilisateursCrees.push(u.id);
  return { id: u.id, email, nom, roleGlobal, roles: {}, sousTraitantId: sousTraitantId ?? null };
}

async function adherer(u: UtilisateurBanc, organizationId: string, role: Role): Promise<void> {
  await prisma.membership.create({ data: { userId: u.id, organizationId, role } });
  u.roles[organizationId] = role;
}

/** Comptes 1000 et 5000 de l'organisation (déjà là après creerOrganisation ; créés au besoin chez Exemple). */
async function compte(org: string, numero: "1000" | "5000"): Promise<string> {
  const a = CHART_ACCOUNTS.find((c) => c.numero === numero)!;
  const r = await prismaPourOrg(prisma, org).account.upsert({
    where: { organizationId_numero: { organizationId: org, numero } },
    update: {},
    create: { organizationId: org, numero, nom: a.nom, type: a.type, sousType: a.sousType, soldeNormal: a.soldeNormal, actif: true },
    select: { id: true },
  });
  return r.id;
}

/** Utilisateurs (terrain, sous-traitant) + un objet de chaque grand module dans `org`. */
async function peupler(org: string, nom: string, etiquette: string, proprietaire: UtilisateurBanc): Promise<OrgBanc> {
  const sfx = suffixe();
  const m = `ZZ-TEST-${etiquette}-${sfx}`;
  const t = etiquette.toLowerCase();
  const db = prismaPourOrg(prisma, org);

  const st = await db.sousTraitant.create({ data: { organizationId: org, nom: `Sous-traitant ${m}`, specialite: "plomberie", email: `st-${t}-${sfx}@test.local` } });
  const terrain = await creerUtilisateur(`${t}-terrain`, `Terrain ${m}`, "FIELD");
  await adherer(terrain, org, "FIELD");
  const sousTraitant = await creerUtilisateur(`${t}-sous-traitant`, `Portail ${m}`, "SOUS_TRAITANT", st.id);
  await adherer(sousTraitant, org, "SOUS_TRAITANT");

  const client = await db.client.create({ data: { organizationId: org, name: `Client ${m}`, email: `client-${t}-${sfx}@test.local`, phone: "418-555-0101" } });
  const lead = await db.lead.create({ data: { organizationId: org, title: `Lead ${m}`, clientId: client.id, description: `Demande ${m}`, phone: "418-555-0102", assignedToId: proprietaire.id } });
  const quoteNumero = `SOU-ZZ-${sfx}-${t}`;
  const quote = await db.quote.create({ data: { organizationId: org, numero: quoteNumero, titre: `Soumission ${m}`, clientId: client.id, leadId: lead.id, notes: m } });
  const modele = await db.contratModele.create({ data: { organizationId: org, version: 900000 + Math.floor(Math.random() * 99999), actif: false } });
  const contrat = await db.contratSoumission.create({ data: { organizationId: org, quoteId: quote.id, modeleId: modele.id, choix: { marqueur: m } } });
  const projectNumero = `PRJ-ZZ-${sfx}-${t}`;
  const projet = await db.project.create({ data: { organizationId: org, numero: projectNumero, name: `Projet ${m}`, clientId: client.id } });
  await db.quote.update({ where: { id: quote.id }, data: { projectId: projet.id } });
  const tache = await db.scheduleTask.create({ data: { organizationId: org, projectId: projet.id, nom: `Tâche ${m}`, dateDebut: new Date("2027-01-11T13:00:00Z"), dateFin: new Date("2027-01-12T21:00:00Z") } });
  const todo = await db.todo.create({ data: { organizationId: org, titre: `À faire ${m}`, projectId: projet.id, clientId: client.id, assignedToId: terrain.id, createdById: proprietaire.id } });

  const compteBanqueId = await compte(org, "1000");
  const compteDepenseId = await compte(org, "5000");
  const depense = await db.expense.create({ data: { organizationId: org, numero: `DEP-ZZ-${sfx}-${t}`, compteId: compteDepenseId, compteBanqueId, montant: "12.34", projectId: projet.id, note: `Dépense ${m}` } });
  const facture = await db.invoice.create({ data: { organizationId: org, numero: `FAC-ZZ-${sfx}-${t}`, clientId: client.id, projectId: projet.id, total: "100.00", sousTotal: "100.00", notes: `Facture ${m}` } });
  const ecriture = await db.journalEntry.create({ data: { organizationId: org, numero: `EJ-ZZ-${sfx}-${t}`, date: new Date("2027-01-15T17:00:00Z"), description: `Écriture ${m}` } });
  await db.journalLine.createMany({
    data: [
      { organizationId: org, journalEntryId: ecriture.id, accountId: compteDepenseId, debit: "50.00", credit: "0" },
      { organizationId: org, journalEntryId: ecriture.id, accountId: compteBanqueId, debit: "0", credit: "50.00" },
    ],
  });

  const documentCle = await avecOrganisation(org, async () => {
    const cle = await nouvelleCle(`zz-banc-${sfx}-${t}.txt`);
    await stockage().put(cle, Buffer.from(`Document ${m}`), "text/plain");
    return cle;
  });
  const document = await db.document.create({ data: { organizationId: org, nom: `Document ${m}.txt`, cheminFichier: documentCle, type: "text/plain", taille: Buffer.byteLength(`Document ${m}`), projectId: projet.id } });

  const fiche = await db.fichePiece.create({ data: { organizationId: org, type: "CUISINE", nom: `Cuisine ${m}`, clientId: client.id, leadId: lead.id, projectId: projet.id, notes: m } });
  const mesure = await db.mesurePrise.create({ data: { organizationId: org, ficheId: fiche.id, cible: "mur-1", mm: 3000, source: "RUBAN", suite: `suite-${sfx}`, prisLe: new Date(), cleClient: `zz-${sfx}-${t}-${randomBytes(4).toString("hex")}`, texteBrut: m } });
  const configurateur = await db.configurateur.create({ data: { organizationId: org, titre: `Configurateur ${m}`, scene: { client: { titre: `Configurateur ${m}` }, marqueur: m }, clientId: client.id, leadId: lead.id, projectId: projet.id, ficheId: fiche.id, creeParId: proprietaire.id } });
  const configurateurJeton = `zz${randomBytes(20).toString("hex")}`;
  const partage = await db.configurateurPartage.create({ data: { organizationId: org, configurateurId: configurateur.id, token: configurateurJeton, versionFigee: 1 } });
  const vehicule = await db.vehicle.create({ data: { organizationId: org, nom: `Camion ${m}`, numeroUnite: `ZZ-${sfx}-${t}` } });

  const canal = await db.chatCanal.create({ data: { organizationId: org, type: "CANAL", nom: `canal-${t}-${sfx}`, creeParId: proprietaire.id } });
  for (const u of [proprietaire, terrain]) await db.chatMembre.create({ data: { organizationId: org, canalId: canal.id, userId: u.id } });
  const message = await db.chatMessage.create({ data: { organizationId: org, canalId: canal.id, texte: `Message ${m}`, auteurId: proprietaire.id } });
  const notification = await db.notification.create({ data: { organizationId: org, userId: proprietaire.id, type: "TEST_ISOLATION", titre: `Notification ${m}`, corps: m } });
  const job = await db.scheduledJob.create({ data: { organizationId: org, type: "AUDIT_ISOLATION", status: "CANCELLED", runAt: new Date("2099-01-01T12:00:00Z"), payload: { marqueur: m, banc: true } } });
  const recu = await db.recuScan.create({ data: { organizationId: org, statut: "LU", documentId: document.id, nomFichier: `recu-${t}.txt`, typeFichier: "text/plain", texte: `Reçu ${m}`, soumisParId: proprietaire.id } });
  const attribution = await db.attributionSousTraitant.create({ data: { organizationId: org, projectId: projet.id, sousTraitantId: st.id, debutAcces: new Date("2026-01-01T12:00:00Z") } });

  const plan = await prismaPlateforme.organization.findUniqueOrThrow({ where: { id: org }, select: { plan: { select: { code: true } } } });
  return {
    id: org,
    nom,
    marqueur: m,
    planCode: plan.plan?.code ?? null,
    utilisateurs: { proprietaire, terrain, sousTraitant },
    donnees: {
      clientId: client.id, leadId: lead.id, quoteId: quote.id, quoteNumero, contratModeleId: modele.id, contratSoumissionId: contrat.id,
      projectId: projet.id, projectNumero, scheduleTaskId: tache.id, todoId: todo.id, expenseId: depense.id, invoiceId: facture.id,
      journalEntryId: ecriture.id, documentId: document.id, documentCle, fichePieceId: fiche.id, mesurePriseId: mesure.id,
      configurateurId: configurateur.id, configurateurPartageId: partage.id, configurateurJeton, vehicleId: vehicule.id,
      chatCanalId: canal.id, chatMessageId: message.id, notificationId: notification.id, scheduledJobId: job.id, recuScanId: recu.id,
      sousTraitantId: st.id, attributionSousTraitantId: attribution.id, compteBanqueId, compteDepenseId,
    },
  };
}

/**
 * Entreprise NEUVE, créée par la vraie création (plan BETA) et rien d'autre : pour constater ce qu'elle reçoit. Effacée
 * par demonterBanc(). Rend son id et son propriétaire (Membership ADMIN).
 */
export async function creerCompagnieNeuve(etiquette = "Neuve"): Promise<{ id: string; nom: string; proprietaire: UtilisateurBanc }> {
  verifierBaseJetable();
  await assurerModeleComptable();
  const n = neuves.length;
  const proprietaire = await creerUtilisateur(`neuve-${n}`, `ZZ-TEST-${etiquette}-${suffixe()} propriétaire`, "ADMIN");
  const nom = `ZZ-TEST-${etiquette}-${suffixe()}-${n}`;
  const id = (await creerOrganisation({ nom, proprietaireId: proprietaire.id, par: { id: proprietaire.id, name: proprietaire.nom } })).organizationId;
  neuves.push(id);
  proprietaire.roles[id] = "ADMIN";
  return { id, nom, proprietaire };
}

// ── Démontage ───────────────────────────────────────────────────────────────────

const auMieux = async (quoi: string, f: () => Promise<unknown>): Promise<void> => {
  try {
    await f();
  } catch (e) {
    journal.warn(`[banc d'isolation] nettoyage incomplet (${quoi}) : ${(e as Error).message.split("\n").slice(-2).join(" ").slice(0, 300)} — base jetable, sans conséquence.`);
  }
};

/** Efface les lignes de Exemple semées par le banc (Exemple n'est jamais supprimée). */
async function nettoyerOperatrice(d: DonneesOrg): Promise<void> {
  const db = prismaPourOrg(prisma, ORG_OPERATEUR_ID);
  await auMieux("Exemple : stockage", () => avecOrganisation(ORG_OPERATEUR_ID, () => stockage().delete(d.documentCle)));
  await auMieux("Exemple : comptabilité", async () => {
    await db.journalEntry.deleteMany({ where: { id: d.journalEntryId } });
    await db.invoice.deleteMany({ where: { id: d.invoiceId } });
    await db.expense.deleteMany({ where: { id: d.expenseId } });
  });
  await auMieux("Exemple : modules", async () => {
    await db.recuScan.deleteMany({ where: { id: d.recuScanId } });
    await db.scheduledJob.deleteMany({ where: { id: d.scheduledJobId } });
    await db.notification.deleteMany({ where: { id: d.notificationId } });
    await db.chatCanal.deleteMany({ where: { id: d.chatCanalId } });
    await db.configurateur.deleteMany({ where: { id: d.configurateurId } });
    await db.fichePiece.deleteMany({ where: { id: d.fichePieceId } });
    await db.vehicle.deleteMany({ where: { id: d.vehicleId } });
    await db.document.deleteMany({ where: { id: d.documentId } });
    await db.attributionSousTraitant.deleteMany({ where: { id: d.attributionSousTraitantId } });
    await db.todo.deleteMany({ where: { id: d.todoId } });
    await db.contratSoumission.deleteMany({ where: { id: d.contratSoumissionId } });
    await db.contratModele.deleteMany({ where: { id: d.contratModeleId } });
    await db.quote.deleteMany({ where: { id: d.quoteId } });
    await db.project.deleteMany({ where: { id: d.projectId } });
    await db.lead.deleteMany({ where: { id: d.leadId } });
    await db.client.deleteMany({ where: { id: d.clientId } });
    await db.sousTraitant.deleteMany({ where: { id: d.sousTraitantId } });
  });
}

/** Supprime une entreprise de test ; d'abord les lignes dont la clé étrangère est RESTRICT (factures, dépenses, écritures). */
async function supprimerOrganisation(org: string): Promise<void> {
  if (org === ORG_OPERATEUR_ID) return;
  const db = prismaPourOrg(prisma, org);
  await auMieux(`${org} : comptabilité`, async () => {
    await db.journalEntry.deleteMany({});
    await db.invoice.deleteMany({});
    await db.expense.deleteMany({});
  });
  await auMieux(`${org} : organisation`, () => prismaPlateforme.organization.delete({ where: { id: org } }));
}

/** Efface tout ce que le banc a créé (A, B, entreprises neuves, utilisateurs, objets de Exemple, fichiers) ; garde TEST_MINIMAL. */
export async function demonterBanc(): Promise<void> {
  const b = banc;
  if (b) await nettoyerOperatrice(b.rose.donnees);
  for (const org of neuves.splice(0)) await supprimerOrganisation(org);
  await auMieux("utilisateurs", () => prismaPlateforme.user.deleteMany({ where: { id: { in: utilisateursCrees.splice(0) } } }));
  if (b) await auMieux("dossier de stockage", () => rm(b.dossierStockage, { recursive: true, force: true }));
  for (const c of ENV_TOUCHEES) {
    if (!(c in envAvant)) continue;
    if (envAvant[c] === undefined) delete process.env[c];
    else process.env[c] = envAvant[c];
  }
  invaliderDroits();
  viderCacheAppartenance();
  banc = null;
  enCours = null;
}
