import { lireAffichagePrix } from "@/lib/soumission-affichage-prix";
import type { AjustementLigne } from "@/lib/estimate/types";
import { journal } from "@/lib/journal";
/**
 * Outils exposés au connecteur MCP « Battlefield ». Chaque outil = un nom, une
 * description, un schéma JSON d'entrée et un handler côté serveur (accès Prisma
 * complet — l'endpoint /api/mcp est protégé par jeton). Lecture + actions sûres.
 */

import { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { RAISONS_PERTE } from "@/lib/leads/perdu";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { sendQuoteCore } from "@/lib/send-quote-core";
import { publicInvoiceUrl, publicQuoteUrl, publicSignUrl, publicSignUrlApercuEquipe } from "@/lib/public-link";
import { CONCEPTION, FORMAT, GARANTIE, NOUVEAU_PROJET, PROJET_ID, choixEnVigueur, choixMcp } from "@/lib/mcp/choix-soumission";
import { acteurMcp } from "@/lib/mcp/acteur";
import { getDashboardData } from "@/server/dashboard";
import { toE164 } from "@/lib/scrapers/normalize";
import { nextSequence, reverseEntryTx } from "@/lib/accounting/posting";
import { refusPaiement, resteDu } from "@/lib/accounting/garde-paiement";
import { avecNumeroDevis, messageEchecCreationDevis } from "@/lib/devis-numero";
import { postExpenseTx, postBillTx, postPaymentEmisTx, postInvoiceTx, postPaymentRecuTx } from "@/lib/accounting/documents";
import { EXPENSE_CATEGORIES } from "@/lib/receipt-ai";
import { computeTotals, lineMontant, TPS_RATE, FACTEUR_TTC } from "@/lib/taxes";
import { computeTotaux } from "@/lib/accounting/tax";
import { COLONNE_SECRETE, REFUS_SANS_LECTURE_SEULE, TABLES_INTERDITES, urlLectureSeule, verifierRequete } from "@/lib/mcp/sql-lecture";
import { REFUS_ORGANISATION, executerRequeteSql, requeteSqlPermise } from "@/lib/mcp/requete-sql";
import { OUTILS_MARKETING } from "@/lib/mcp/outils-marketing";
import { OUTILS_CATALOGUE } from "@/lib/mcp/outils-catalogue";
import { CONTENU_PDF, OUTILS_ESTIMATION, appliquerContenuPdf } from "@/lib/mcp/outils-estimation";
import { OUTILS_PAP } from "@/lib/mcp/outils-pap";
import { OUTILS_CHATBOT } from "@/lib/mcp/outils-chatbot";
import { FRAIS_FIXES_PAR_TYPE, FRAIS_FIXES_REPLI, LOCATION, MARKUP, MATERIAUX_CONNUS, REPAS_JOUR, TAUX_HORAIRE, coutReelFraisFixesPour, fraisFixesPour } from "@/lib/soumission-pricing";
import { membreParNom, fixerSuiviTache, suiviSuitResponsable, noterReglage, formatJourQuebec } from "@/lib/reglages-rapides";
import { resumeVuesSoumission } from "@/lib/soumission-vues";

/** list_price_items hors opératrice : la grille du code est celle de Exemple. */
export const ERREUR_GRILLE_OPERATRICE =
  "Grille de prix propre à l'opératrice : non disponible pour cette entreprise. Utilisez materiaux_estimateur (bibliothèque d'estimation de l'entreprise) et sa politique de prix.";

/**
 * Client Prisma de `requete_sql` : rôle Postgres mcp_readonly (DATABASE_URL_MCP_READONLY), JAMAIS le client
 * principal (rôle crm, superutilisateur). Absent → null → l'outil refuse (fail closed).
 */
let clientSql: { url: string; client: PrismaClient } | null = null;
export function clientLectureSeule(env: Record<string, string | undefined> = process.env): PrismaClient | null {
  const url = urlLectureSeule(env);
  if (!url) return null;
  if (!clientSql || clientSql.url !== url) clientSql = { url, client: new PrismaClient({ datasourceUrl: url }) };
  return clientSql.client;
}

export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  handler: (args: Record<string, unknown>) => Promise<unknown>;
  /** Refusé (et caché de tools/list) pour tout appel venu d'Internet : serveur / réseau privé seulement. */
  privateOnly?: boolean;
}

const s = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** Ajustements manuels reçus par le MCP (estimateur V2) → AjustementLigne (le moteur valide motif et valeur). */
function lireAjustements(v: unknown, par: string | null = null): AjustementLigne[] {
  if (!Array.isArray(v)) return [];
  return v.slice(0, 50).map((x: Record<string, unknown>) => {
    const type = s(x.type).toUpperCase() === "PRIX" ? "PRIX" : s(x.type).toUpperCase() === "MATERIAU" ? "MATERIAU" : "TACHE";
    const champ = (["heures", "quantite", "prixUnitaire", "montant"].includes(s(x.champ)) ? s(x.champ) : type === "TACHE" ? "heures" : type === "PRIX" ? "montant" : "quantite") as AjustementLigne["champ"];
    return { type, ref: type === "PRIX" ? "LIGNE" : s(x.ref), champ, valeur: Number(x.valeur), motif: s(x.motif).slice(0, 300), par, le: new Date().toISOString() };
  });
}
const num = (v: unknown): number | undefined => (typeof v === "number" && isFinite(v) ? v : undefined);
const r2 = (n: number): number => Math.round(n * 100) / 100;
const D = (v: number) => new Prisma.Decimal(r2(v));
const pad = (n: number) => String(n).padStart(6, "0");

/** Écritures activées ? (MCP_WRITE_ENABLED=false pour verrouiller en lecture seule.) */
function writesEnabled(): boolean {
  return (process.env.MCP_WRITE_ENABLED ?? "true").toLowerCase() !== "false";
}

/**
 * Auteur des fiches et écritures créées par le connecteur. D'abord l'utilisateur du jeton (vérifié par serveur.ts,
 * membre de l'entreprise du jeton) ; sinon (outil exécuté après approbation, hors d'un appel MCP) un administrateur
 * ACTIF de l'entreprise en cours. Avant : le premier SUPERADMIN trouvé, toutes entreprises confondues.
 */
export async function systemUserId(): Promise<string> {
  const acteur = acteurMcp();
  if (acteur?.id) return acteur.id;
  const organizationId = await getOrgId();
  for (const role of ["SUPERADMIN", "ADMIN"] as const) {
    const m = await prisma.membership.findFirst({ where: { organizationId, actif: true, role, user: { active: true } }, orderBy: { createdAt: "asc" }, select: { userId: true } });
    if (m) return m.userId;
  }
  return "";
}

/**
 * Signature du connecteur écrite dans les DONNÉES (note d'un devis, auteur d'un envoi approuvé) : celle d'avant chez
 * l'opératrice ; neutre pour toute autre compagnie, avec le nom de l'approbateur réel (session de la page
 * Approbations) — audit 2e organisation, M8.
 */
async function signatureConnecteur(): Promise<{ note: string; auteurEnvoi: string }> {
  if ((await getOrgId()) === ORG_OPERATEUR_ID) return { note: "[via Jarvis]", auteurEnvoi: "Jarvis (approuvé par l'admin)" };
  const u = await (await import("@/lib/session")).currentUser().catch(() => undefined);
  return { note: "[via l'assistant]", auteurEnvoi: `l'assistant (approuvé par ${u?.name?.trim() || "un administrateur"})` };
}

/** Client Prisma de l'organisation active (étape 7, lot 3 : modèles comptables scopés). */
async function dbOrg() {
  return prismaPourOrg(prisma, await getOrgId());
}

/** Écritures sans pièce derrière : les seules que reverse_journal_entry contrepasse (L2B-26). */
const ECRITURES_SANS_PIECE: string[] = ["MANUEL", "OUVERTURE"];

/** Trouve un compte par numéro (ex. « 6100 », « 1000 »). */
async function compteParNumero(numero: string) {
  return (await dbOrg()).account.findFirst({ where: { numero }, select: { id: true, numero: true, nom: true } });
}

export const MCP_TOOLS: McpTool[] = [
  // ── Lecture ────────────────────────────────────────────────────────────────
  {
    name: "search_clients",
    description: "Recherche des clients par nom, courriel, téléphone ou ville. Retourne jusqu'à 20 résultats.",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string", description: "Terme de recherche" } },
      required: ["query"],
    },
    handler: async (a) => {
      const q = s(a.query);
      const rows = await (await prismaOrg()).db.client.findMany({
        where: {
          OR: [
            { name: { contains: q, mode: "insensitive" } },
            { email: { contains: q, mode: "insensitive" } },
            { phone: { contains: q } },
            { city: { contains: q, mode: "insensitive" } },
          ],
        },
        select: { id: true, name: true, email: true, phone: true, city: true, statut: true },
        take: 20,
        orderBy: { name: "asc" },
      });
      return { count: rows.length, clients: rows };
    },
  },
  {
    name: "list_leads",
    description: "Liste les leads (prospects clients), filtrable par étape et par type de travaux. Étapes : NOUVEAU, CONTACTE, APPEL_SANS_REPONSE, RDV_BOOKE, SOUMISSION_A_FAIRE (visite faite, soumission à préparer), PROPOSITION_3D (plan 3D et matériaux proposés, on attend les choix du client), SOUMISSION (soumission envoyée), CORRECTION_SOUMISSION, EN_ATTENTE, PAS_SUR, PLUS_TARD, A_RELANCER, GAGNE, EN_COURS, FINI, PERDU. Types de départ : TERRASSEMENT, CUISINE, SALLE_DE_BAIN, AUTRE_INTERIEUR (AUCUN = non classé). Chaque lead a son temps dans l'étape : joursDansEtape (estime = vrai si la date vient d'avant l'historique du 2026-12-02), urgence (ok | bientot | retard) et raisonRetard. « Qui est le plus urgent ? » = parUrgence: true.",
    inputSchema: {
      type: "object",
      properties: {
        stage: { type: "string", description: "Filtre d'étape (optionnel)" },
        parUrgence: { type: "boolean", description: "Trier du plus urgent au moins urgent (en retard d'abord, puis le plus vieux dans son étape) au lieu du plus récent." },
        typeTravaux: { type: "string", description: "Filtre de type de travaux : code du type (ex. TERRASSEMENT) ou AUCUN (optionnel)" },
        limit: { type: "number", description: "Max de résultats (défaut 25)" },
      },
    },
    handler: async (a) => {
      const stage = s(a.stage);
      // Type de travaux (plan 18, T1.6) : filtre par code, AUCUN = non classé.
      const type = s(a.typeTravaux)?.toUpperCase();
      const rows = await (await prismaOrg()).db.lead.findMany({
        where: {
          ...(stage ? { stage: stage as never } : {}),
          ...(type ? (type === "AUCUN" ? { categorieTravauxId: null } : { categorieTravaux: { code: type } }) : {}),
        },
        select: {
          id: true, title: true, stage: true, phone: true, city: true, valeurEstimee: true, rdvAt: true, createdAt: true,
          source: true, description: true, qualificationData: true, address: true, postalCode: true, details: true,
          categorieTravaux: { select: { code: true, libelle: true } },
          activities: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
          todos: { where: { statut: { not: "FAIT" }, titre: { startsWith: "📞" } }, select: { echeance: true }, orderBy: { echeance: "asc" }, take: 1 },
        },
        orderBy: { createdAt: "desc" },
        // Tri par urgence : on lit toute la sélection (500 au plus), puis on coupe après le tri.
        take: a.parUrgence === true ? 500 : (num(a.limit) ?? 25),
      });
      const { detailsPourAffichage, detailsEnTexte, resumeCompact } = await import("@/lib/leads/details");
      const { CLE_REGLAGE_SEUILS, debutEtapeHistorique, etatEtape, lireSeuils } = await import("@/lib/tableau-bord/regles");
      const { reglagesDe } = await import("@/lib/reglages");
      const [chg, seuilsBruts] = await Promise.all([
        rows.length ? (await prismaOrg()).db.leadEtapeChangement.findMany({ where: { leadId: { in: rows.map((r) => r.id) } }, select: { leadId: true, de: true, le: true } }) : [],
        reglagesDe(await getOrgId()).lire(CLE_REGLAGE_SEUILS),
      ]);
      const seuils = lireSeuils(seuilsBruts);
      const maintenant = new Date();
      const temps = new Map(rows.map((r) => {
        const { depuis, estime } = debutEtapeHistorique(chg.filter((c) => c.leadId === r.id), r.createdAt, r.activities[0]?.createdAt ?? null);
        return [r.id, { ...etatEtape({ stage: r.stage, depuis, rdvAt: r.rdvAt, rappelLe: r.todos[0]?.echeance ?? null }, maintenant, seuils), estime }];
      }));
      const tries = a.parUrgence === true
        ? rows.filter((r) => temps.get(r.id)!.niveau).sort((x, y) => temps.get(y.id)!.urgence - temps.get(x.id)!.urgence).slice(0, num(a.limit) ?? 25)
        : rows;
      return {
        count: tries.length,
        leads: tries.map(({ description, qualificationData, details, address, postalCode, categorieTravaux, activities: _a, todos: _t, ...r }) => {
          const t = temps.get(r.id)!;
          // Demande structurée (type, budget, quand, lieu, réponses du formulaire) au lieu du texte brut.
          const d = detailsPourAffichage({ ...r, description, qualificationData, details, address, postalCode });
          return {
            ...r, valeurEstimee: r.valeurEstimee ? Number(r.valeurEstimee) : null, demande: resumeCompact(d), details: detailsEnTexte(d),
            typeTravaux: categorieTravaux ? { code: categorieTravaux.code, libelle: categorieTravaux.libelle } : null,
            joursDansEtape: t.jours, estime: t.estime, urgence: t.niveau, raisonRetard: t.raison,
          };
        }),
      };
    },
  },
  {
    name: "list_projects",
    description: "Liste les projets/chantiers, filtrable par statut (PLANIFIE, EN_COURS, EN_PAUSE, TERMINE, ANNULE).",
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string", description: "Filtre de statut (optionnel)" },
        limit: { type: "number", description: "Max de résultats (défaut 25)" },
      },
    },
    handler: async (a) => {
      const status = s(a.status);
      const rows = await (await prismaOrg()).db.project.findMany({
        where: status ? { status: status as never } : {},
        select: { id: true, name: true, status: true, budget: true, dateDebut: true, dateFin: true, paye: true, address: true, city: true, lat: true, lng: true, client: { select: { name: true } } },
        orderBy: { updatedAt: "desc" },
        take: num(a.limit) ?? 25,
      });
      return { count: rows.length, projects: rows.map((r) => ({ ...r, budget: r.budget ? Number(r.budget) : null, client: r.client?.name ?? null })) };
    },
  },
  {
    name: "get_project",
    description:
      "DOSSIER COMPLET d'un projet en un seul appel : fiche, coûts et marge, factures, soumissions du projet (numéro, statut, total), plan (démarrage, à-faire), Gantt résumé (barres avec dates et avancement, chemin critique, surcharges), liste d'achat, budget prévu vs réel et conception 3D signée (version du configurateur figée à la signature : version, soumission, lien, récapitulatif des choix). Listes plafonnées (« et N autres ») : le détail par gantt_taches, projet_plan, liste_achat, budget_projet ; une barre par gantt.tache.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
    handler: async (a) => {
      const id = s(a.id);
      const p = await (await prismaOrg()).db.project.findUnique({
        where: { id },
        select: { id: true, name: true, status: true, budget: true, address: true, city: true, dateDebut: true, dateFin: true, paye: true, client: { select: { name: true } }, responsable: { select: { name: true } }, attenteDe: true, attenteNote: true, attenteDepuis: true, priorite: true, renduFinalId: true },
      });
      if (!p) return { error: "Projet introuvable" };
      const [bills, expenses, invoices] = await Promise.all([
        (await dbOrg()).bill.findMany({ where: { projectId: id, statut: { not: "BROUILLON" } }, select: { sousTotal: true } }),
        (await dbOrg()).expense.findMany({ where: { projectId: id }, select: { montant: true } }),
        (await dbOrg()).invoice.findMany({ where: { projectId: id }, select: { numero: true, total: true, statut: true } }),
      ]);
      const billsCost = bills.reduce((t, b) => t + Number(b.sousTotal), 0);
      const expCost = expenses.reduce((t, e) => t + Number(e.montant), 0);
      // Revenu = factures clients, sinon soumission acceptée + avenants. Jamais Project.budget (coût prévu).
      const revenu = await (await import("@/lib/projects/revenu")).revenuProjet(id);
      // Dossier (lot 3.5) : mêmes lectures que projet_plan, gantt_taches et budget_projet, résumées et plafonnées.
      const [{ lirePlanProjet }, { lireBudgetProjet }, { getProjectSchedule }, resume] = await Promise.all([
        import("@/lib/projects/lecture"), import("@/lib/projects/budget"), import("@/lib/schedule-data"), import("@/lib/mcp/gantt-resume"),
      ]);
      const [plan, budget, planning, soumissions] = await Promise.all([
        lirePlanProjet(id),
        lireBudgetProjet(id),
        getProjectSchedule(id),
        (await dbOrg()).quote.findMany({ where: { projectId: id }, select: { id: true, numero: true, status: true, total: true, signedAt: true }, orderBy: { createdAt: "desc" }, take: 11 }),
      ]);
      const conception = await (await import("@/lib/configurateur-3d/serveur/signature")).signaturesDeProjet(id).catch(() => []);
      const plafond = resume.plafonner(soumissions.map((q) => ({ id: q.id, numero: q.numero, statut: q.status, total: Number(q.total), signeeLe: q.signedAt?.toISOString().slice(0, 10) ?? null })), 10);
      return {
        project: { ...p, budget: p.budget ? Number(p.budget) : null, client: p.client?.name ?? null },
        revenuHT: revenu?.montant ?? 0,
        sourceRevenu: revenu?.libelle ?? "aucune soumission acceptée",
        couts: { fournisseurs: billsCost, depenses: expCost, total: billsCost + expCost },
        margeEstimee: Math.round(((revenu?.montant ?? 0) - (billsCost + expCost)) * 100) / 100,
        factures: invoices.map((i) => ({ numero: i.numero, total: Number(i.total), statut: i.statut })),
        soumissions: soumissions.length > 10 ? { liste: plafond.liste, autres: "et d'autres (list_quotes avec projectId)" } : plafond,
        ...(plan ? resume.resumePlan(plan) : {}),
        gantt: resume.resumeGantt(planning),
        conception3dSignee: conception.map((c) => ({ version: c.version, soumission: c.avenantId ? null : c.numero, avenant: c.avenantId ? c.numero : null, pageTerrain: `/m/conception/${id}`, signeeLe: c.signeeLe, configurateurId: c.configurateurId, lien: c.lien, recapitulatif: c.recapitulatif.split("\n"), images: c.imageDocumentIds.length + (c.planDocumentId ? 1 : 0) })),
        budgetPrevuReel: budget
          ? { source: budget.source, coutPrevu: budget.coutPrevu, coutReel: budget.coutReel, coutReelPostesBudgetes: budget.coutReelPostesBudgetes, prixVenteHT: budget.prixVenteHT, margePrevue: budget.margePrevue, margePrevuePct: budget.margePrevuePct, margeReellePct: budget.margeReellePct }
          : null,
      };
    },
  },
  {
    name: "get_quote",
    description: "Lit une soumission au complet en un appel (lecture seule) : numéro, titre interne, statut, client, lead, projet, validité, notes, totaux, lignes {id, description, quantite, prixUnitaire, montant, role (BASE incluse / CHOIX une par groupe / AJOUT au choix), groupe, requiert (numéros d'options dont au moins une est requise), parDefaut}, montants {source (configure = rôles posés ; deduit = déduits du texte, À CONFIRMER par devis.optionsConfigurer ; simple ; unique ; forfait), aConfirmer, min, recommande, max, signe} (total = montant SIGNÉ si signée, sinon celui de la configuration recommandée), l'estimation d'origine (estimation.id → detail_estimation / estimations.modifierEtRegenerer), les choix en vigueur (versements, garantie, option recommandée, prix des options sur la page de signature, rabais de signature), les liens (signature, PDF) et combien de fois le client a ouvert son lien (ouverturesClient). Changer une ligne : devis.modifierLigne ; aperçu de l'envoi : devis.apercuEnvoi.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "Id ou numéro de la soumission" } },
      required: ["id"],
    },
    handler: async (a) => {
      const key = s(a.id);
      if (!key) return { error: "id requis" };
      const qBrut = await (await prismaOrg()).db.quote.findFirst({
        where: { OR: [{ id: key }, { numero: key }] },
        select: {
          id: true, numero: true, titre: true, status: true, dateValidite: true, notes: true, sousTotal: true, tps: true, tvq: true, total: true,
          signedAt: true, signedName: true, createdAt: true, affichagePrixOptions: true, aiDraft: true,
          client: { select: { id: true, name: true } },
          lead: { select: { id: true, title: true, stage: true } },
          project: { select: { id: true, name: true, status: true } },
          lignes: { select: { id: true, description: true, quantite: true, prixUnitaire: true, montant: true, role: true, groupe: true, requiert: true, parDefaut: true }, orderBy: { ordre: "asc" } },
        },
      });
      if (!qBrut) return { error: `Soumission ${key} introuvable` };
      // Plan 24 : rôles en vigueur (posés ou déduits) et plage de montants selon les options.
      const { contexteOptions } = await import("@/lib/soumissions/selection-publique");
      const { calculerMontants } = await import("@/lib/soumissions/montants");
      const ctxOpt = contexteOptions(qBrut.lignes, qBrut.aiDraft);
      const plage = calculerMontants(ctxOpt.lignes, { structure: ctxOpt.structure, recommandee: ctxOpt.recommandee, versements: ctxOpt.versements, rabais: ctxOpt.rabais });
      const resume = (t: { ht: number; ttc: number; acompte: number; ids: string[] }) => ({ ht: t.ht, ttc: t.ttc, acompte: t.acompte, lignes: t.ids });
      const roleDe = new Map(ctxOpt.regles.options.map((o) => [o.id, o]));
      const montants = {
        source: ctxOpt.regles.source, aConfirmer: plage.aConfirmer,
        min: resume(plage.min), recommande: resume(plage.recommande), max: resume(plage.max),
        signe: qBrut.signedAt ? { ht: Number(qBrut.sousTotal), ttc: Number(qBrut.total) } : null,
      };
      const vues = await resumeVuesSoumission(qBrut.id);
      const { db } = await prismaOrg();
      // Choix en vigueur (dernière génération) + rabais de signature (résumé seulement ; détail : devis.rabaisSignatureEtat).
      const { aiDraft, affichagePrixOptions, ...q } = qBrut;
      const estimation = await db.estimate.findFirst({ where: { quoteId: q.id }, select: { id: true, titre: true, statut: true, version: true, renduFinalId: true } });
      const entreprise = await db.organizationSettings.findFirst({ select: { affichagePrixOptions: true } });
      const rabais = await (await import("@/lib/devis-rabais")).etatRabaisDevis(q.id);
      const choix = { ...choixEnVigueur(aiDraft, affichagePrixOptions, entreprise?.affichagePrixOptions), rabaisSignature: rabais ? { etat: rabais.etat, resume: rabais.resume } : null };
      // Non signée : les totaux = configuration recommandée (jamais la somme de toutes les options). Signée : montant signé.
      const r = plage.recommande;
      const totauxLus = !qBrut.signedAt && (ctxOpt.regles.source === "configure" || ctxOpt.regles.source === "deduit")
        ? { sousTotal: r.ht, tps: r.tps, tvq: r.tvq, total: r.ttc }
        : { sousTotal: Number(q.sousTotal), tps: Number(q.tps), tvq: Number(q.tvq), total: Number(q.total) };
      return { ...q, choix, ...totauxLus, estimation, montants, lignes: q.lignes.map((l) => { const r = roleDe.get(l.id); return { id: l.id, description: l.description, quantite: Number(l.quantite), prixUnitaire: Number(l.prixUnitaire), montant: Number(l.montant), role: r?.role ?? null, groupe: r?.groupe ?? null, requiert: r?.requiert ?? [], parDefaut: r?.parDefaut ?? false }; }), lienSignature: publicSignUrl(q.id), lienApercuEquipe: publicSignUrlApercuEquipe(q.id), lienPdf: publicQuoteUrl(q.id), pdfInterne: (await import("@/lib/notify-admin")).lienCrm(`/api/fichiers/soumission/${q.id}`), ouverturesClient: { nombre: vues.nombre, derniere: vues.derniere, appareil: vues.vues[0]?.appareil ?? null } };
    },
  },
  {
    name: "list_quotes",
    description: "Liste les devis/soumissions, filtrable par statut (BROUILLON, ENVOYE, ACCEPTE, REFUSE, EXPIRE), par client (clientId : les siennes et celles de ses leads), par lead (leadId) ou par projet (projectId).",
    inputSchema: {
      type: "object",
      properties: { status: { type: "string" }, clientId: { type: "string" }, leadId: { type: "string" }, projectId: { type: "string" }, limit: { type: "number" } },
    },
    handler: async (a) => {
      const status = s(a.status);
      const rows = await (await prismaOrg()).db.quote.findMany({
        where: {
          ...(status ? { status: status as never } : {}),
          ...(s(a.clientId) ? { OR: [{ clientId: s(a.clientId) }, { lead: { clientId: s(a.clientId) } }] } : {}),
          ...(s(a.leadId) ? { leadId: s(a.leadId) } : {}),
          ...(s(a.projectId) ? { projectId: s(a.projectId) } : {}),
        },
        select: { id: true, numero: true, titre: true, status: true, total: true, createdAt: true, leadId: true, projectId: true, client: { select: { name: true } } },
        orderBy: { createdAt: "desc" },
        take: num(a.limit) ?? 25,
      });
      return { count: rows.length, quotes: rows.map((r) => ({ ...r, total: Number(r.total), client: r.client?.name ?? null })) };
    },
  },
  {
    name: "list_bills_due",
    description:
      "Factures fournisseurs (à payer) échues ou à échéance prochaine. Inclut les statuts A_PAYER et EN_RETARD seulement (BROUILLON = pas encore comptabilisée, PAYEE et ANNULEE = rien à payer) et exclut celles dont les paiements couvrent déjà le total. days = fenêtre en jours à partir d'aujourd'hui (défaut 14, max 90) ; includeOverdue (défaut true) ajoute les échéances déjà dépassées. Triées par date d'échéance. Montants en dollars (total, paye, solde) ET en cents entiers (totalCents, payeCents, soldeCents). Lecture seule : ne paie rien.",
    inputSchema: {
      type: "object",
      properties: {
        days: { type: "number", description: "Fenêtre en jours (défaut 14, max 90)" },
        includeOverdue: { type: "boolean", description: "Inclure les factures en retard (défaut true)" },
      },
    },
    handler: async (a) => {
      const days = Math.min(90, Math.max(0, Math.floor(num(a.days) ?? 14)));
      const includeOverdue = a.includeOverdue === false ? false : true;
      const limite = new Date(Date.now() + days * 86_400_000);
      const rows = await (await dbOrg()).bill.findMany({
        where: {
          statut: { in: ["A_PAYER", "EN_RETARD"] },
          dateEcheance: includeOverdue ? { lte: limite } : { gte: new Date(Date.now() - 86_400_000), lte: limite },
        },
        select: {
          id: true, numero: true, numeroFournisseur: true, dateEcheance: true, statut: true, total: true,
          vendor: { select: { nom: true } },
          payments: { where: { sens: "EMIS" }, select: { montant: true } },
          lignes: { select: { compte: { select: { numero: true, nom: true } } }, orderBy: { ordre: "asc" } },
        },
        orderBy: { dateEcheance: "asc" },
        take: 200,
      });
      const bills = rows
        .map((r) => {
          const totalCents = Math.round(Number(r.total) * 100);
          const payeCents = r.payments.reduce((sum, p) => sum + Math.round(Number(p.montant) * 100), 0);
          const soldeCents = totalCents - payeCents;
          return {
            id: r.id,
            numero: r.numero,
            numeroFournisseur: r.numeroFournisseur,
            vendor: r.vendor?.nom ?? null,
            dateEcheance: r.dateEcheance,
            statut: r.statut,
            // Compte(s) de dépense des lignes, ex. « 5000 Matériaux » (distincts, dans l'ordre des lignes).
            compte: [...new Set(r.lignes.map((l) => `${l.compte.numero} ${l.compte.nom}`))].join(", ") || null,
            total: totalCents / 100,
            paye: payeCents / 100,
            solde: soldeCents / 100,
            totalCents,
            payeCents,
            soldeCents,
          };
        })
        .filter((b) => b.soldeCents > 0);
      return { count: bills.length, days, includeOverdue, bills };
    },
  },
  {
    name: "list_receivables",
    description:
      "Comptes clients : factures CLIENT non payées ou partiellement payées (statuts ENVOYEE et EN_RETARD avec un solde > 0 ; BROUILLON = pas encore envoyée, PAYEE et ANNULEE exclues). " +
      "Par défaut, seulement celles en retard (échéance dépassée ; sans date d'échéance, la date de facture compte comme échéance). " +
      "includeNotDue=true ajoute celles pas encore échues ; days_overdue_min = minimum de jours de retard. " +
      "Montants en dollars (total, paid, balance) ET en cents entiers (totalCents, paidCents, balanceCents). daysOverdue < 0 = pas encore échue. " +
      "lien = lien public signé du PDF de la facture (pour un rappel au client). Triées par retard décroissant. Lecture seule : n'envoie rien, n'encaisse rien.",
    inputSchema: {
      type: "object",
      properties: {
        days_overdue_min: { type: "number", description: "Minimum de jours de retard (ex. 15). Défaut : 1 (en retard), ou aucun minimum si includeNotDue." },
        includeNotDue: { type: "boolean", description: "Inclure les factures pas encore échues (défaut false)." },
      },
    },
    handler: async (a) => {
      const includeNotDue = a.includeNotDue === true;
      const minRaw = num(a.days_overdue_min);
      const min = minRaw !== undefined ? Math.floor(minRaw) : includeNotDue ? null : 1;
      // « Aujourd'hui » au Québec ; les dates de facture sont stockées à midi : on lit leur partie date.
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(new Date());
      const ymd = (d: Date) => d.toISOString().slice(0, 10);
      const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
      const rows = await (await dbOrg()).invoice.findMany({
        where: { statut: { in: ["ENVOYEE", "EN_RETARD"] } },
        select: {
          id: true, numero: true, date: true, dateEcheance: true, statut: true, total: true,
          client: { select: { id: true, name: true, email: true, phone: true } },
          project: { select: { id: true, name: true } },
          payments: { where: { sens: "RECU" }, select: { montant: true } },
        },
        orderBy: { date: "asc" },
        take: 500,
      });
      const receivables = rows
        .map((r) => {
          const totalCents = Math.round(Number(r.total) * 100);
          const paidCents = r.payments.reduce((sum, p) => sum + Math.round(Number(p.montant) * 100), 0);
          const balanceCents = totalCents - paidCents;
          const due = ymd(r.dateEcheance ?? r.date);
          return {
            id: r.id,
            numero: r.numero,
            statut: r.statut,
            client: { id: r.client.id, name: r.client.name, email: r.client.email, phone: r.client.phone },
            date: ymd(r.date),
            dateEcheance: r.dateEcheance ? ymd(r.dateEcheance) : null,
            total: totalCents / 100,
            paid: paidCents / 100,
            balance: balanceCents / 100,
            totalCents,
            paidCents,
            balanceCents,
            daysOverdue: daysBetween(due, today),
            project: r.project ? { id: r.project.id, name: r.project.name } : null,
            // Lien public signé de la facture (PDF) : à mettre dans un rappel au client, jamais le montant.
            lien: publicInvoiceUrl(r.id),
          };
        })
        .filter((i) => i.balanceCents > 0 && (min === null || i.daysOverdue >= min))
        .sort((x, y) => y.daysOverdue - x.daysOverdue);
      const totalBalanceCents = receivables.reduce((sum, i) => sum + i.balanceCents, 0);
      return { count: receivables.length, today, daysOverdueMin: min, includeNotDue, totalBalanceCents, receivables };
    },
  },
  {
    name: "get_client",
    description: "DOSSIER COMPLET d'un client en un seul appel : coordonnées, notes, contacts, réglages rapides (responsable, en attente de, prochain suivi, priorité), 15 dernières entrées de « Notes et appels », ses leads, ses projets, TOUTES ses soumissions (les siennes et celles de ses leads, avec le projet et l'estimation de chacune), ses estimations, ses planches de matériaux et ses rendus IA. Un client peut avoir plusieurs soumissions pour des projets différents : chaque soumission signée a son propre projet.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
    handler: async (a) => {
      const c = await (await prismaOrg()).db.client.findUnique({
        where: { id: s(a.id) },
        select: {
          id: true, name: true, type: true, email: true, phone: true, address: true, city: true, postalCode: true,
          notes: true, statut: true, emailOptOut: true, createdAt: true,
          // Réglages rapides (docs/plan/17)
          assignedTo: { select: { name: true } }, attenteDe: true, attenteNote: true, attenteDepuis: true,
          prochainSuiviLe: true, prochainSuiviNote: true, priorite: true,
          activities: { select: { type: true, contenu: true, createdAt: true, user: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 15 },
          contacts: true,
          leads: { select: { id: true, title: true, stage: true, createdAt: true, categorieTravaux: { select: { code: true, libelle: true } } }, orderBy: { createdAt: "desc" }, take: 10 },
          projects: { select: { id: true, name: true, status: true, dateDebut: true, dateFin: true, paye: true, renduFinalId: true }, orderBy: { updatedAt: "desc" }, take: 10 },
        },
      });
      if (!c) return { error: "Client introuvable" };
      const { db } = await prismaOrg();
      const leadIds = (await db.lead.findMany({ where: { clientId: c.id }, select: { id: true } })).map((l) => l.id);
      const duDossier = { OR: [{ clientId: c.id }, ...(leadIds.length ? [{ leadId: { in: leadIds } }] : [])] };
      const [quotes, estimations, planches, rendus] = await Promise.all([
        db.quote.findMany({ where: duDossier, select: { id: true, numero: true, titre: true, status: true, sousTotal: true, total: true, createdAt: true, signedAt: true, leadId: true, projectId: true }, orderBy: { createdAt: "desc" }, take: 40 }),
        db.estimate.findMany({ where: duDossier, select: { id: true, titre: true, statut: true, version: true, quoteId: true, leadId: true, renduIds: true, renduFinalId: true, plancheIds: true, updatedAt: true }, orderBy: { updatedAt: "desc" }, take: 40 }),
        db.plancheMateriaux.findMany({ where: duDossier, select: { id: true, nom: true, piece: true, gamme: true, avisStatut: true, renduIds: true, leadId: true, updatedAt: true }, orderBy: { updatedAt: "desc" }, take: 30 }),
        (await import("@/lib/rendus/lister")).rendusDuClient(c.id),
      ]);
      const estimationDe = new Map(estimations.filter((e) => e.quoteId).map((e) => [e.quoteId as string, e.id]));
      return {
        ...c,
        quotes: quotes.map((q) => ({ ...q, sousTotal: Number(q.sousTotal), total: Number(q.total), estimationId: estimationDe.get(q.id) ?? null })),
        estimations, planches, rendus: rendus.slice(0, 40).map((r) => ({ id: r.id, nom: r.nom, createdAt: r.createdAt, leadId: r.leadId })),
      };
    },
  },
  {
    name: "list_price_items",
    description:
      "Grille de prix interne de l'entreprise opératrice de la plateforme (lib/soumission-pricing) : matériaux (coût interne), location d'équipement, main-d'œuvre, frais fixes par jour PAR TYPE (extérieur / rénovation intérieure). " +
      "Prix vendu = coût interne × markup. Inclut les prix VALIDÉS des sous-traitants (prixSousTraitants, coût pour l'entreprise ; prefere = à utiliser). Filtre optionnel par mot-clé. " +
      "Pour toute autre entreprise : erreur ; utiliser materiaux_estimateur (bibliothèque d'estimation de l'entreprise).",
    inputSchema: { type: "object", properties: { query: { type: "string", description: "Mot-clé (optionnel)" } } },
    handler: async (a) => {
      // Grille codée en dur = celle de Exemple : jamais exposée à une autre organisation.
      if ((await getOrgId()) !== ORG_OPERATEUR_ID) return { error: ERREUR_GRILLE_OPERATRICE };
      const q = s(a.query).toLowerCase();
      const match = (nom: string) => !q || nom.toLowerCase().includes(q);
      return {
        markup: MARKUP,
        mainOeuvre: { tauxHoraire: TAUX_HORAIRE, repasParJour: REPAS_JOUR },
        // Frais fixes PAR TYPE de soumission (poste par poste) — jamais un total unique.
        fraisFixesParJour: {
          parType: Object.fromEntries(
            (Object.keys(FRAIS_FIXES_PAR_TYPE) as (keyof typeof FRAIS_FIXES_PAR_TYPE)[]).map((t) => {
              const f = fraisFixesPour(t);
              return [t, { total: f.total, postes: f.postes }];
            }),
          ),
          repliBrouillonsSansTaux: FRAIS_FIXES_REPLI,
          // COÛT RÉEL par jour pointé (rapport Prévu vs réel) — différent du taux d'estimation, exprès.
          coutReelPrevuVsReel: Object.fromEntries(
            (Object.keys(FRAIS_FIXES_PAR_TYPE) as (keyof typeof FRAIS_FIXES_PAR_TYPE)[]).map((t) => {
              const f = coutReelFraisFixesPour(t);
              return [t, { total: f.total, postes: f.postes }];
            }),
          ),
          regle:
            "Chaque option estimée porte son taux (fraisFixesParJour) selon le type de la soumission ; " +
            `une option sans taux (brouillon estimé avant le 2026-11-06) garde ${FRAIS_FIXES_REPLI} $/jour. ` +
            "coutReelPrevuVsReel = coût réel par jour pointé (Prévu vs réel) : en rénovation il dépasse le taux d'estimation, " +
            "parce qu'une partie de l'administration est volontairement absorbée (choix commercial) — ce n'est pas une erreur.",
        },
        materiaux: MATERIAUX_CONNUS.filter((m) => match(m.nom)).map((m) => ({ ...m, prixVendu: r2(m.prixUnitaire * MARKUP) })),
        location: Object.entries(LOCATION)
          .filter(([nom]) => match(nom))
          .map(([nom, t]) => ({ nom, ...t })),
        // Prix VALIDÉS des sous-traitants (demande de prix, 2026-11-07) : coût pour Exemple, avant taxes.
        // « prefere » = celui à utiliser dans les soumissions pour cette clé d'article.
        prixSousTraitants: (
          await (await prismaOrg()).db.prixSousTraitant.findMany({
            where: { statut: "VALIDE" },
            include: { sousTraitant: { select: { nom: true, specialite: true, gamme: true } } },
            orderBy: [{ prefere: "desc" }, { valideAt: "desc" }],
            take: 300,
          })
        )
          .filter((p) => match(`${p.libelle} ${p.cle ?? ""} ${p.sousTraitant.specialite}`))
          .map((p) => ({
            cle: p.cle, libelle: p.libelle, unite: p.unite,
            prix: p.prix === null ? null : Number(p.prix), prixMin: p.prixMin === null ? null : Number(p.prixMin), prixMax: p.prixMax === null ? null : Number(p.prixMax),
            note: p.note, prefere: p.prefere, sousTraitant: p.sousTraitant.nom, specialite: p.sousTraitant.specialite, gamme: p.sousTraitant.gamme,
            valideLe: p.valideAt?.toISOString().slice(0, 10) ?? null,
          })),
      };
    },
  },
  // ── Estimateur V2 (docs/plan/12-builder-soumission.md §11) ──────────────
  {
    name: "assemblages",
    description:
      "Estimateur V2 : liste des assemblages (recettes de travaux) avec leurs paramètres à mesurer, leur unité et leurs étapes client. " +
      "Sert à préparer un appel à `estimer`. Filtre optionnel par type (EXTERIEUR | RENOVATION_INTERIEURE) ou mot-clé. " +
      "Sans mot-clé : liste COURTE (code, nom, type, unité) ; avec `query`, ou `detail: true`, chaque assemblage vient avec ses paramètres et ses étapes client.",
    inputSchema: { type: "object", properties: { typeSoumission: { type: "string" }, query: { type: "string", description: "Mot dans le code ou le nom" }, detail: { type: "boolean", description: "Paramètres et étapes de tous les assemblages (réponse longue)" } } },
    handler: async (a) => {
      const { db } = await prismaOrg();
      const q = s(a.query).toLowerCase();
      const rows = await db.assembly.findMany({ where: { actif: true, ...(s(a.typeSoumission) ? { typeSoumission: s(a.typeSoumission) } : {}) }, orderBy: [{ code: "asc" }, { version: "desc" }] });
      const vus = new Set<string>();
      return rows
        .filter((r) => (vus.has(r.code) ? false : (vus.add(r.code), true)))
        .filter((r) => !q || `${r.code} ${r.nom}`.toLowerCase().includes(q))
        .map((r) =>
          q || a.detail === true
            ? { code: r.code, nom: r.nom, typeSoumission: r.typeSoumission, unite: r.uniteMesure, version: r.version, parametres: r.parametres, etapesClient: r.etapesClient }
            : { code: r.code, nom: r.nom, typeSoumission: r.typeSoumission, unite: r.uniteMesure },
        );
    },
  },
  {
    name: "estimer",
    description:
      "Estimateur V2 : calcule une soumission (tâches et heures, planification jour par jour, matériaux avec fournisseur et date du prix, équipement, " +
      "sous-traitance, coûts, prix, marge, taxes, forfait) à partir de lignes {assemblyCode, mesures}. N'enregistre RIEN. Les prix viennent du catalogue " +
      "(fournisseurs, listes de prix, sous-traitants validés) : jamais de prix inventé. Lire `bloquants` (mesure manquante, prix absent ou trop vieux, marge trop basse). " +
      "Matériau sans prix : chercher_produits puis lier_produit_materiau, ou ajustement prixUnitaire avec le prix donné par l'utilisateur. Heures prévues par l'utilisateur : ajustement TACHE/heures (ou recette TEMPS_HEURES). Rabais/supplément : ajustement PRIX/montant.",
    inputSchema: {
      type: "object",
      required: ["typeSoumission", "options"],
      properties: {
        typeSoumission: { type: "string", enum: ["EXTERIEUR", "RENOVATION_INTERIEURE"] },
        options: { type: "array", items: { type: "object", properties: { titre: { type: "string" }, inclusDansForfait: { type: "boolean" }, lignes: { type: "array", items: { type: "object", properties: { assemblyCode: { type: "string" }, mesures: { type: "object" }, ajustements: { type: "array", description: "Corrections manuelles de CETTE ligne (motif obligatoire) : {type:\"TACHE\", ref:<code tâche>, champ:\"heures\", valeur:<heures-personne>} ; {type:\"MATERIAU\", ref:<code matériau>, champ:\"quantite\"|\"prixUnitaire\", valeur} ; {type:\"PRIX\", ref:\"LIGNE\", champ:\"montant\", valeur:<$ + ou −>}", items: { type: "object", properties: { type: { type: "string", enum: ["TACHE", "MATERIAU", "PRIX"] }, ref: { type: "string" }, champ: { type: "string", enum: ["heures", "quantite", "prixUnitaire", "montant"] }, valeur: { type: "number" }, motif: { type: "string" } } } } } } } } } },
        facteurs: { type: "object", description: "ex. {\"ACCES\": \"difficile\", \"SOL\": \"roc\"}" },
        distanceKm: { type: "number" },
        tempsTrajetMin: { type: "number" },
        contingencePct: { type: "number" },
      },
    },
    handler: async (a) => {
      const { chargerCatalogue } = await import("@/lib/estimate/charger");
      const { estimer } = await import("@/lib/estimate/engine");
      const type = s(a.typeSoumission) === "RENOVATION_INTERIEURE" ? "RENOVATION_INTERIEURE" : "EXTERIEUR";
      const cat = await chargerCatalogue(type);
      const options = (Array.isArray(a.options) ? a.options : []).map((o: Record<string, unknown>, i: number) => ({
        numero: i + 1, titre: s(o.titre) || `Option ${i + 1}`, inclusDansForfait: o.inclusDansForfait !== false,
        lignes: (Array.isArray(o.lignes) ? o.lignes : []).map((l: Record<string, unknown>) => ({ assemblyCode: s(l.assemblyCode), mesures: (l.mesures ?? {}) as Record<string, number | string | boolean>, ajustements: lireAjustements(l.ajustements) })),
      }));
      const r = estimer(cat, {
        options, facteurs: (a.facteurs ?? {}) as Record<string, string>, maintenant: new Date().toISOString(),
        distanceKm: typeof a.distanceKm === "number" ? a.distanceKm : null, tempsTrajetMin: typeof a.tempsTrajetMin === "number" ? a.tempsTrajetMin : null,
        contingencePct: typeof a.contingencePct === "number" ? a.contingencePct : null,
      });
      // Calendrier jour par jour omis (volumineux) : jours, équipe et heures suffisent ici.
      return { ...r, options: r.options.map((o) => ({ ...o, planification: { ...o.planification, calendrier: undefined } })) };
    },
  },
  {
    name: "creer_estimation_brouillon",
    description:
      "Estimateur V2 : crée une estimation BROUILLON (rien n'est envoyé) avec ses options et lignes {assemblyCode, mesures}, la calcule et renvoie son lien " +
      "(/estimations/<id>) et le résumé des prix. Les mesures fournies sont marquées « à vérifier » si `aVerifier` est vrai. `leadId` OU `clientId` " +
      "(l'un des deux est obligatoire pour generer_soumission). Un client peut avoir plusieurs soumissions pour des projets différents : pour un NOUVEAU projet d'un " +
      "client déjà servi, passer `clientId` (pas le lead de l'ancien projet) — chaque soumission signée ouvre son propre projet. " +
      "`contenuPdf` (facultatif) : contenu du PDF détaillé (numéros d'options = ordre de `options`, à partir de 1), même forme que soumission.contenuModifier.",
    inputSchema: {
      type: "object",
      required: ["titre", "typeSoumission", "options"],
      properties: {
        titre: { type: "string" }, typeSoumission: { type: "string", enum: ["EXTERIEUR", "RENOVATION_INTERIEURE"] }, leadId: { type: "string" }, clientId: { type: "string" }, aVerifier: { type: "boolean" },
        options: { type: "array", items: { type: "object", properties: { titre: { type: "string" }, lignes: { type: "array", items: { type: "object", properties: { assemblyCode: { type: "string" }, mesures: { type: "object" }, ajustements: { type: "array", description: "Corrections manuelles de CETTE ligne (motif obligatoire) : {type:\"TACHE\", ref:<code tâche>, champ:\"heures\", valeur:<heures-personne>} ; {type:\"MATERIAU\", ref:<code matériau>, champ:\"quantite\"|\"prixUnitaire\", valeur} ; {type:\"PRIX\", ref:\"LIGNE\", champ:\"montant\", valeur:<$ + ou −>}", items: { type: "object", properties: { type: { type: "string", enum: ["TACHE", "MATERIAU", "PRIX"] }, ref: { type: "string" }, champ: { type: "string", enum: ["heures", "quantite", "prixUnitaire", "montant"] }, valeur: { type: "number" }, motif: { type: "string" } } } } } } } } } },
        facteurs: { type: "object" },
        contenuPdf: CONTENU_PDF,
      },
    },
    handler: async (a) => {
      const { db } = await prismaOrg();
      const type = s(a.typeSoumission) === "RENOVATION_INTERIEURE" ? "RENOVATION_INTERIEURE" : "EXTERIEUR";
      const versions = new Map((await db.assembly.findMany({ where: { actif: true }, select: { code: true, version: true }, orderBy: { version: "asc" } })).map((x) => [x.code, x.version]));
      const opts = (Array.isArray(a.options) ? a.options : []) as Record<string, unknown>[];
      const inconnus = opts.flatMap((o) => ((o.lignes as Record<string, unknown>[]) ?? []).map((l) => s(l.assemblyCode))).filter((c) => !versions.has(c));
      if (inconnus.length) return { error: `Assemblage(s) inconnu(s) : ${inconnus.join(", ")} — voir l'outil assemblages.` };
      const organizationId = await getOrgId();
      // Lead et client relus dans l'entreprise du jeton (un identifiant d'ailleurs est refusé).
      const leadId = s(a.leadId) ? (await db.lead.findUnique({ where: { id: s(a.leadId) }, select: { id: true } }))?.id ?? null : null;
      const clientId = s(a.clientId) ? (await db.client.findUnique({ where: { id: s(a.clientId) }, select: { id: true } }))?.id ?? null : null;
      if ((s(a.leadId) && !leadId) || (s(a.clientId) && !clientId)) return { error: "Lead ou client introuvable." };
      const e = await (await prismaOrg()).db.estimate.create({
        data: {
          organizationId,
          titre: s(a.titre).slice(0, 200) || "Estimation", typeSoumission: type, leadId, clientId, facteurs: (a.facteurs ?? {}) as Prisma.InputJsonValue,
          options: { create: opts.map((o, i) => ({ organizationId, numero: i + 1, titre: s(o.titre) || `Option ${i + 1}`, lignes: { create: ((o.lignes as Record<string, unknown>[]) ?? []).map((l, j) => ({ organizationId, assemblyCode: s(l.assemblyCode), assemblyVersion: versions.get(s(l.assemblyCode)) ?? 1, mesures: (l.mesures ?? {}) as Prisma.InputJsonValue, sourceMesure: a.aVerifier ? "IA" : "SAISIE", ordre: j + 1, ...(lireAjustements(l.ajustements, "Claude (connecteur)").length ? { ajustements: lireAjustements(l.ajustements, "Claude (connecteur)") as unknown as Prisma.InputJsonValue } : {}) })) } })) },
        },
        include: { options: { include: { lignes: true } } },
      });
      const { chargerCatalogue } = await import("@/lib/estimate/charger");
      const { estimer } = await import("@/lib/estimate/engine");
      const r = estimer(await chargerCatalogue(type), {
        options: e.options.map((o) => ({ numero: o.numero, titre: o.titre, inclusDansForfait: true, lignes: o.lignes.map((l) => ({ assemblyCode: l.assemblyCode, mesures: l.mesures as Record<string, number | string | boolean>, aConfirmer: l.sourceMesure === "IA", ajustements: (l.ajustements as AjustementLigne[] | null) ?? undefined })) })),
        facteurs: (e.facteurs as Record<string, string>) ?? {}, maintenant: new Date().toISOString(),
      });
      await (await prismaOrg()).db.estimate.update({ where: { id: e.id }, data: { resultat: r as unknown as Prisma.InputJsonValue, calculeLe: new Date(), statut: "CALCULE" } });
      // Plan 25 : contenu du PDF détaillé (mêmes champs que soumission.contenuModifier), au mieux : l'estimation existe déjà.
      const contenuPdf = await appliquerContenuPdf(e.id, a.contenuPdf).catch((err) => ({ erreur: (err as Error).message }));
      return {
        ...(contenuPdf ? { contenuPdf } : {}),
        id: e.id, lien: `/estimations/${e.id}`, verrouillable: r.verrouillable, forfait: r.forfait,
        options: r.options.map((o) => ({ numero: o.numero, titre: o.titre, prixAvantTaxes: o.prix.avantTaxes, total: o.prix.total, jours: o.planification.jours, margeBrutePct: o.prix.margeBrutePct, bloquants: o.bloquants })),
      };
    },
  },
  {
    name: "detail_estimation",
    description: "Estimateur V2 : détail d'une estimation (options, lignes et mesures, dernier calcul, soumission générée).",
    inputSchema: { type: "object", required: ["id"], properties: { id: { type: "string" } } },
    handler: async (a) => {
      const e = await (await prismaOrg()).db.estimate.findUnique({ where: { id: s(a.id) }, include: { options: { orderBy: { numero: "asc" }, include: { lignes: { orderBy: { ordre: "asc" } } } } } });
      if (!e) return { error: "Estimation introuvable" };
      return { ...e, resultat: e.resultat ? { ...(e.resultat as Record<string, unknown>), options: ((e.resultat as { options: Record<string, unknown>[] }).options ?? []).map((o) => ({ ...o, planification: { ...(o.planification as Record<string, unknown>), calendrier: undefined } })) } : null };
    },
  },
  {
    name: "generer_soumission",
    description:
      "Estimateur V2 : génère la SOUMISSION CLIENT d'une estimation, exactement comme le bouton « Générer la soumission client » du CRM " +
      "(PDF et DOCX à l'identité de l'entreprise, numéro SOU-, page de signature en ligne avec code QR). " +
      "Rien n'est envoyé : la soumission reste BROUILLON ; pour l'envoyer au client (courriel + texto avec le lien), appeler ensuite send_quote. " +
      "L'estimation RESTE MODIFIABLE tant que la soumission est un brouillon (elle se verrouille à l'envoi) : pour corriger, modifier_estimation puis regenerer_soumission " +
      "(même numéro SOU, même lien) — ne PAS rappeler generer_soumission (refusé : un brouillon existe déjà). " +
      "Choix facultatifs faits AVANT de générer : `versements` = modalités de paiement en % (2 à 4 versements, total 100 : [20,80], [30,70], [30,30,40]…), " +
      "`garantie` = { active, dureeMois, texte? } (ex. { active: true, dureeMois: 12 } → « Garantie de 1 an sur la main-d'œuvre » ; `texte` remplace la phrase ; défaut : celui de l'entreprise), " +
      "`garantie2ans` (ancien choix, true = 24 mois), `dateValidite` AAAA-MM-JJ (« Prix garanti jusqu'au … »), `recommandee` (numéro de l'option mise en avant), `gammes` (numéros des gammes à proposer), `affichagePrixOptions` (prix de chaque option sur la page de signature : AVANT_TAXES, TAXES_INCLUSES ou LES_DEUX ; défaut : réglage de l'entreprise), " +
      "`conception` (section « Votre conception » : vues 3D, image réaliste et récapitulatif des choix du configurateur 3D lié ; défaut : incluse s'il y en a un ; false = l'écarter). " +
      "`format` : « detaille » (format Essai, défaut pour la rénovation intérieure ; contenu par soumission.contenuModifier via executer_action_crm, sinon affichage simple propre) ou « simple » (gabarit d'avant, défaut pour l'extérieur). " +
      "`projetId` = « Ajout au projet » : la soumission s'ajoutera, À LA SIGNATURE, au plan de ce projet ACTIF du même client au lieu d'ouvrir un nouveau projet ; `nouveauProjet: true` = nouveau projet (défaut). Sans choix, `avertissements` dit si le client a déjà un projet actif. " +
      "L'estimation doit être rattachée à un lead ou un client et n'avoir aucun point bloquant.",
    inputSchema: {
      type: "object",
      required: ["estimationId"],
      properties: {
        estimationId: { type: "string" },
        gammes: { type: "array", items: { type: "number" }, description: "Numéros des options-gammes à proposer (défaut : toutes)" },
        versements: { type: "array", items: { type: "number" }, description: "Modalités de paiement en %, ex. [30, 30, 40]" },
        garantie: GARANTIE,
        conception: CONCEPTION,
        format: FORMAT,
        garantie2ans: { type: "boolean", description: "Ancien choix : garantie de 2 ans (garantie a priorité)" },
        dateValidite: { type: "string", description: "Date de validité AAAA-MM-JJ" },
        recommandee: { type: "number" },
        affichagePrixOptions: { type: "string", enum: ["AVANT_TAXES", "TAXES_INCLUSES", "LES_DEUX", ""], description: "Prix de chaque option sur la page de signature : AVANT_TAXES, TAXES_INCLUSES ou LES_DEUX ; vide = réglage de l'entreprise ; non fourni = inchangé" },
        projetId: PROJET_ID,
        nouveauProjet: NOUVEAU_PROJET,
      },
    },
    handler: async (a) => {
      if (!writesEnabled()) return { error: "Écritures désactivées (MCP_WRITE_ENABLED=false)." };
      const id = s(a.estimationId);
      if (!id) return { error: "estimationId requis" };
      const choix = choixMcp(a);
      const { genererSoumissionDepuisEstimation, erreurChoix } = await import("@/lib/estimate/generer-soumission");
      const err = erreurChoix(choix);
      if (err) return { error: err };
      const prix = a.affichagePrixOptions !== undefined ? lireAffichagePrix(a.affichagePrixOptions) : null;
      if (prix && "erreur" in prix) return { error: prix.erreur };
      const uid = await systemUserId();
      const r = await genererSoumissionDepuisEstimation(
        { id: uid, name: "Claude (connecteur)" },
        id,
        Array.isArray(a.gammes) ? (a.gammes as unknown[]).map(Number).filter(Number.isFinite) : undefined,
        choix,
      );
      if (!r.ok || !r.quoteId) return { error: r.error ?? "Génération impossible." };
      if (prix) await (await import("@/lib/devis-affichage-prix")).fixerAffichagePrixDevis({ id: uid, name: "Claude (connecteur)" }, r.quoteId, prix.valeur);
      return {
        ok: true,
        quoteId: r.quoteId,
        numero: r.numero,
        statut: "BROUILLON",
        lienSignature: publicSignUrl(r.quoteId),
        lienPdf: publicQuoteUrl(r.quoteId),
        avertissements: r.avertissements ?? [],
        projetALaSignature: r.ajoutAuProjet ? `Ajout au projet « ${r.ajoutAuProjet.nom} » (${r.ajoutAuProjet.id}) à la signature` : "Nouveau projet à la signature",
        suite: "Relire le PDF, puis send_quote(quoteId) pour l'envoyer au client (demande approuvée par un administrateur dans le CRM).",
      };
    },
  },
  {
    name: "regenerer_soumission",
    description:
      "Refait le PDF et le DOCX d'une soumission BROUILLON (après modifier_estimation, devis_modifier dateValidite, étapes ou garantie changées), " +
      "en gardant le MÊME numéro SOU et le MÊME lien de signature. Source : l'estimation V2 rattachée (recalculée) ou, sans estimation, le brouillon IA enregistré ; " +
      "plus les champs du devis (date de validité). Choix non fournis = ceux de la génération précédente. " +
      "Refusé si la soumission est ENVOYE / signée / réglée ou si le client a déjà ouvert son lien (alors : nouvelle version). Rien n'est envoyé. " +
      "Options : `versements` en % ([30,70]…), `garantie` = { active, dureeMois, texte? }, `garantie2ans` (ancien), `dateValidite` AAAA-MM-JJ, `recommandee`, `affichagePrixOptions` (prix de chaque option sur la page de signature : AVANT_TAXES, TAXES_INCLUSES, LES_DEUX ; ne refait pas le PDF à lui seul), `conception` (section « Votre conception » du configurateur 3D : false = l'écarter, true = la refaire avec les choix les plus récents ; non fourni = comme avant), `format` (« detaille » / « simple » ; non fourni = comme avant ; une soumission d'avant le format détaillé reste simple sauf demande).",
    inputSchema: {
      type: "object",
      required: ["quoteId"],
      properties: {
        quoteId: { type: "string", description: "Id du devis (SOU-…) en BROUILLON" },
        versements: { type: "array", items: { type: "number" }, description: "Modalités de paiement en %, ex. [30, 70]" },
        garantie: GARANTIE,
        conception: CONCEPTION,
        format: FORMAT,
        garantie2ans: { type: "boolean", description: "Ancien choix : garantie de 2 ans" },
        dateValidite: { type: "string", description: "Date de validité AAAA-MM-JJ (posée aussi sur le devis)" },
        recommandee: { type: "number", description: "Numéro de l'option mise de l'avant" },
        affichagePrixOptions: { type: "string", enum: ["AVANT_TAXES", "TAXES_INCLUSES", "LES_DEUX", ""], description: "Prix de chaque option sur la page de signature : AVANT_TAXES, TAXES_INCLUSES ou LES_DEUX ; vide = réglage de l'entreprise ; non fourni = inchangé" },
      },
    },
    handler: async (a) => {
      if (!writesEnabled()) return { error: "Écritures désactivées (MCP_WRITE_ENABLED=false)." };
      const quoteId = s(a.quoteId);
      if (!quoteId) return { error: "quoteId requis" };
      const prix = a.affichagePrixOptions !== undefined ? lireAffichagePrix(a.affichagePrixOptions) : null;
      if (prix && "erreur" in prix) return { error: prix.erreur };
      const { regenererSoumissionBrouillon } = await import("@/lib/estimate/generer-soumission");
      const uid = await systemUserId();
      const r = await regenererSoumissionBrouillon({ id: uid, name: "Claude (connecteur)" }, quoteId, choixMcp(a));
      if (!r.ok) return { error: r.error ?? "Régénération impossible." };
      if (prix) await (await import("@/lib/devis-affichage-prix")).fixerAffichagePrixDevis({ id: uid, name: "Claude (connecteur)" }, quoteId, prix.valeur);
      return {
        ok: true, quoteId, numero: r.numero, statut: "BROUILLON", lienSignature: publicSignUrl(quoteId), lienPdf: publicQuoteUrl(quoteId),
        avertissements: r.avertissements ?? [],
        suite: "Relire le nouveau PDF (lienPdf), puis send_quote(quoteId) pour l'envoyer (approbation).",
      };
    },
  },
  {
    name: "devis_annuler_brouillon",
    description:
      "Annule (archive) une soumission BROUILLON jamais envoyée — ex. doublon créé par des corrections. Le devis passe EXPIRE marqué « brouillon annulé » " +
      "(hors statistiques) et l'estimation est détachée. NE TOUCHE NI à l'étape du lead NI à ses relances (contrairement à devis_changer_statut REFUSE/EXPIRE). Rien n'est envoyé.",
    inputSchema: { type: "object", required: ["quoteId"], properties: { quoteId: { type: "string", description: "Id du devis en BROUILLON" } } },
    handler: async (a) => {
      if (!writesEnabled()) return { error: "Écritures désactivées (MCP_WRITE_ENABLED=false)." };
      const { annulerBrouillonDevis } = await import("@/lib/devis-annuler-brouillon");
      const r = await annulerBrouillonDevis({ id: await systemUserId(), name: "Claude (connecteur)" }, s(a.quoteId));
      return r.ok ? { ok: true, numero: r.numero, statut: "EXPIRE (brouillon annulé)" } : { error: r.error };
    },
  },
  {
    name: "taux_production",
    description: "Estimateur V2 : taux de production des tâches types (unités par heure-personne), leur source (départ à calibrer, calibré, manuel) et le nombre de mesures réelles. " +
      "tauxReel = taux observé sur les chantiers terminés des 12 derniers mois (même calcul que « Recalibrer », null sous 3 mesures), observations = mesures utilisables, projets = chantiers distincts, peuDeDonnees = moins de 3 chantiers.",
    inputSchema: { type: "object", properties: { query: { type: "string" } } },
    handler: async (a) => {
      const { db } = await prismaOrg();
      const q = s(a.query).toLowerCase();
      const { lireTauxReels } = await import("@/lib/estimate/taux-reels-serveur");
      const reels = await lireTauxReels();
      return (await db.workTask.findMany({ where: { actif: true }, orderBy: { ordre: "asc" } }))
        .filter((t) => !q || `${t.code} ${t.nom} ${t.categorie}`.toLowerCase().includes(q))
        .map((t) => ({ code: t.code, nom: t.nom, categorie: t.categorie, unite: t.unite, tauxProduction: Number(t.tauxProduction), source: t.tauxSource, mesuresReelles: t.tauxEchantillons, equipeOptimale: t.equipeOptimale,
          tauxReel: reels[t.code]?.tauxReel ?? null, observations: reels[t.code]?.observations ?? 0, projets: reels[t.code]?.projets ?? 0, derniereObservation: reels[t.code]?.derniere ?? null, peuDeDonnees: reels[t.code]?.peuDeDonnees ?? true }));
    },
  },
  {
    name: "accounting_summary",
    description: "Résumé financier : revenus, dépenses et profit du mois courant et du mois précédent, + 12 derniers mois (journal comptabilisé). Valeur du pipeline incluse.",
    inputSchema: { type: "object", properties: {} },
    handler: async () => {
      const uid = await systemUserId();
      const d = await getDashboardData(uid, "SUPERADMIN");
      return { revenue: d.revenue, monthlyRevenue: d.monthlyRevenue, kpis: d.kpis };
    },
  },
  {
    name: "dashboard_todo",
    description: "Le « à faire » et les indicateurs : soumissions à préparer, leads à rappeler, devis à relancer, RDV, relances (en retard signalés), projets en cours.",
    inputSchema: { type: "object", properties: {} },
    handler: async () => {
      const uid = await systemUserId();
      const d = await getDashboardData(uid, "SUPERADMIN");
      return { actions: d.actions, kpis: d.kpis, projetsEnCours: d.projetsEnCoursList };
    },
  },
  // ── Actions ──────────────────────────────────────────────────────────────
  {
    name: "create_quote_draft",
    privateOnly: true, // outil de Jarvis (local) : jamais via le tunnel
    description:
      "Crée un devis BROUILLON simple par lignes (ancien modèle de PDF, SANS lien de signature ni identité complète) — pour une soumission client, " +
      "préférer creer_estimation_brouillon puis generer_soumission. Les taxes sont recalculées ici " +
      "et le devis est refusé si les totaux attendus (calculés par l'appelant) ne concordent pas au cent près.",
    inputSchema: {
      type: "object",
      properties: {
        clientId: { type: "string" },
        leadId: { type: "string" },
        projectId: { type: "string" },
        notes: { type: "string" },
        validiteJours: { type: "number", description: "Validité en jours (défaut 30)" },
        lignes: {
          type: "array",
          items: {
            type: "object",
            properties: { description: { type: "string" }, quantite: { type: "number" }, prixUnitaire: { type: "number" } },
            required: ["description", "quantite", "prixUnitaire"],
          },
        },
        totauxAttendus: {
          type: "object",
          properties: { sousTotal: { type: "number" }, tps: { type: "number" }, tvq: { type: "number" }, total: { type: "number" } },
          required: ["sousTotal", "tps", "tvq", "total"],
        },
      },
      required: ["lignes", "totauxAttendus"],
    },
    handler: async (a) => {
      if (!writesEnabled()) return { error: "Écritures désactivées (MCP_WRITE_ENABLED=false)." };
      const clientId = s(a.clientId) || null;
      const leadId = s(a.leadId) || null;
      if (!clientId && !leadId) return { error: "Un client ou un lead est requis" };
      if (clientId && !(await (await prismaOrg()).db.client.findUnique({ where: { id: clientId }, select: { id: true } }))) return { error: "Client introuvable" };
      if (leadId && !(await (await prismaOrg()).db.lead.findUnique({ where: { id: leadId }, select: { id: true } }))) return { error: "Lead introuvable" };
      // Audit 2e organisation (M1) : le projet aussi est relu dans l'entreprise du jeton.
      const projectId = s(a.projectId) || null;
      if (projectId && !(await (await prismaOrg()).db.project.findUnique({ where: { id: projectId }, select: { id: true } }))) return { error: "Projet introuvable" };

      const brutes = Array.isArray(a.lignes) ? (a.lignes as Record<string, unknown>[]) : [];
      const lignes = brutes.map((l) => ({ description: s(l.description), quantite: num(l.quantite) ?? NaN, prixUnitaire: num(l.prixUnitaire) ?? NaN }));
      if (lignes.length === 0) return { error: "Au moins une ligne est requise" };
      for (const l of lignes) {
        if (!l.description) return { error: "Ligne sans description" };
        if (!(l.quantite > 0) || !(l.prixUnitaire >= 0)) return { error: `Quantité ou prix invalide : ${l.description}` };
        if (r2(l.quantite) !== l.quantite || r2(l.prixUnitaire) !== l.prixUnitaire) return { error: `Plus de 2 décimales : ${l.description}` };
      }

      const totaux = computeTotals(lignes);
      const attendus = (a.totauxAttendus ?? {}) as Record<string, unknown>;
      const ecarts = (["sousTotal", "tps", "tvq", "total"] as const).filter((k) => Math.abs((num(attendus[k]) ?? NaN) - totaux[k]) > 0.001);
      if (ecarts.length) return { error: `Totaux non concordants (${ecarts.join(", ")}) : CRM ${JSON.stringify(totaux)}` };

      const jours = Math.min(Math.max(Math.round(num(a.validiteJours) ?? 30), 1), 365);
      const signature = await signatureConnecteur();
      // Numéro (plus grand de l'année + 1) attribué dans la même transaction que l'insertion.
      let quote: { id: string; numero: string };
      try {
        quote = await avecNumeroDevis((tx, numero, organizationId) => tx.quote.create({
        data: {
          organizationId,
          numero,
          clientId,
          leadId,
          projectId,
          status: "BROUILLON",
          dateValidite: new Date(Date.now() + jours * 86_400_000),
          notes: `${signature.note} ${s(a.notes)}`.trim(),
          sousTotal: totaux.sousTotal,
          tps: totaux.tps,
          tvq: totaux.tvq,
          total: totaux.total,
          lignes: { create: lignes.map((l, i) => ({ organizationId, ...l, montant: lineMontant(l), ordre: i })) },
        },
        select: { id: true, numero: true },
        }));
      } catch (e) {
        journal.error("[jarvis] création de devis échouée :", e);
        return { error: messageEchecCreationDevis(e) };
      }
      return { ok: true, quoteId: quote.id, numero: quote.numero, statut: "BROUILLON", totaux, lien: `/devis/${quote.id}` };
    },
  },
  {
    name: "create_lead",
    description: "Crée un nouveau lead (prospect client) dans le pipeline. Utilise ceci quand on te dicte un nouveau contact/prospect.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Nom du prospect ou titre du lead" },
        phone: { type: "string" },
        email: { type: "string" },
        city: { type: "string" },
        description: { type: "string", description: "Détails du projet/demande" },
        handoff: { type: "boolean", description: "Vrai = un humain de l'entreprise s'en occupe lui-même : l'IA des textos ne répond jamais à ce lead" },
      },
      required: ["title"],
    },
    handler: async (a) => {
      const title = s(a.title);
      if (!title) return { error: "Le titre est requis" };
      const email = s(a.email);
      const lead = await (await prismaOrg()).db.lead.create({
        data: {
          organizationId: await getOrgId(),
          title,
          stage: "NOUVEAU",
          source: "AUTRE",
          phone: toE164(s(a.phone)) ?? (s(a.phone) || null),
          city: s(a.city) || null,
          description: `[via Claude] ${s(a.description)}`.trim(),
          engagementStatus: a.handoff === true ? "HANDOFF" : "NOUVEAU",
          contacts: email ? { create: [{ organizationId: await getOrgId(), nom: title, email, telephone: s(a.phone) || null, isPrimary: true, ordre: 0 }] } : undefined,
        },
        select: { id: true, title: true },
      });
      const { structurerLead } = await import("@/lib/leads/structurer");
      await structurerLead(lead.id);
      return { ok: true, leadId: lead.id, message: `Lead « ${lead.title} » créé.` };
    },
  },
  {
    name: "add_project_note",
    description: "Ajoute une note à la chronologie d'un projet. Utilise get_project ou list_projects pour trouver l'id du projet.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string" },
        contenu: { type: "string", description: "Texte de la note" },
      },
      required: ["projectId", "contenu"],
    },
    handler: async (a) => {
      const projectId = s(a.projectId);
      const contenu = s(a.contenu);
      if (!projectId || !contenu) return { error: "projectId et contenu requis" };
      const exists = await (await prismaOrg()).db.project.findUnique({ where: { id: projectId }, select: { id: true } });
      if (!exists) return { error: "Projet introuvable" };
      await (await prismaOrg()).db.activity.create({ data: { organizationId: await getOrgId(), projectId, type: "NOTE", contenu: `[via Claude] ${contenu}` } });
      return { ok: true, message: "Note ajoutée au projet." };
    },
  },
  {
    name: "send_quote",
    description:
      "Envoie au client une soumission BROUILLON (courriel avec lien de signature + texto, jamais de prix dans les messages), " +
      "la passe à ENVOYE et démarre les relances automatiques. Réservé au réseau privé (Jarvis, après approbation de l'admin).",
    privateOnly: true,
    inputSchema: {
      type: "object",
      properties: {
        quoteId: { type: "string" },
        viaEmail: { type: "boolean", description: "Défaut true" },
        viaSms: { type: "boolean", description: "Défaut true" },
      },
      required: ["quoteId"],
    },
    handler: async (a) => {
      if (!writesEnabled()) return { error: "Écritures désactivées (MCP_WRITE_ENABLED=false)." };
      const quoteId = s(a.quoteId);
      if (!quoteId) return { error: "quoteId requis" };
      const q = await (await prismaOrg()).db.quote.findUnique({ where: { id: quoteId }, select: { status: true, numero: true } });
      if (!q) return { error: "Soumission introuvable" };
      if (q.status !== "BROUILLON") return { error: `La soumission ${q.numero} est ${q.status}, pas BROUILLON : rien envoyé.` };
      const uid = await systemUserId();
      const r = await sendQuoteCore({ id: uid, name: (await signatureConnecteur()).auteurEnvoi }, quoteId, {
        viaEmail: a.viaEmail !== false,
        viaSms: a.viaSms !== false,
      });
      return { ...r, numero: q.numero };
    },
  },
  {
    name: "create_project_todo",
    privateOnly: true, // outil de Jarvis (local) : jamais via le tunnel
    description: "Crée une tâche (à faire) liée à un projet, assignée au superadmin. Ex. un suivi dicté dans une note de chantier.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string" },
        titre: { type: "string", description: "Titre court (200 caractères max)" },
        description: { type: "string" },
        echeance: { type: "string", description: "Date d'échéance AAAA-MM-JJ (optionnel)" },
      },
      required: ["projectId", "titre"],
    },
    handler: async (a) => {
      if (!writesEnabled()) return { error: "Écritures désactivées (MCP_WRITE_ENABLED=false)." };
      const projectId = s(a.projectId);
      const titre = s(a.titre);
      const description = s(a.description);
      const ech = s(a.echeance);
      if (!projectId || !titre) return { error: "projectId et titre requis" };
      if (titre.length > 200 || description.length > 2000) return { error: "Titre ou description trop long" };
      if (ech && !/^\d{4}-\d{2}-\d{2}$/.test(ech)) return { error: "echeance doit être AAAA-MM-JJ" };
      const { db, orgId } = await prismaOrg();
      const exists = await db.project.findUnique({ where: { id: projectId }, select: { id: true } });
      if (!exists) return { error: "Projet introuvable" };
      const uid = await systemUserId();
      const todo = await db.todo.create({
        data: {
          organizationId: orgId,
          titre,
          description: description ? `[via Claude] ${description}` : "[via Claude]",
          echeance: ech ? new Date(`${ech}T12:00:00`) : null,
          priorite: "NORMALE",
          statut: "A_FAIRE",
          projectId,
          ...(uid ? { assignedToId: uid, createdById: uid, assignations: { create: [{ userId: uid, organizationId: orgId }] } } : {}),
        },
        select: { id: true },
      });
      return { ok: true, todoId: todo.id, message: "Tâche créée." };
    },
  },
  {
    name: "list_accounts",
    description: "Liste le plan comptable (numéro, nom, type) — pour choisir le bon compte de charge/paiement avant de créer une dépense ou une facture fournisseur.",
    inputSchema: {
      type: "object",
      properties: { type: { type: "string", description: "Filtre : ACTIF, PASSIF, PRODUITS, CHARGES (optionnel)" } },
    },
    handler: async (a) => {
      const type = s(a.type);
      const rows = await (await dbOrg()).account.findMany({
        where: { actif: true, ...(type ? { type: type as never } : {}) },
        select: { numero: true, nom: true, type: true },
        orderBy: { numero: "asc" },
      });
      return { count: rows.length, comptes: rows };
    },
  },
  {
    name: "create_expense",
    description:
      `Comptabilise une DÉPENSE payée (écriture au journal, immédiate). Fournir le montant HT (sousTotal) + tps/tvq, OU le total TTC (les taxes QC seront déduites). Catégories : ${EXPENSE_CATEGORIES.map((c) => c.label).join(" | ")}.`,
    inputSchema: {
      type: "object",
      properties: {
        fournisseur: { type: "string", description: "Nom du fournisseur/commerce" },
        categorie: { type: "string", description: "Une des catégories listées" },
        sousTotal: { type: "number", description: "Montant HT (avant taxes)" },
        tps: { type: "number" },
        tvq: { type: "number" },
        total: { type: "number", description: "Total TTC — si fourni sans sousTotal, taxes QC déduites" },
        compteBanque: { type: "string", description: "Numéro du compte de paiement (défaut 1000). Ex. 2050 = carte de crédit" },
        date: { type: "string", description: "AAAA-MM-JJ (défaut aujourd'hui)" },
        projectId: { type: "string", description: "Rattacher à un projet (optionnel)" },
        note: { type: "string" },
      },
      required: ["categorie"],
    },
    handler: async (a) => {
      if (!writesEnabled()) return { error: "Écritures désactivées (MCP_WRITE_ENABLED=false)." };
      const cat = EXPENSE_CATEGORIES.find((c) => c.label === s(a.categorie));
      if (!cat) return { error: `Catégorie inconnue. Valeurs : ${EXPENSE_CATEGORIES.map((c) => c.label).join(" | ")}` };
      const compte = await compteParNumero(cat.numero);
      if (!compte) return { error: `Compte de charge ${cat.numero} introuvable.` };
      const banque = await compteParNumero(s(a.compteBanque) || "1000");
      if (!banque) return { error: `Compte de paiement introuvable (essayez list_accounts).` };

      let sousTotal = num(a.sousTotal);
      let tps = num(a.tps) ?? 0;
      let tvq = num(a.tvq) ?? 0;
      const total = num(a.total);
      if (sousTotal == null && total != null) {
        const ht = r2(total / FACTEUR_TTC);
        tps = r2(ht * TPS_RATE);
        tvq = r2(total - ht - tps);
        sousTotal = ht;
      }
      if (sousTotal == null) return { error: "Fournir sousTotal (HT) ou total (TTC)." };
      if (sousTotal === 0) return { error: "Montant nul." };

      const uid = (await systemUserId()) || null;
      const fournisseur = s(a.fournisseur);
      const projectId = s(a.projectId) || null;
      const dateStr = s(a.date);
      const orgId = await getOrgId();
      const exp = await (await dbOrg()).$transaction(async (tx) => {
        let vendorId: string | null = null;
        if (fournisseur) {
          const v = (await tx.vendor.findFirst({ where: { organizationId: orgId, nom: { equals: fournisseur, mode: "insensitive" } } })) ?? (await tx.vendor.create({ data: { organizationId: orgId, nom: fournisseur } }));
          vendorId = v.id;
        }
        const seq = await nextSequence(tx, "expense");
        const created = await tx.expense.create({
          data: {
            organizationId: await getOrgId(),
            numero: `DEP-${pad(seq)}`,
            date: dateStr ? new Date(`${dateStr}T12:00:00`) : new Date(),
            vendorId,
            compteId: compte.id,
            montant: D(sousTotal!),
            tps: D(tps),
            tvq: D(tvq),
            total: D(sousTotal! + tps + tvq),
            compteBanqueId: banque.id,
            projectId,
            note: `[via Claude] ${s(a.note)}`.trim(),
            createdById: uid,
          },
        });
        await postExpenseTx(tx, created.id, { createdById: uid });
        return created;
      });
      return { ok: true, numero: exp.numero, message: `Dépense ${exp.numero} comptabilisée : ${sousTotal} $ HT + ${r2(tps + tvq)} $ taxes.` };
    },
  },
  {
    name: "create_supplier_invoice",
    description:
      "Crée et COMPTABILISE une facture fournisseur (multi-lignes). Chaque ligne : {description, compteCode (n° du plan comptable, voir list_accounts), taxe (TPS_TVQ|TPS|TVQ|EXONERE|HORS_CHAMP), montantHT}. Si payee=true, enregistre aussi le paiement (compte comptePaiementCode, défaut 1000) et passe la facture à PAYÉE. Retourne le numéro FF-xxx.",
    inputSchema: {
      type: "object",
      properties: {
        fournisseurNom: { type: "string", description: "Nom du fournisseur (créé s'il n'existe pas)" },
        fournisseurId: { type: "string", description: "Id d'un fournisseur existant (alternative à fournisseurNom)" },
        numeroFacture: { type: "string", description: "N° de facture du fournisseur (optionnel)" },
        date: { type: "string", description: "Date de la facture AAAA-MM-JJ (défaut aujourd'hui)" },
        dateEcheance: { type: "string", description: "Date d'échéance AAAA-MM-JJ (optionnel)" },
        lignes: {
          type: "array",
          description: "Lignes de la facture",
          items: {
            type: "object",
            properties: {
              description: { type: "string" },
              compteCode: { type: "string", description: "N° de compte de charge/actif (ex. 5000)" },
              taxe: { type: "string", description: "TPS_TVQ | TPS | TVQ | EXONERE | HORS_CHAMP" },
              montantHT: { type: "number" },
            },
            required: ["compteCode", "montantHT"],
          },
        },
        payee: { type: "boolean", description: "Vrai = enregistrer le paiement immédiatement" },
        comptePaiementCode: { type: "string", description: "N° du compte de paiement si payee (défaut 1000)" },
        datePaiement: { type: "string", description: "Date du paiement AAAA-MM-JJ (défaut aujourd'hui)" },
      },
      required: ["lignes"],
    },
    handler: async (a) => {
      if (!writesEnabled()) return { error: "Écritures désactivées (MCP_WRITE_ENABLED=false)." };
      const fournisseurNom = s(a.fournisseurNom);
      const fournisseurId = s(a.fournisseurId);
      if (!fournisseurNom && !fournisseurId) return { error: "fournisseurNom ou fournisseurId requis." };
      const lignesIn = Array.isArray(a.lignes) ? (a.lignes as Record<string, unknown>[]) : [];
      if (lignesIn.length === 0) return { error: "Au moins une ligne (lignes[]) requise." };

      const taxCodes = await (await dbOrg()).taxCode.findMany({ select: { id: true, code: true, tauxTps: true, tauxTvq: true } });
      const taxByCode = new Map(taxCodes.map((t) => [t.code, t]));
      const prep: { description: string; compteId: string; taxCodeId: string | null; montant: number; tps: number; tvq: number }[] = [];
      for (const l of lignesIn) {
        const montantHT = num(l.montantHT);
        if (montantHT == null) return { error: "Chaque ligne doit avoir un montantHT numérique." };
        const compte = await compteParNumero(s(l.compteCode));
        if (!compte) return { error: `Compte ${s(l.compteCode)} introuvable (voir list_accounts).` };
        const codeTaxe = s(l.taxe) || "HORS_CHAMP";
        const tc = taxByCode.get(codeTaxe);
        if (s(l.taxe) && !tc) return { error: `Code de taxe inconnu : ${codeTaxe}` };
        prep.push({
          description: s(l.description) || compte.nom,
          compteId: compte.id,
          taxCodeId: tc?.id ?? null,
          montant: montantHT,
          tps: tc ? r2(montantHT * Number(tc.tauxTps)) : 0,
          tvq: tc ? r2(montantHT * Number(tc.tauxTvq)) : 0,
        });
      }
      const sousTotal = r2(prep.reduce((t, l) => t + l.montant, 0));
      const tpsTot = r2(prep.reduce((t, l) => t + l.tps, 0));
      const tvqTot = r2(prep.reduce((t, l) => t + l.tvq, 0));
      const total = r2(sousTotal + tpsTot + tvqTot);
      if (total === 0) return { error: "Total nul." };

      const uid = (await systemUserId()) || null;
      const dateStr = s(a.date);
      const payee = a.payee === true;
      const compteP = s(a.comptePaiementCode) || "1000";
      const dateP = s(a.datePaiement);
      const numeroFacture = s(a.numeroFacture) || null;
      const echeanceStr = s(a.dateEcheance);
      if (echeanceStr && !/^\d{4}-\d{2}-\d{2}$/.test(echeanceStr)) return { error: "dateEcheance : format AAAA-MM-JJ." };

      try {
        const orgId = await getOrgId();
        const out = await (await dbOrg()).$transaction(async (tx) => {
          let vendorId = fournisseurId;
          if (vendorId) {
            const v = await tx.vendor.findUnique({ where: { id: vendorId, organizationId: orgId }, select: { id: true } });
            if (!v) throw new Error("fournisseurId introuvable");
          } else {
            const v = (await tx.vendor.findFirst({ where: { organizationId: orgId, nom: { equals: fournisseurNom, mode: "insensitive" } } })) ?? (await tx.vendor.create({ data: { organizationId: orgId, nom: fournisseurNom } }));
            vendorId = v.id;
          }
          // Same supplier invoice number for the same vendor = duplicate: refuse instead of posting twice.
          if (numeroFacture) {
            const dup = await tx.bill.findFirst({
              where: { vendorId, numeroFournisseur: { equals: numeroFacture, mode: "insensitive" } },
              select: { numero: true },
            });
            if (dup) throw new Error(`Doublon : la facture ${numeroFacture} de ce fournisseur existe déjà (${dup.numero}).`);
          }
          const seq = await nextSequence(tx, "bill");
          const numero = `FF-${pad(seq)}`;
          const organizationId = await getOrgId();
          const bill = await tx.bill.create({
            data: {
              organizationId,
              numero,
              numeroFournisseur: numeroFacture,
              vendorId,
              date: dateStr ? new Date(`${dateStr}T12:00:00`) : new Date(),
              dateEcheance: echeanceStr ? new Date(`${echeanceStr}T12:00:00`) : null,
              statut: "A_PAYER",
              sousTotal: D(sousTotal), tps: D(tpsTot), tvq: D(tvqTot), total: D(total),
              createdById: uid,
              lignes: { create: prep.map((l, i) => ({ organizationId, description: l.description, montant: D(l.montant), compteId: l.compteId, taxCodeId: l.taxCodeId, ordre: i })) },
            },
          });
          await postBillTx(tx, bill.id, { createdById: uid });

          let paiement: string | null = null;
          if (payee) {
            const banque = await tx.account.findFirst({ where: { numero: compteP }, select: { id: true } });
            if (!banque) throw new Error(`Compte de paiement ${compteP} introuvable`);
            const pseq = await nextSequence(tx, "payment");
            const pay = await tx.payment.create({
              data: { organizationId, numero: `PAY-${pad(pseq)}`, sens: "EMIS", montant: D(total), compteBanqueId: banque.id, billId: bill.id, date: dateP ? new Date(`${dateP}T12:00:00`) : new Date(), createdById: uid },
            });
            await postPaymentEmisTx(tx, pay.id, { createdById: uid });
            await tx.bill.update({ where: { id: bill.id }, data: { statut: "PAYEE" } });
            paiement = pay.numero;
          }
          return { numero, paiement };
        });
        return { ok: true, numero: out.numero, total, paye: payee, paiement: out.paiement, message: `Facture fournisseur ${out.numero} comptabilisée (${total} $ TTC)${payee ? ` et payée (${out.paiement})` : " — à payer"}.` };
      } catch (e) {
        return { error: (e as Error).message };
      }
    },
  },
  {
    name: "create_client",
    description: "Crée un client. Seul le nom est requis.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" }, email: { type: "string" }, phone: { type: "string" },
        address: { type: "string" }, city: { type: "string" }, notes: { type: "string" },
      },
      required: ["name"],
    },
    handler: async (a) => {
      if (!writesEnabled()) return { error: "Écritures désactivées." };
      const name = s(a.name);
      if (!name) return { error: "Nom requis." };
      const c = await (await prismaOrg()).db.client.create({
        data: { organizationId: await getOrgId(), name, email: s(a.email) || null, phone: s(a.phone) || null, address: s(a.address) || null, city: s(a.city) || null, notes: `[via Claude] ${s(a.notes)}`.trim() },
        select: { id: true, name: true },
      });
      return { ok: true, clientId: c.id, message: `Client « ${c.name} » créé.` };
    },
  },
  {
    name: "update_client",
    description:
      "Met à jour un client (champs fournis seulement) : coordonnées, statut, et réglages rapides de la fiche — " +
      "responsable (nom ou courriel d'un membre de l'équipe, « personne » pour retirer), attenteDe (CLIENT | FOURNISSEUR | NOUS | RIEN) + attenteNote, " +
      "priorite (NORMALE | HAUTE | CHAUD), prochainSuivi (AAAA-MM-JJ, « aucun » pour retirer ; crée/déplace la tâche « 📞 Suivi client » du responsable) + prochainSuiviNote. " +
      "Chaque réglage changé laisse une ligne dans « Notes et appels ».",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" }, name: { type: "string" }, email: { type: "string" }, phone: { type: "string" },
        address: { type: "string" }, city: { type: "string" }, statut: { type: "string", description: "PROSPECT|SOUMISSION_A_FAIRE|ACTIF|INACTIF|PERDU" },
        responsable: { type: "string", description: "Nom ou courriel d'un membre de l'équipe ; « personne » = aucun" },
        attenteDe: { type: "string", description: "CLIENT | FOURNISSEUR | NOUS | RIEN" },
        attenteNote: { type: "string", description: "Ce qu'on attend (court)" },
        priorite: { type: "string", description: "NORMALE | HAUTE | CHAUD" },
        prochainSuivi: { type: "string", description: "AAAA-MM-JJ, ou « aucun »" },
        prochainSuiviNote: { type: "string" },
      },
      required: ["id"],
    },
    handler: async (a) => {
      if (!writesEnabled()) return { error: "Écritures désactivées." };
      const id = s(a.id);
      const db = (await prismaOrg()).db;
      const avant = await db.client.findUnique({
        where: { id },
        select: { id: true, name: true, assignedToId: true, assignedTo: { select: { name: true } }, attenteDe: true, attenteNote: true, attenteDepuis: true, priorite: true, prochainSuiviNote: true },
      });
      if (!avant) return { error: "Client introuvable." };
      const uid = (await systemUserId()) || null;
      const data: Record<string, unknown> = {};
      const notes: string[] = [];
      for (const k of ["name", "email", "phone", "address", "city", "statut"]) {
        const v = s(a[k]);
        if (v) data[k] = v;
      }
      // Responsable
      const resp = s(a.responsable);
      let nouveauResp: { id: string; name: string } | null | undefined;
      if (resp) {
        if (/^(personne|aucun|rien)$/i.test(resp)) nouveauResp = null;
        else {
          const m = await membreParNom(resp);
          if (m === "ambigu") return { error: `Plusieurs membres correspondent à « ${resp} » : préciser le nom complet ou le courriel.` };
          if (!m) return { error: `Aucun membre actif de l'équipe ne correspond à « ${resp} ».` };
          nouveauResp = m;
        }
        if ((nouveauResp?.id ?? null) !== avant.assignedToId) {
          data.assignedToId = nouveauResp?.id ?? null;
          notes.push(`Responsable : ${avant.assignedTo?.name ?? "personne"} → ${nouveauResp?.name ?? "personne"}`);
        }
      }
      // En attente de
      const att = s(a.attenteDe).toUpperCase();
      if (att || s(a.attenteNote)) {
        const de = att ? (att === "RIEN" ? null : att) : avant.attenteDe;
        if (de !== null && !["CLIENT", "FOURNISSEUR", "NOUS"].includes(de)) return { error: "attenteDe : CLIENT, FOURNISSEUR, NOUS ou RIEN." };
        const texte = de ? (s(a.attenteNote) || (de === avant.attenteDe ? avant.attenteNote : "") || "").slice(0, 300) || null : null;
        data.attenteDe = de;
        data.attenteNote = texte;
        data.attenteDepuis = de ? (de === avant.attenteDe && avant.attenteDepuis ? avant.attenteDepuis : new Date()) : null;
        const lib = (v: string | null) => (v === "CLIENT" ? "le client" : v === "FOURNISSEUR" ? "un fournisseur" : v === "NOUS" ? "nous" : "rien");
        notes.push(`En attente de : ${lib(avant.attenteDe)} → ${lib(de)}${texte ? ` (${texte})` : ""}`);
      }
      // Priorité
      const prio = s(a.priorite).toUpperCase();
      if (prio) {
        if (!["NORMALE", "HAUTE", "CHAUD"].includes(prio)) return { error: "priorite : NORMALE, HAUTE ou CHAUD." };
        if (prio !== avant.priorite) {
          data.priorite = prio;
          const lp: Record<string, string> = { NORMALE: "Normale", HAUTE: "Haute", CHAUD: "Chaud" };
          notes.push(`Priorité : ${lp[avant.priorite]} → ${lp[prio]}`);
        }
      }
      // Prochain suivi
      const suivi = s(a.prochainSuivi);
      let dateSuivi: Date | null | undefined;
      let noteSuivi: string | null = null;
      if (suivi) {
        if (/^(aucun|rien|non)$/i.test(suivi)) dateSuivi = null;
        else if (/^\d{4}-\d{2}-\d{2}$/.test(suivi)) dateSuivi = new Date(`${suivi}T14:00:00Z`); // 9 h à Québec (approx. ; heure sans importance pour une tâche)
        else return { error: "prochainSuivi : AAAA-MM-JJ ou « aucun »." };
        noteSuivi = dateSuivi ? (s(a.prochainSuiviNote) || avant.prochainSuiviNote || "").slice(0, 300) || null : null;
        data.prochainSuiviLe = dateSuivi;
        data.prochainSuiviNote = noteSuivi;
        notes.push(dateSuivi ? `Prochain suivi : ${formatJourQuebec(dateSuivi)}${noteSuivi ? ` (${noteSuivi})` : ""}` : "Prochain suivi retiré");
      }
      if (Object.keys(data).length === 0) return { error: "Aucun champ à mettre à jour." };
      await db.client.update({ where: { id }, data });
      const respFinal = nouveauResp !== undefined ? nouveauResp?.id ?? null : avant.assignedToId;
      if (nouveauResp) await suiviSuitResponsable({ clientId: id }, nouveauResp.id);
      if (dateSuivi !== undefined) {
        await fixerSuiviTache({ cible: { clientId: id }, date: dateSuivi, description: `${avant.name}${noteSuivi ? ` — ${noteSuivi}` : ""}`, pour: respFinal ?? uid, createdById: uid });
      }
      for (const n of notes) await noterReglage({ clientId: id }, null, `[via Claude] ${n}`);
      return { ok: true, message: `Client « ${avant.name} » mis à jour.${notes.length ? ` ${notes.join(" · ")}` : ""}` };
    },
  },
  {
    name: "add_client_note",
    description:
      "Ajoute une entrée à « Notes et appels » d'un client (fiche client du CRM) : résumé d'appel, note, courriel, rencontre. " +
      "Utilise search_clients pour trouver l'id du client.",
    inputSchema: {
      type: "object",
      properties: {
        clientId: { type: "string" },
        contenu: { type: "string", description: "Texte de la note (ex. résumé de l'appel)" },
        type: { type: "string", description: "APPEL | NOTE (défaut) | COURRIEL | REUNION | AUTRE" },
      },
      required: ["clientId", "contenu"],
    },
    handler: async (a) => {
      if (!writesEnabled()) return { error: "Écritures désactivées." };
      const clientId = s(a.clientId);
      const contenu = s(a.contenu);
      if (!clientId || !contenu) return { error: "clientId et contenu requis" };
      const type = (s(a.type) || "NOTE").toUpperCase();
      if (!["APPEL", "NOTE", "COURRIEL", "REUNION", "AUTRE"].includes(type)) return { error: "type : APPEL, NOTE, COURRIEL, REUNION ou AUTRE." };
      const c = await (await prismaOrg()).db.client.findUnique({ where: { id: clientId }, select: { name: true } });
      if (!c) return { error: "Client introuvable" };
      await (await prismaOrg()).db.activity.create({ data: { organizationId: await getOrgId(), clientId, type: type as never, contenu: `[via Claude] ${contenu}` } });
      return { ok: true, message: `Note ajoutée à « ${c.name} ».` };
    },
  },
  {
    name: "create_project",
    description: "Crée un projet/chantier pour un client. name + clientId requis.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" }, clientId: { type: "string" }, budget: { type: "number" },
        address: { type: "string" }, city: { type: "string" },
        status: { type: "string", description: "PLANIFIE (défaut), EN_COURS, EN_PAUSE, TERMINE, ANNULE" },
      },
      required: ["name", "clientId"],
    },
    handler: async (a) => {
      if (!writesEnabled()) return { error: "Écritures désactivées." };
      const name = s(a.name);
      const clientId = s(a.clientId);
      if (!name || !clientId) return { error: "name et clientId requis." };
      const client = await (await prismaOrg()).db.client.findUnique({ where: { id: clientId }, select: { id: true } });
      if (!client) return { error: "Client introuvable." };
      const budget = num(a.budget);
      const { db, orgId } = await prismaOrg();
      const p = await db.project.create({
        data: {
          organizationId: orgId,
          name, clientId,
          status: (s(a.status) || "PLANIFIE") as never,
          budget: budget != null ? D(budget) : null,
          address: s(a.address) || null,
          city: s(a.city) || null,
        },
        select: { id: true, name: true },
      });
      return { ok: true, projectId: p.id, message: `Projet « ${p.name} » créé.` };
    },
  },
  {
    name: "update_project",
    description:
      "Met à jour un projet : statut, budget, marqué payé, et réglages rapides — responsable (nom ou courriel d'un membre, « personne » pour retirer), " +
      "attenteDe (CLIENT | FOURNISSEUR | NOUS | RIEN) + attenteNote, priorite (NORMALE | HAUTE | CHAUD), prochainSuivi (AAAA-MM-JJ ou « aucun » ; tâche « 📞 Suivi projet » du responsable) + prochainSuiviNote. " +
      "Chaque réglage changé laisse une ligne dans la chronologie du projet.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        status: { type: "string", description: "PLANIFIE, EN_COURS, EN_PAUSE, TERMINE, ANNULE" },
        budget: { type: "number" },
        paye: { type: "boolean" },
        responsable: { type: "string", description: "Nom ou courriel d'un membre de l'équipe ; « personne » = aucun" },
        attenteDe: { type: "string", description: "CLIENT | FOURNISSEUR | NOUS | RIEN" },
        attenteNote: { type: "string" },
        priorite: { type: "string", description: "NORMALE | HAUTE | CHAUD" },
        prochainSuivi: { type: "string", description: "AAAA-MM-JJ, ou « aucun »" },
        prochainSuiviNote: { type: "string" },
      },
      required: ["id"],
    },
    handler: async (a) => {
      if (!writesEnabled()) return { error: "Écritures désactivées." };
      const id = s(a.id);
      const db = (await prismaOrg()).db;
      const avant = await db.project.findUnique({
        where: { id },
        select: { id: true, name: true, status: true, responsableId: true, responsable: { select: { name: true } }, attenteDe: true, attenteNote: true, attenteDepuis: true, priorite: true },
      });
      if (!avant) return { error: "Projet introuvable." };
      const uid = (await systemUserId()) || null;
      const data: Record<string, unknown> = {};
      const notes: string[] = [];
      if (s(a.status)) data.status = s(a.status);
      if (num(a.budget) != null) data.budget = D(num(a.budget)!);
      if (typeof a.paye === "boolean") { data.paye = a.paye; if (a.paye) data.payeAt = new Date(); }
      // Responsable
      const resp = s(a.responsable);
      let nouveauResp: { id: string; name: string } | null | undefined;
      if (resp) {
        if (/^(personne|aucun|rien)$/i.test(resp)) nouveauResp = null;
        else {
          const m = await membreParNom(resp);
          if (m === "ambigu") return { error: `Plusieurs membres correspondent à « ${resp} » : préciser le nom complet ou le courriel.` };
          if (!m) return { error: `Aucun membre actif de l'équipe ne correspond à « ${resp} ».` };
          nouveauResp = m;
        }
        if ((nouveauResp?.id ?? null) !== avant.responsableId) {
          data.responsableId = nouveauResp?.id ?? null;
          notes.push(`Responsable : ${avant.responsable?.name ?? "personne"} → ${nouveauResp?.name ?? "personne"}`);
        }
      }
      // En attente de
      const att = s(a.attenteDe).toUpperCase();
      if (att || s(a.attenteNote)) {
        const de = att ? (att === "RIEN" ? null : att) : avant.attenteDe;
        if (de !== null && !["CLIENT", "FOURNISSEUR", "NOUS"].includes(de)) return { error: "attenteDe : CLIENT, FOURNISSEUR, NOUS ou RIEN." };
        const texte = de ? (s(a.attenteNote) || (de === avant.attenteDe ? avant.attenteNote : "") || "").slice(0, 300) || null : null;
        data.attenteDe = de;
        data.attenteNote = texte;
        data.attenteDepuis = de ? (de === avant.attenteDe && avant.attenteDepuis ? avant.attenteDepuis : new Date()) : null;
        const lib = (v: string | null) => (v === "CLIENT" ? "le client" : v === "FOURNISSEUR" ? "un fournisseur" : v === "NOUS" ? "nous" : "rien");
        notes.push(`En attente de : ${lib(avant.attenteDe)} → ${lib(de)}${texte ? ` (${texte})` : ""}`);
      }
      // Priorité
      const prio = s(a.priorite).toUpperCase();
      if (prio) {
        if (!["NORMALE", "HAUTE", "CHAUD"].includes(prio)) return { error: "priorite : NORMALE, HAUTE ou CHAUD." };
        if (prio !== avant.priorite) {
          data.priorite = prio;
          const lp: Record<string, string> = { NORMALE: "Normale", HAUTE: "Haute", CHAUD: "Chaud" };
          notes.push(`Priorité : ${lp[avant.priorite]} → ${lp[prio]}`);
        }
      }
      // Prochain suivi (= la tâche « 📞 Suivi projet », pas de colonne)
      const suivi = s(a.prochainSuivi);
      let dateSuivi: Date | null | undefined;
      let noteSuivi: string | null = null;
      if (suivi) {
        if (/^(aucun|rien|non)$/i.test(suivi)) dateSuivi = null;
        else if (/^\d{4}-\d{2}-\d{2}$/.test(suivi)) dateSuivi = new Date(`${suivi}T14:00:00Z`);
        else return { error: "prochainSuivi : AAAA-MM-JJ ou « aucun »." };
        noteSuivi = dateSuivi ? s(a.prochainSuiviNote).slice(0, 300) || null : null;
        notes.push(dateSuivi ? `Prochain suivi : ${formatJourQuebec(dateSuivi)}${noteSuivi ? ` (${noteSuivi})` : ""}` : "Prochain suivi retiré");
      }
      if (Object.keys(data).length === 0 && dateSuivi === undefined) return { error: "Aucun champ à mettre à jour." };
      if (Object.keys(data).length > 0) await db.project.update({ where: { id }, data });
      // Plan 22 : projet terminé → certificats de garantie datés (envoi au client après approbation).
      if (typeof data.status === "string" && data.status !== avant.status) {
        await (await import("@/lib/contrat/certificat")).surStatutProjet(id, avant.status, data.status as typeof avant.status, { userId: uid, nom: "Claude (connecteur)" });
      }
      const respFinal = nouveauResp !== undefined ? nouveauResp?.id ?? null : avant.responsableId;
      if (nouveauResp) await suiviSuitResponsable({ projectId: id }, nouveauResp.id);
      if (dateSuivi !== undefined) {
        await fixerSuiviTache({ cible: { projectId: id }, date: dateSuivi, description: `${avant.name}${noteSuivi ? ` — ${noteSuivi}` : ""}`, pour: respFinal ?? uid, createdById: uid });
      }
      for (const n of notes) await noterReglage({ projectId: id }, null, `[via Claude] ${n}`);
      return { ok: true, message: `Projet « ${avant.name} » mis à jour.${notes.length ? ` ${notes.join(" · ")}` : ""}` };
    },
  },
  {
    name: "update_lead",
    description: `Met à jour un lead : étape (stage) et/ou valeur estimée. Étapes : NOUVEAU, CONTACTE, APPEL_SANS_REPONSE, RDV_BOOKE, SOUMISSION_A_FAIRE (visite faite, soumission à préparer), PROPOSITION_3D (plan 3D et matériaux proposés, on attend les choix du client), SOUMISSION (soumission envoyée), CORRECTION_SOUMISSION, EN_ATTENTE, PAS_SUR, PLUS_TARD, A_RELANCER, GAGNE, EN_COURS, FINI, PERDU. Passer à PERDU exige perduRaison (une de : ${RAISONS_PERTE.join(" | ")}) et perduNote (explication).`,
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        stage: { type: "string" },
        valeurEstimee: { type: "number" },
        perduRaison: { type: "string", description: "Obligatoire si stage = PERDU" },
        perduNote: { type: "string", description: "Obligatoire si stage = PERDU : pourquoi le lead est perdu" },
      },
      required: ["id"],
    },
    handler: async (a) => {
      if (!writesEnabled()) return { error: "Écritures désactivées." };
      const id = s(a.id);
      const stage = s(a.stage);
      const valeur = num(a.valeurEstimee);
      if (!stage && valeur == null) return { error: "Aucun champ à mettre à jour." };
      const l = await (await prismaOrg()).db.lead.findUnique({ where: { id }, select: { id: true, title: true } });
      if (!l) return { error: "Lead introuvable." };
      if (valeur != null) await (await prismaOrg()).db.lead.update({ where: { id }, data: { valeurEstimee: D(valeur) } });
      if (stage) {
        // Plan 18 : l'étape passe par l'action de l'interface (suivis, rappels, « client gagné », journal), plus par un
        // update direct. Import dynamique : tools.ts reste chargeable sans la pile d'authentification (tests).
        const { moveLeadStage } = await import("@/app/(app)/leads/actions");
        const r = await moveLeadStage(id, stage as never, { perdu: stage === "PERDU" ? { raison: s(a.perduRaison), note: s(a.perduNote) } : null });
        if (!r.ok) return { error: `${r.error ?? "Refusé"}${stage === "PERDU" ? ` (perduRaison parmi : ${RAISONS_PERTE.join(", ")} ; perduNote obligatoire)` : ""}` };
      }
      return { ok: true, message: `Lead « ${l.title} » mis à jour.` };
    },
  },
  {
    name: "create_client_invoice",
    description:
      "Crée et COMPTABILISE une facture CLIENT (multi-lignes) SANS envoyer de courriel au client (contrairement au bouton du site). Chaque ligne : {description, compteCode (compte de produit/Revenus — défaut : premier compte 4xxx), taxe (TPS_TVQ|TPS|TVQ|EXONERE|HORS_CHAMP, défaut TPS_TVQ), montant HT}. Si payee=true, enregistre l'encaissement (compte comptePaiementCode, défaut 1000) et passe la facture à PAYÉE. envoyer reste false (aucun envoi via le connecteur). Retourne le numéro FAC-xxx.",
    inputSchema: {
      type: "object",
      properties: {
        clientNom: { type: "string", description: "Nom du client (créé s'il n'existe pas)" },
        clientId: { type: "string", description: "Id d'un client existant (alternative à clientNom)" },
        projectId: { type: "string", description: "Rattacher à un projet (optionnel)" },
        date: { type: "string", description: "Date de la facture AAAA-MM-JJ (défaut aujourd'hui) — détermine la date de l'écriture de revenu au grand livre" },
        dateFacture: { type: "string", description: "Alias de date (AAAA-MM-JJ)" },
        dateEcheance: { type: "string", description: "AAAA-MM-JJ (optionnel)" },
        lignes: {
          type: "array",
          items: {
            type: "object",
            properties: {
              description: { type: "string" },
              compteCode: { type: "string", description: "N° de compte de produit (ex. 4000)" },
              taxe: { type: "string" },
              montant: { type: "number", description: "Montant HT" },
            },
            required: ["montant"],
          },
        },
        payee: { type: "boolean" },
        comptePaiementCode: { type: "string", description: "N° du compte d'encaissement si payee (défaut 1000)" },
        datePaiement: { type: "string" },
        envoyer: { type: "boolean", description: "Toujours false via le connecteur : la facture est comptabilisée sans courriel au client." },
      },
      required: ["lignes"],
    },
    handler: async (a) => {
      if (!writesEnabled()) return { error: "Écritures désactivées (MCP_WRITE_ENABLED=false)." };
      if (a.envoyer === true) return { error: "L'envoi de courriel n'est pas supporté via le connecteur — utilisez envoyer:false (la facture est comptabilisée sans courriel)." };
      const clientNom = s(a.clientNom);
      const clientId = s(a.clientId);
      if (!clientNom && !clientId) return { error: "clientNom ou clientId requis." };
      const lignesIn = Array.isArray(a.lignes) ? (a.lignes as Record<string, unknown>[]) : [];
      if (lignesIn.length === 0) return { error: "Au moins une ligne (lignes[]) requise." };

      // Compte de produit par défaut (Revenus 4xxx).
      const produits = await (await dbOrg()).account.findMany({ where: { actif: true, type: "PRODUITS" }, select: { id: true, numero: true, nom: true }, orderBy: { numero: "asc" } });
      const defaultProduit = produits.find((c) => /vente|revenu|produit/i.test(c.nom)) ?? produits.find((c) => c.numero.startsWith("4")) ?? produits[0];
      const taxCodes = await (await dbOrg()).taxCode.findMany({ select: { id: true, code: true, tauxTps: true, tauxTvq: true } });
      const taxByCode = new Map(taxCodes.map((t) => [t.code, t]));

      const prep: { description: string; compteProduitId: string; taxCodeId: string | null; montant: Prisma.Decimal; tauxTps: Prisma.Decimal | number; tauxTvq: Prisma.Decimal | number }[] = [];
      for (const l of lignesIn) {
        const montant = num(l.montant);
        if (montant == null) return { error: "Chaque ligne doit avoir un montant numérique." };
        let compteId = defaultProduit?.id;
        if (s(l.compteCode)) {
          const c = await compteParNumero(s(l.compteCode));
          if (!c) return { error: `Compte de produit ${s(l.compteCode)} introuvable (voir list_accounts).` };
          compteId = c.id;
        }
        if (!compteId) return { error: "Aucun compte de produit disponible." };
        const codeTaxe = s(l.taxe) || "TPS_TVQ";
        const tc = taxByCode.get(codeTaxe);
        if (!tc && codeTaxe !== "HORS_CHAMP") return { error: `Code de taxe inconnu : ${codeTaxe}` };
        prep.push({
          description: s(l.description) || "Prestation",
          compteProduitId: compteId,
          taxCodeId: tc?.id ?? null,
          montant: new Prisma.Decimal(montant).toDecimalPlaces(2),
          tauxTps: tc?.tauxTps ?? 0,
          tauxTvq: tc?.tauxTvq ?? 0,
        });
      }
      // L2B-26 : mêmes totaux que l'interface (computeTotaux, Decimal exact, taxe arrondie par ligne).
      const totaux = computeTotaux(prep);
      if (totaux.total.isZero()) return { error: "Total nul." };
      const total = Number(totaux.total);

      const uid = (await systemUserId()) || null;
      const projectId = s(a.projectId) || null;
      const dateFact = s(a.date) || s(a.dateFacture);
      const dateEch = s(a.dateEcheance);
      const payee = a.payee === true;
      const compteP = s(a.comptePaiementCode) || "1000";
      const dateP = s(a.datePaiement);

      try {
        const out = await (await dbOrg()).$transaction(async (tx) => {
          let cid = clientId;
          if (cid) {
            const c = await tx.client.findUnique({ where: { id: cid }, select: { id: true } });
            if (!c) throw new Error("clientId introuvable");
          } else {
            const c = (await tx.client.findFirst({ where: { name: { equals: clientNom, mode: "insensitive" } } })) ?? (await tx.client.create({ data: { organizationId: await getOrgId(), name: clientNom } }));
            cid = c.id;
          }
          const seq = await nextSequence(tx, "invoice");
          const numero = `FAC-${pad(seq)}`;
          const organizationId = await getOrgId();
          const inv = await tx.invoice.create({
            data: {
              organizationId,
              numero,
              clientId: cid,
              projectId,
              date: dateFact ? new Date(`${dateFact}T12:00:00`) : new Date(),
              dateEcheance: dateEch ? new Date(`${dateEch}T12:00:00`) : null,
              statut: "ENVOYEE",
              sousTotal: totaux.sousTotal, tps: totaux.tps, tvq: totaux.tvq, total: totaux.total,
              createdById: uid,
              lignes: { create: prep.map((l, i) => ({ organizationId, description: l.description, montant: l.montant, compteProduitId: l.compteProduitId, taxCodeId: l.taxCodeId, projectId, ordre: i })) },
            },
          });
          await postInvoiceTx(tx, inv.id, { createdById: uid });

          let paiement: string | null = null;
          if (payee) {
            const banque = await tx.account.findFirst({ where: { numero: compteP }, select: { id: true } });
            if (!banque) throw new Error(`Compte d'encaissement ${compteP} introuvable`);
            const pseq = await nextSequence(tx, "payment");
            const pay = await tx.payment.create({
              data: { organizationId, numero: `PAY-${pad(pseq)}`, sens: "RECU", montant: totaux.total, compteBanqueId: banque.id, invoiceId: inv.id, date: dateP ? new Date(`${dateP}T12:00:00`) : new Date(), createdById: uid },
            });
            await postPaymentRecuTx(tx, pay.id, { createdById: uid });
            await tx.invoice.update({ where: { id: inv.id }, data: { statut: "PAYEE" } });
            paiement = pay.numero;
          }
          return { numero, paiement };
        });
        if (payee) await (await import("@/lib/projects/depot")).rapprocherDepotParNumero(out.numero);
        return { ok: true, numero: out.numero, total, paye: payee, paiement: out.paiement, message: `Facture client ${out.numero} comptabilisée (${total} $ TTC)${payee ? ` et encaissée (${out.paiement})` : ""}.` };
      } catch (e) {
        return { error: (e as Error).message };
      }
    },
  },
  {
    name: "record_invoice_payment",
    description: "Enregistre un encaissement sur une facture client EXISTANTE (par numéro FAC-xxx ou invoiceId). Comptabilise le paiement reçu et passe la facture à PAYÉE si soldée. Refusé : facture en brouillon, annulée ou déjà payée, montant nul ou de signe contraire au total, montant supérieur au reste dû (un 2e appel identique, une fois la facture soldée, est donc refusé).",
    inputSchema: {
      type: "object",
      properties: {
        numero: { type: "string", description: "N° de facture (ex. FAC-000012)" },
        invoiceId: { type: "string" },
        montant: { type: "number", description: "Montant encaissé (défaut : reste dû de la facture)" },
        comptePaiementCode: { type: "string", description: "N° du compte d'encaissement (défaut 1000)" },
        date: { type: "string", description: "AAAA-MM-JJ (défaut aujourd'hui)" },
      },
    },
    handler: async (a) => {
      if (!writesEnabled()) return { error: "Écritures désactivées (MCP_WRITE_ENABLED=false)." };
      const numero = s(a.numero);
      const invoiceId = s(a.invoiceId);
      if (!numero && !invoiceId) return { error: "numero ou invoiceId requis." };
      const compteP = s(a.comptePaiementCode) || "1000";
      const dateStr = s(a.date);
      try {
        const out = await (await dbOrg()).$transaction(async (tx) => {
          const trouvee = invoiceId
            ? await tx.invoice.findUnique({ where: { id: invoiceId }, select: { id: true } })
            : await tx.invoice.findFirst({ where: { numero }, select: { id: true } });
          if (!trouvee) throw new Error("Facture introuvable");
          // L1-09 : verrou de ligne (un rejeu simultané attend, puis voit ce paiement), puis la garde commune.
          await tx.invoice.update({ where: { id: trouvee.id }, data: { updatedAt: new Date() } });
          const inv = await tx.invoice.findUniqueOrThrow({ where: { id: trouvee.id }, include: { payments: { select: { montant: true } } } });
          const dejaPaye = inv.payments.reduce((t, p) => t + Number(p.montant), 0);
          const montant = num(a.montant) ?? resteDu(Number(inv.total), dejaPaye);
          const refus = refusPaiement({ statut: inv.statut, total: Number(inv.total), dejaPaye, montant });
          if (refus) throw new Error(refus);
          const banque = await tx.account.findFirst({ where: { numero: compteP }, select: { id: true } });
          if (!banque) throw new Error(`Compte d'encaissement ${compteP} introuvable`);
          const pseq = await nextSequence(tx, "payment");
          const pay = await tx.payment.create({
            data: { organizationId: await getOrgId(), numero: `PAY-${pad(pseq)}`, sens: "RECU", montant: D(montant), compteBanqueId: banque.id, invoiceId: inv.id, date: dateStr ? new Date(`${dateStr}T12:00:00`) : new Date(), createdById: (await systemUserId()) || null },
          });
          await postPaymentRecuTx(tx, pay.id, { createdById: null });
          // Solde payé ? (somme des encaissements ≥ total)
          const paiements = await tx.payment.findMany({ where: { invoiceId: inv.id, sens: "RECU" }, select: { montant: true } });
          const encaisse = paiements.reduce((t, p) => t + Number(p.montant), 0);
          // Valeurs absolues : une note de crédit (total négatif) se règle en négatif (comme recordPaymentRecu).
          if (Math.abs(encaisse) >= Math.abs(Number(inv.total)) - 0.005) await tx.invoice.update({ where: { id: inv.id }, data: { statut: "PAYEE" } });
          return { numero: inv.numero, paiement: pay.numero, montant, solde: r2(Number(inv.total) - encaisse) };
        });
        await (await import("@/lib/projects/depot")).rapprocherDepotParNumero(out.numero);
        return { ok: true, ...out, message: `Encaissement ${out.paiement} de ${out.montant} $ sur ${out.numero}. Solde : ${out.solde} $.` };
      } catch (e) {
        return { error: (e as Error).message };
      }
    },
  },
  {
    name: "update_invoice_date",
    description: "Corrige la DATE d'une facture client déjà comptabilisée (par numéro FAC-xxx ou invoiceId) : met à jour Invoice.date, contrepasse son écriture de revenu à sa date d'origine et la recomptabilise à la nouvelle date (une écriture comptabilisée ne se modifie jamais). Refusé si l'une des deux dates tombe dans une période fermée. N'affecte pas les encaissements.",
    inputSchema: {
      type: "object",
      properties: {
        numero: { type: "string", description: "N° de facture (ex. FAC-000012)" },
        invoiceId: { type: "string" },
        dateFacture: { type: "string", description: "Nouvelle date AAAA-MM-JJ" },
      },
      required: ["dateFacture"],
    },
    handler: async (a) => {
      if (!writesEnabled()) return { error: "Écritures désactivées (MCP_WRITE_ENABLED=false)." };
      const numero = s(a.numero);
      const invoiceId = s(a.invoiceId);
      const dateFacture = s(a.dateFacture);
      if (!numero && !invoiceId) return { error: "numero ou invoiceId requis." };
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateFacture)) return { error: "dateFacture doit être AAAA-MM-JJ." };
      const nouvelleDate = new Date(`${dateFacture}T12:00:00`);
      try {
        const out = await (await dbOrg()).$transaction(async (tx) => {
          const inv = invoiceId
            ? await tx.invoice.findUnique({ where: { id: invoiceId } })
            : await tx.invoice.findFirst({ where: { numero } });
          if (!inv) throw new Error("Facture introuvable");
          await tx.invoice.update({ where: { id: inv.id }, data: { date: nouvelleDate } });
          // Une écriture comptabilisée est immuable (étape 0 R2-R4) : on la contrepasse à SA date
          // puis on recomptabilise la facture à la nouvelle date. Période fermée → refus.
          const entry = await tx.journalEntry.findFirst({ where: { sourceType: "FACTURE_CLIENT", sourceId: inv.id, reversalOfId: null, reversedBy: null } });
          if (!entry) return { numero: inv.numero, ecriture: null };
          await reverseEntryTx(tx, entry.id, { date: entry.date, description: `Redatage de ${inv.numero} au ${dateFacture} — contrepassation de ${entry.numero}` });
          const nouvelle = await postInvoiceTx(tx, inv.id);
          return { numero: inv.numero, ecriture: nouvelle.numero };
        });
        return { ok: true, ...out, message: `${out.numero} redatée au ${dateFacture}${out.ecriture ? ` (écriture ${out.ecriture})` : ""}.` };
      } catch (e) {
        return { error: (e as Error).message };
      }
    },
  },
  {
    name: "void_invoice",
    description: "Annule une facture client comptabilisée (par numéro FAC-xxx ou invoiceId), comme le bouton Annuler du CRM : contrepasse son écriture de revenu et passe la facture à ANNULÉE. REFUSÉ si la facture a des encaissements (un encaissement reçu ne s'efface pas : note de crédit + remboursement du client), si elle est en brouillon ou déjà annulée.",
    inputSchema: {
      type: "object",
      properties: { numero: { type: "string" }, invoiceId: { type: "string" } },
    },
    handler: async (a) => {
      if (!writesEnabled()) return { error: "Écritures désactivées (MCP_WRITE_ENABLED=false)." };
      const numero = s(a.numero);
      const invoiceId = s(a.invoiceId);
      if (!numero && !invoiceId) return { error: "numero ou invoiceId requis." };
      try {
        // L2B-26 : même règle que l'action de l'interface (cancelInvoice) ; avant, les encaissements étaient contrepassés.
        const db = await dbOrg();
        const select = { id: true, numero: true, payments: { select: { id: true } } } as const;
        const inv = invoiceId
          ? await db.invoice.findUnique({ where: { id: invoiceId }, select })
          : await db.invoice.findFirst({ where: { numero }, select });
        if (!inv) return { error: "Facture introuvable" };
        if (inv.payments.length > 0) {
          return { error: `${inv.numero} a ${inv.payments.length} encaissement(s) : une facture payée ne s'annule pas. Faites une note de crédit (facture au montant négatif) puis le remboursement du client.` };
        }
        const { cancelInvoice } = await import("@/app/(app)/comptabilite/actions");
        const r = await cancelInvoice(inv.id);
        if (!r.ok) return { error: r.error ?? "Annulation refusée." };
        return { ok: true, numero: inv.numero, message: `${inv.numero} annulée (écriture de revenu contrepassée).` };
      } catch (e) {
        return { error: (e as Error).message };
      }
    },
  },
  {
    name: "reverse_journal_entry",
    description: "Contrepasse une écriture de journal MANUELLE (par numéro EJ-xxx) : crée l'écriture inverse comptabilisée. Idempotent. Refusé pour une écriture d'une pièce (facture, paiement, dépense, main-d'œuvre, remise…) : la corriger par la pièce elle-même (void_invoice, annulation ou correction dans le CRM), sinon la pièce et le grand livre divergent.",
    inputSchema: {
      type: "object",
      properties: {
        numeroEJ: { type: "string", description: "N° d'écriture (ex. EJ-000676)" },
        date: { type: "string", description: "Date de la contrepassation AAAA-MM-JJ (défaut aujourd'hui)" },
      },
      required: ["numeroEJ"],
    },
    handler: async (a) => {
      if (!writesEnabled()) return { error: "Écritures désactivées (MCP_WRITE_ENABLED=false)." };
      const numeroEJ = s(a.numeroEJ);
      if (!numeroEJ) return { error: "numeroEJ requis." };
      const dateStr = s(a.date);
      const uid = (await systemUserId()) || null;
      try {
        const out = await (await dbOrg()).$transaction(async (tx) => {
          const entry = await tx.journalEntry.findFirst({ where: { numero: numeroEJ } });
          if (!entry) throw new Error("Écriture introuvable");
          // L2B-26 : seules les écritures saisies à la main (sans pièce) se contrepassent ici.
          if (!ECRITURES_SANS_PIECE.includes(entry.sourceType)) {
            throw new Error(`${numeroEJ} vient d'une pièce (${entry.sourceType}) : corrigez la pièce elle-même (annulation ou correction dans le CRM), pas son écriture.`);
          }
          const r = await reverseEntryTx(tx, entry.id, { createdById: uid, date: dateStr ? new Date(`${dateStr}T12:00:00`) : undefined });
          return { source: numeroEJ, contrepassation: r.numero };
        });
        return { ok: true, ...out, message: `${out.source} contrepassée par ${out.contrepassation}.` };
      } catch (e) {
        return { error: (e as Error).message };
      }
    },
  },
  {
    name: "schema_crm",
    description:
      "Structure de la base du CRM : tables (modèles Prisma, noms en PascalCase à mettre entre guillemets doubles dans le SQL) et leurs colonnes avec le type. Colonnes secrètes et tables de jetons exclues. À appeler avant requete_sql. Paramètre facultatif `table` pour une seule table.",
    inputSchema: { type: "object", properties: { table: { type: "string", description: "Nom exact d'une table (ex. Expense), facultatif" } } },
    privateOnly: true, // Assistant IA / Jarvis (local) : jamais via le tunnel
    // T7.8 : lit SEULEMENT la structure (information_schema.columns : noms et types), aucune ligne de données →
    // aucune fuite inter-organisation possible ; identique pour toutes les organisations.
    handler: async (a) => {
      const table = s(a.table);
      const cols = await prisma.$queryRaw<{ t: string; c: string; ty: string; nul: string }[]>`
        select table_name as t, column_name as c, data_type as ty, is_nullable as nul
        from information_schema.columns where table_schema = 'public' order by table_name, ordinal_position`;
      const tables: Record<string, string[]> = {};
      for (const r of cols) {
        if (TABLES_INTERDITES.includes(r.t) || r.t.startsWith("_") || COLONNE_SECRETE.test(r.c)) continue;
        if (table && r.t.toLowerCase() !== table.toLowerCase()) continue;
        (tables[r.t] ??= []).push(`${r.c} (${r.ty}${r.nul === "YES" ? ", null" : ""})`);
      }
      if (table && !Object.keys(tables).length) return { error: `Table ${table} introuvable (ou interdite).` };
      return table ? tables : { tables: Object.fromEntries(Object.entries(tables).map(([t, c]) => [t, c.map((x) => x.split(" ")[0])])) };
    },
  },
  {
    name: "requete_sql",
    description:
      "LECTURE LIBRE de la base du CRM (clients, projets, dépenses, factures, écritures, pointage, leads, documents…) : une requête PostgreSQL SELECT ou WITH, en LECTURE SEULE (rôle Postgres dédié mcp_readonly, transaction READ ONLY, 5 s, 500 lignes max). Certaines tables et colonnes (jetons, mots de passe, réglages) ne sont pas accordées à ce rôle : nommer les colonnes au lieu de `select *` si une permission est refusée. Tables entre guillemets doubles (\"Expense\", \"Project\"), colonnes camelCase entre guillemets (\"projectId\"). Montants en dollars (Decimal). Les colonnes secrètes sont retirées. Pour MODIFIER des données, utiliser les autres outils (create_*, update_*…), jamais du SQL.",
    inputSchema: { type: "object", properties: { sql: { type: "string", description: "Une seule requête SELECT ou WITH" } }, required: ["sql"] },
    privateOnly: true, // Assistant IA / Jarvis (local) : jamais via le tunnel
    handler: async (a) => {
      const sql = s(a.sql).replace(/;+\s*$/, "");
      const refus = verifierRequete(sql);
      if (refus) return { error: refus };
      // Connexion dédiée en lecture seule, sinon RIEN (jamais de repli sur le client principal).
      const lecture = clientLectureSeule();
      if (!lecture) return { error: REFUS_SANS_LECTURE_SEULE };
      // T7.8 / module 13 R2 : organisation de l'appel (opératrice seule pendant la bêta), app.org_id + RLS.
      const orgId = await getOrgId();
      if (!requeteSqlPermise(orgId)) return { error: REFUS_ORGANISATION };
      return executerRequeteSql(lecture, sql, orgId);
    },
  },
  // ── Marketing & réseaux sociaux (lib/mcp/outils-marketing.ts) ─────────────
  ...OUTILS_MARKETING,
  ...OUTILS_CATALOGUE,
  ...OUTILS_ESTIMATION,
  // ── ChatbotX : stats, boîte de réception, contrôle (lib/mcp/outils-chatbot.ts) ─
  ...OUTILS_CHATBOT,
  // ── Porte-à-porte, lecture seule (plan 18 T3.9, lib/mcp/outils-pap.ts) ─────
  ...OUTILS_PAP,
];

export const MCP_TOOLS_BY_NAME = new Map(MCP_TOOLS.map((t) => [t.name, t]));
