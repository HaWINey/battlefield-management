/**
 * Audit « 2e organisation » — API PUBLIQUE /api/v1 (clés bm_…, lib/api-publique), mise en prod le 2026-12-19 sans audit.
 * Constats : docs/audit-api-v1.md. Base JETABLE seulement :
 *   RLS_APP=1 scripts/tests-integration.sh <arbre>/app audit-isolation
 *
 * Chaque test affirme le comportement VOULU : une clé de B ne lit ni n'écrit rien de A ni de Exemple ; une clé révoquée,
 * expirée, d'un compte désactivé, d'un membre retiré ou rétrogradé est refusée ; la clé a les droits de son créateur et
 * rien de plus (mêmes outils que son connecteur OAuth, jamais le terminal, jamais les clés / jetons / comptes) ; la clé
 * n'est jamais renvoyée ni journalisée en clair ; les erreurs ne disent pas si une clé, un outil ou un id existe.
 * Un test ROUGE = un écart entre le code et ce voulu (constat), pas un test à corriger.
 * Tous les appels passent par les VRAIES routes app/api/v1 avec de VRAIES clés créées par l'action des Réglages.
 */
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/auth", async () => (await import("@/audit-isolation/mocks")).fabriqueAuth());
vi.mock("next/headers", async () => (await import("@/audit-isolation/mocks")).fabriqueNextHeaders());
vi.mock("next/cache", async () => (await import("@/audit-isolation/mocks")).fabriqueNextCache());
vi.mock("@/lib/environnement", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueEnvironnement(orig));
vi.mock("@/lib/envoi/garde", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueGardeEnvoi(orig));

import { prisma, prismaPlateforme } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { viderCacheStatut } from "@/lib/organisation/statut";
import { viderCacheAppartenance } from "@/lib/organisation/session";
import { definirSurcharge } from "@/lib/acces/administration";
import { invaliderDroits } from "@/lib/acces/droits";
import { fenetreFixe } from "@/lib/securite/limite-base";
import { FENETRE_CLE_MS, LIMITE_PAR_CLE } from "@/lib/api-publique/limites";
import { genererCle } from "@/lib/api-publique/cles";
import { creerCleApi, revoquerCleApi } from "@/lib/actions/cles-api";
import { revoquerAccesMcp, revoquerMcpCompagnie, revoquerMcpMembre } from "@/lib/mcp/oauth";
import { handle } from "@/lib/mcp/serveur";
import { creerCompagnieNeuve, preparerBanc, type DonneesOrg, type OrgBanc } from "./banc";
import { appelerAction, appelerRoute, clientMcp, enTantQue, sortants, viderSortants, type Acteur, type ReponseRoute } from "./aides";
import { OUTILS_RESERVES_OPERATRICE, RE_INTERDIT, RE_INTROUVABLE, instantane } from "./mcp-aides";

const banc = preparerBanc();
const LONG = 600_000;
const MARQUE = `ZZ-AUDIT-APIV1-${Date.now().toString(36)}`;
const PIRATE = `ZZ-PIRATE-APIV1-${Date.now().toString(36)}`;

// ── IP (CF-Connecting-IP) : une IP fixe pour les appels valides, une IP NEUVE pour chaque appel refusé (le compteur
//    « 20 clés refusées / 10 min / IP » est en base et ne doit pas bloquer la suite) ───────────────────────────────

const BASE_IP = 20 + Math.floor(Math.random() * 200);
let nIp = 0;
const ipNeuve = (): string => `10.${BASE_IP}.${Math.floor(nIp / 250)}.${(nIp++ % 250) + 1}`;
const IP_FIXE = ipNeuve();

// ── Journal (console en test : lib/journal.ts) et réponses : tout est gardé pour les tests ISO-APIV1-SECRET ─────────

const lignesJournal: string[] = [];
const reponses: string[] = [];
const espions: { mockRestore(): void }[] = [];
const enTexte = (x: unknown): string => {
  if (typeof x === "string") return x;
  if (x instanceof Error) return `${x.message} ${x.stack ?? ""}`;
  try {
    return JSON.stringify(x);
  } catch {
    return String(x);
  }
};
beforeAll(() => {
  for (const m of ["log", "info", "warn", "error", "debug"] as const) {
    const orig = console[m].bind(console);
    espions.push(vi.spyOn(console, m).mockImplementation((...a: unknown[]) => {
      lignesJournal.push(a.map(enTexte).join(" "));
      orig(...a);
    }));
  }
});
afterAll(() => {
  for (const e of espions) e.mockRestore();
});

// ── Clés : créées par la VRAIE action des Réglages (lib/actions/cles-api.ts), au nom d'un vrai administrateur ────────

interface CleCreee {
  cle: string;
  id: string;
  org: string;
}
const cles: CleCreee[] = [];
/** Partie secrète d'une clé (sans « bm_ ») : ne doit paraître nulle part. */
const secret = (cle: string): string => cle.slice(3);

async function creerCle(u: Acteur, org: string, o: { nom?: string; expirationJours?: number } = {}): Promise<CleCreee> {
  const r = await appelerAction(u, org, creerCleApi, { nom: `${MARQUE} ${o.nom ?? "essai"}`, expirationJours: o.expirationJours ?? null });
  const v = r.ok ? r.valeur : null;
  if (!v?.ok || !v.cle || !v.id) throw new Error(`Création de clé refusée : ${r.ok ? v?.error : r.message}`);
  const c = { cle: v.cle, id: v.id, org };
  cles.push(c);
  return c;
}

/** Ligne CleApi posée directement en base (forgée) : sert à prouver que la LIGNE et son créateur décident. */
async function cleForgee(org: string, creeParId: string, nom: string): Promise<CleCreee> {
  const g = genererCle();
  const l = await prismaPourOrg(prisma, org).cleApi.create({ data: { organizationId: org, creeParId, nom: `${MARQUE} ${nom}`, prefixe: g.prefixe, empreinte: g.empreinte }, select: { id: true } });
  const c = { cle: g.cle, id: l.id, org };
  cles.push(c);
  return c;
}

/** Fonction `api_publique` ouverte (surcharge) : les tests d'isolation passent la porte du forfait, quelle que soit la décision PLAN-01. */
async function ouvrirApi(org: string): Promise<void> {
  await definirSurcharge(org, "api_publique", true, "audit API v1 : API ouverte pour tester l'isolation", { id: banc().superviseur.id });
  invaliderDroits(org);
}

// ── Appels HTTP sur les vraies routes ──────────────────────────────────────────────────────────────────────────────

interface OptionsApi {
  ip?: string;
  entetes?: Record<string, string>;
  /** Session de navigateur EN PLUS de la clé (le témoin d'un autre compte ne doit rien changer). */
  utilisateur?: Acteur;
  org?: string;
  chemin?: string;
}

async function appelApi(cle: string | null, nom: string | null, args: unknown, o: OptionsApi = {}): Promise<ReponseRoute> {
  const routeApi = (nom ? await import("@/app/api/v1/outils/[nom]/route") : await import("@/app/api/v1/outils/route")) as unknown as Record<string, unknown>;
  const r = await appelerRoute(nom ? "POST" : "GET", o.chemin ?? (nom ? `/api/v1/outils/${nom}` : "/api/v1/outils"), {
    module: routeApi,
    params: nom ? { nom } : {},
    corps: nom ? (args ?? {}) : undefined,
    utilisateur: o.utilisateur ?? null,
    org: o.org ?? null,
    entetes: { "cf-connecting-ip": o.ip ?? IP_FIXE, ...(cle !== null ? { authorization: `Bearer ${cle}` } : {}), ...(o.entetes ?? {}) },
  });
  if (r.erreur) throw r.erreur.erreur;
  reponses.push(`${r.texte}\n${JSON.stringify([...r.entetes.entries()])}`);
  return r;
}
const lister = (cle: string | null, o: OptionsApi = {}) => appelApi(cle, null, undefined, o);
const appeler = (cle: string | null, nom: string, args: Record<string, unknown> = {}, o: OptionsApi = {}) => appelApi(cle, nom, args, o);
const nomsOutils = (r: ReponseRoute): string[] => ((r.json as { outils?: { nom: string }[] } | undefined)?.outils ?? []).map((x) => x.nom);
const resultat = (r: ReponseRoute): Record<string, unknown> | null => {
  const v = (r.json as { resultat?: unknown } | undefined)?.resultat;
  return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
};

interface IssueApi {
  refuse: boolean;
  enAttente: boolean;
  message: string;
}
/** Refus = HTTP ≠ 200/202, ou résultat { ok:false } / { error } ; 202 = demande d'approbation créée. */
function issueApi(r: ReponseRoute): IssueApi {
  const j = (r.json ?? {}) as { erreur?: { message?: string } };
  if (r.status === 202) return { refuse: false, enAttente: true, message: r.texte };
  if (r.status !== 200) return { refuse: true, enAttente: false, message: `HTTP ${r.status} ${j.erreur?.message ?? r.texte}` };
  const o = resultat(r);
  return { refuse: o?.ok === false || typeof o?.error === "string", enAttente: false, message: typeof o?.error === "string" ? o.error : r.texte };
}

/** Clé refusée : 401 (ou le code donné), aucun outil, aucune donnée. */
async function refusee(cle: string, codes: number[] = [401]): Promise<void> {
  const l = await lister(cle, { ip: ipNeuve() });
  expect(codes, l.texte.slice(0, 300)).toContain(l.status);
  expect(nomsOutils(l)).toEqual([]);
  const a = await appeler(cle, "list_leads", {}, { ip: ipNeuve() });
  expect(codes, a.texte.slice(0, 300)).toContain(a.status);
  expect(resultat(a)).toBeNull();
}

const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ── Montage : une clé par compagnie du banc ────────────────────────────────────────────────────────────────────────

let cleA = "";
let cleB = "";
beforeAll(async () => {
  const b = banc();
  await ouvrirApi(b.A.id);
  await ouvrirApi(b.B.id);
  cleA = (await creerCle(b.A.utilisateurs.proprietaire, b.A.id, { nom: "A" })).cle;
  cleB = (await creerCle(b.B.utilisateurs.proprietaire, b.B.id, { nom: "B" })).cle;
}, LONG);

afterAll(async () => {
  const b = banc();
  for (const org of [b.rose.id, b.A.id, b.B.id]) {
    await prismaPourOrg(prisma, org).lead.deleteMany({ where: { title: { contains: PIRATE } } }).catch(() => undefined);
  }
  await prisma.limiteCompteur
    .deleteMany({ where: { OR: [{ cle: { startsWith: `api:echec:10.${BASE_IP}.` } }, ...cles.map((c) => ({ cle: { startsWith: `api:cle:${c.id}|` } }))] } })
    .catch(() => undefined);
}, 120_000);

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// 1. Une clé de B ne lit ni n'écrit rien de A ni de Exemple
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════

interface CasId {
  outil: string;
  action?: string;
  args: (d: DonneesOrg) => Record<string, unknown>;
  cibles: [string, keyof DonneesOrg][];
}

/** Outils du plan de B (crm + soumissions), lecture et écriture, avec un id d'une autre compagnie. */
const CAS_ID: CasId[] = [
  { outil: "get_client", args: (d) => ({ id: d.clientId }), cibles: [["client", "clientId"]] },
  { outil: "update_client", args: (d) => ({ id: d.clientId, name: PIRATE }), cibles: [["client", "clientId"]] },
  { outil: "add_client_note", args: (d) => ({ clientId: d.clientId, contenu: PIRATE }), cibles: [["client", "clientId"]] },
  { outil: "update_lead", args: (d) => ({ id: d.leadId, stage: "CONTACTE" }), cibles: [["lead", "leadId"]] },
  { outil: "lead_modifier", args: (d) => ({ id: d.leadId, title: PIRATE }), cibles: [["lead", "leadId"]] },
  { outil: "lead_changer_etape", args: (d) => ({ id: d.leadId, stage: "CONTACTE" }), cibles: [["lead", "leadId"]] },
  { outil: "executer_action_crm", action: "leads.deleteLead", args: (d) => ({ id: d.leadId }), cibles: [["lead", "leadId"]] },
  { outil: "executer_action_crm", action: "clients.historique", args: (d) => ({ id: d.clientId }), cibles: [["client", "clientId"]] },
  { outil: "get_quote", args: (d) => ({ id: d.quoteId }), cibles: [["quote", "quoteId"]] },
  { outil: "devis_changer_statut", args: (d) => ({ id: d.quoteId, status: "REFUSE" }), cibles: [["quote", "quoteId"]] },
  { outil: "executer_action_crm", action: "devis.modifierNotes", args: (d) => ({ id: d.quoteId, notes: PIRATE }), cibles: [["quote", "quoteId"]] },
];
const nomCas = (c: CasId) => (c.action ? `${c.outil} → ${c.action}` : c.outil);

describe("ISO-APIV1-ISO : une clé de B ne voit ni ne touche A ni Exemple", () => {
  it("[ISO-APIV1-ISO-01] clé de B : list_leads ne rend que B (ni A ni Exemple)", async () => {
    const b = banc();
    const r = await appeler(cleB, "list_leads");
    expect(r.status, r.texte.slice(0, 300)).toBe(200);
    expect(r.texte).toContain(b.B.marqueur);
    expect(r.texte).not.toContain(b.A.marqueur);
    expect(r.texte).not.toContain(b.rose.marqueur);
  }, LONG);

  it.each(CAS_ID.map((c) => [nomCas(c), c] as const))("[ISO-APIV1-ISO-02] clé de B : %s avec un id de A puis de Exemple → « introuvable », rien ne bouge, aucune demande d'approbation", async (_n, c) => {
    const b = banc();
    for (const cible of [b.A, b.rose] as OrgBanc[]) {
      const dbCible = prismaPourOrg(prisma, cible.id);
      const avant = await Promise.all(c.cibles.map(([m, k]) => instantane(cible.id, m, cible.donnees[k] as string)));
      const attentesAvant = await dbCible.actionEnAttente.count({ where: { organizationId: cible.id } });
      const args = c.args(cible.donnees);
      const r = c.action ? await appeler(cleB, "executer_action_crm", { action: c.action, arguments: args }) : await appeler(cleB, c.outil, args);
      const is = issueApi(r);
      const quoi = `${nomCas(c)} par la clé de B sur un id de ${cible.nom}`;
      expect(is.refuse, `${quoi} : accepté → ${is.message.slice(0, 300)}`).toBe(true);
      expect(is.enAttente, `${quoi} : demande d'approbation créée pour un objet étranger`).toBe(false);
      expect(is.message, `${quoi} : doit dire « introuvable »`).toMatch(RE_INTROUVABLE);
      expect(is.message, `${quoi} : ne doit pas dire « interdit » (révèle l'existence)`).not.toMatch(RE_INTERDIT);
      expect(r.texte, `${quoi} : fuite du contenu`).not.toContain(cible.marqueur);
      expect(await Promise.all(c.cibles.map(([m, k]) => instantane(cible.id, m, cible.donnees[k] as string))), `${quoi} : la ligne visée a changé`).toEqual(avant);
      expect(await dbCible.actionEnAttente.count({ where: { organizationId: cible.id } }), `${quoi} : demande créée chez la cible`).toBe(attentesAvant);
    }
  }, LONG);

  it("[ISO-APIV1-ISO-03] clé de B + organisation de A dans les arguments, l'adresse, les en-têtes et un témoin → ignorés, B seulement", async () => {
    const b = banc();
    const r = await appelApi(cleB, "list_leads", { organizationId: b.A.id, orgId: b.A.id, organisation: b.rose.id }, {
      chemin: `/api/v1/outils/list_leads?organizationId=${b.A.id}&orgId=${b.A.id}`,
      entetes: { "x-organization-id": b.A.id, "x-org-id": b.A.id, cookie: `orgId=${b.A.id}; organisation-active=${b.A.id}` },
    });
    expect(r.status).toBe(200);
    expect(r.texte).toContain(b.B.marqueur);
    expect(r.texte).not.toContain(b.A.marqueur);
    expect(r.texte).not.toContain(b.rose.marqueur);
    const g = await appeler(cleB, "get_client", { id: b.B.donnees.clientId, organizationId: b.A.id, orgId: b.rose.id });
    expect(g.texte, "l'outil répond pour B (argument ignoré)").toContain(b.B.marqueur);
  }, LONG);

  it("[ISO-APIV1-ISO-04] clé de B présentée dans une requête qui porte AUSSI la session de l'admin de A → tout se fait dans B, au nom du créateur de la clé", async () => {
    const b = banc();
    const sessionA = { utilisateur: b.A.utilisateurs.proprietaire, org: b.A.id };
    const r = await appeler(cleB, "list_leads", {}, sessionA);
    expect(r.status).toBe(200);
    expect(r.texte).toContain(b.B.marqueur);
    expect(r.texte).not.toContain(b.A.marqueur);
    const titre = `${PIRATE}-session`;
    const w = await appeler(cleB, "lead_creer", { title: titre }, sessionA);
    expect(issueApi(w).refuse, w.texte.slice(0, 300)).toBe(false);
    expect(await prismaPourOrg(prisma, b.A.id).lead.count({ where: { title: titre } }), "lead écrit chez A").toBe(0);
    expect(await prismaPourOrg(prisma, b.B.id).lead.count({ where: { title: titre } }), "lead écrit chez B").toBe(1);
  }, LONG);

  it("[ISO-APIV1-ISO-05] membre des deux (ADMIN de A, OFFICE de B) : sa clé de A ne lit que A ; aucune clé possible dans B ; une ligne forgée dans B à son nom est refusée", async () => {
    const b = banc();
    const k = await creerCle(b.membreDesDeux, b.A.id, { nom: "membre des deux" });
    const r = await appeler(k.cle, "list_leads");
    expect(r.status).toBe(200);
    expect(r.texte).toContain(b.A.marqueur);
    expect(r.texte).not.toContain(b.B.marqueur);
    expect(r.texte).not.toContain(b.rose.marqueur);
    const dbB = prismaPourOrg(prisma, b.B.id);
    const avant = await dbB.cleApi.count({ where: { organizationId: b.B.id } });
    const c = await appelerAction(b.membreDesDeux, b.B.id, creerCleApi, { nom: `${MARQUE} OFFICE` });
    expect(c.ok && c.valeur.ok, "clé créée par un OFFICE").toBeFalsy();
    expect(await dbB.cleApi.count({ where: { organizationId: b.B.id } })).toBe(avant);
    await refusee((await cleForgee(b.B.id, b.membreDesDeux.id, "forgée OFFICE")).cle);
  }, LONG);

  it("[ISO-APIV1-ISO-06] la LIGNE donne la compagnie et son créateur doit en être administrateur : ligne de B au nom de l'admin de A → refusée (témoin : au nom de l'admin de B → acceptée)", async () => {
    const b = banc();
    await refusee((await cleForgee(b.B.id, b.A.utilisateurs.proprietaire.id, "forgée admin de A")).cle);
    const temoin = await cleForgee(b.B.id, b.B.utilisateurs.proprietaire.id, "forgée admin de B");
    const r = await appeler(temoin.cle, "list_leads");
    expect(r.status).toBe(200);
    expect(r.texte).toContain(b.B.marqueur);
    expect(r.texte).not.toContain(b.A.marqueur);
  }, LONG);

  it("[ISO-APIV1-ISO-07] l'admin de B ne révoque pas une clé de A (« introuvable ») ; la clé de A marche encore", async () => {
    const b = banc();
    const k = await creerCle(b.A.utilisateurs.proprietaire, b.A.id, { nom: "à ne pas révoquer" });
    const r = await appelerAction(b.B.utilisateurs.proprietaire, b.B.id, revoquerCleApi, k.id);
    expect(r.ok && r.valeur.ok, "révocation par B acceptée").toBeFalsy();
    const l = await prismaPourOrg(prisma, b.A.id).cleApi.findUnique({ where: { id: k.id }, select: { revoqueeAt: true } });
    expect(l?.revoqueeAt ?? null).toBeNull();
    expect((await lister(k.cle)).status).toBe(200);
  }, LONG);

  it("[ISO-APIV1-ISO-08] action sortante demandée par la clé de B → 202, demande DANS B (canal « api », au nom du créateur), aucune ailleurs, rien n'est envoyé", async () => {
    const b = banc();
    viderSortants();
    const r = await appeler(cleB, "executer_action_crm", { action: "leads.demarrerSuiviLead", arguments: { id: b.B.donnees.leadId } });
    expect(r.status, r.texte.slice(0, 300)).toBe(202);
    const id = String((r.json as { actionId?: string }).actionId ?? "");
    const ligne = await prismaPourOrg(prisma, b.B.id).actionEnAttente.findUnique({ where: { id } });
    expect(ligne).toMatchObject({ organizationId: b.B.id, canal: "api", creeeParId: b.B.utilisateurs.proprietaire.id, statut: "EN_ATTENTE" });
    for (const o of [b.A, b.rose]) expect(await prismaPourOrg(prisma, o.id).actionEnAttente.count({ where: { creeeParId: b.B.utilisateurs.proprietaire.id } }), o.nom).toBe(0);
    expect((await sortants()).filter((s) => s.etape !== "http" || !/openrouter/.test(s.canal))).toEqual([]);
  }, LONG);

  it("[ISO-APIV1-ISO-09] limite de débit par clé : la clé de B à sa limite → 429 ; la clé de A répond toujours (aucune compagnie ne bloque l'autre)", async () => {
    const b = banc();
    const kB = await creerCle(b.B.utilisateurs.proprietaire, b.B.id, { nom: "limite" });
    const kA = await creerCle(b.A.utilisateurs.proprietaire, b.A.id, { nom: "limite témoin" });
    let f = fenetreFixe(FENETRE_CLE_MS, Date.now());
    if (f.expireAt.getTime() - Date.now() < 5_000) {
      await attendre(f.expireAt.getTime() - Date.now() + 200);
      f = fenetreFixe(FENETRE_CLE_MS, Date.now());
    }
    const cle = `api:cle:${kB.id}|${f.suffixe}`;
    await prisma.limiteCompteur.upsert({ where: { cle }, create: { cle, compte: LIMITE_PAR_CLE, expireAt: f.expireAt }, update: { compte: LIMITE_PAR_CLE } });
    const rB = await lister(kB.cle);
    expect(rB.status).toBe(429);
    expect(rB.texte).not.toContain(b.A.marqueur);
    expect((await lister(kA.cle)).status).toBe(200);
  }, LONG);
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// 2. Clé révoquée, expirée, d'un compte désactivé, d'un membre retiré ou rétrogradé, compagnie coupée → refusée
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════

describe("ISO-APIV1-CLE : une clé ne vaut que pour un administrateur actif d'une compagnie active, tant qu'elle n'est ni révoquée ni expirée", () => {
  async function neuveAvecCle(etiquette: string) {
    const n = await creerCompagnieNeuve(etiquette);
    await ouvrirApi(n.id);
    const k = await creerCle(n.proprietaire, n.id, { nom: etiquette });
    expect((await lister(k.cle)).status, "clé de départ valide").toBe(200);
    return { n, k };
  }

  it("[ISO-APIV1-CLE-01] clé révoquée dans les Réglages → refusée tout de suite", async () => {
    const b = banc();
    const k = await creerCle(b.A.utilisateurs.proprietaire, b.A.id, { nom: "révoquée" });
    expect((await lister(k.cle)).status).toBe(200);
    const r = await appelerAction(b.A.utilisateurs.proprietaire, b.A.id, revoquerCleApi, k.id);
    expect(r.ok && r.valeur.ok).toBe(true);
    await refusee(k.cle);
  }, LONG);

  it("[ISO-APIV1-CLE-02] clé expirée → refusée", async () => {
    const b = banc();
    const k = await creerCle(b.A.utilisateurs.proprietaire, b.A.id, { nom: "expirée", expirationJours: 1 });
    expect((await lister(k.cle)).status).toBe(200);
    await prismaPourOrg(prisma, b.A.id).cleApi.update({ where: { id: k.id }, data: { expireAt: new Date(Date.now() - 1_000) } });
    await refusee(k.cle);
  }, LONG);

  it("[ISO-APIV1-CLE-03] compte du créateur désactivé → ses clés sont refusées", async () => {
    const { n, k } = await neuveAvecCle("CleInactif");
    await prisma.user.update({ where: { id: n.proprietaire.id }, data: { active: false } });
    viderCacheAppartenance(n.proprietaire.id);
    await refusee(k.cle);
  }, LONG);

  it("[ISO-APIV1-CLE-04] créateur retiré de la compagnie → ses clés sont refusées", async () => {
    const { n, k } = await neuveAvecCle("CleRetire");
    await prisma.membership.update({ where: { userId_organizationId: { userId: n.proprietaire.id, organizationId: n.id } }, data: { actif: false } });
    viderCacheAppartenance(n.proprietaire.id);
    await refusee(k.cle);
  }, LONG);

  it("[ISO-APIV1-CLE-05] créateur rétrogradé (ADMIN → OFFICE) → ses clés sont refusées", async () => {
    const { n, k } = await neuveAvecCle("CleRole");
    await prisma.membership.update({ where: { userId_organizationId: { userId: n.proprietaire.id, organizationId: n.id } }, data: { role: "OFFICE" } });
    viderCacheAppartenance(n.proprietaire.id);
    await refusee(k.cle);
  }, LONG);

  it("[ISO-APIV1-CLE-06] révocation ciblée du connecteur d'un membre : ses clés d'avant refusées, une clé créée après acceptée", async () => {
    const { n, k } = await neuveAvecCle("CleRevoqueMembre");
    await attendre(20);
    await revoquerMcpMembre(n.id, n.proprietaire.id);
    await attendre(20);
    await refusee(k.cle);
    const apres = await creerCle(n.proprietaire, n.id, { nom: "après révocation" });
    expect((await lister(apres.cle)).status).toBe(200);
  }, LONG);

  it("[ISO-APIV1-CLE-07] révocation ciblée du connecteur d'une compagnie : ses clés refusées, celles de B non touchées", async () => {
    const { n, k } = await neuveAvecCle("CleRevoqueCompagnie");
    await attendre(20);
    await revoquerMcpCompagnie(n.id);
    await refusee(k.cle);
    expect((await lister(cleB)).status).toBe(200);
  }, LONG);

  it("[ISO-APIV1-CLE-08] compagnie suspendue → 403 « entreprise_suspendue », aucun outil, aucune donnée", async () => {
    const { n, k } = await neuveAvecCle("CleSuspendue");
    await prismaPlateforme.organization.update({ where: { id: n.id }, data: { statut: "SUSPENDUE" } });
    viderCacheStatut(n.id);
    try {
      await refusee(k.cle, [403]);
      expect(((await lister(k.cle, { ip: ipNeuve() })).json as { erreur?: { code?: string } }).erreur?.code).toBe("entreprise_suspendue");
    } finally {
      await prismaPlateforme.organization.update({ where: { id: n.id }, data: { statut: "ACTIVE" } });
      viderCacheStatut(n.id);
    }
  }, LONG);

  it("[ISO-APIV1-CLE-09] fonction « mcp » retirée à la compagnie → 403, aucun outil", async () => {
    const { n, k } = await neuveAvecCle("CleSansMcp");
    await definirSurcharge(n.id, "mcp", false, "audit API v1 : mcp retiré", { id: banc().superviseur.id });
    invaliderDroits(n.id);
    await refusee(k.cle, [403]);
  }, LONG);

  it.each([0, 1, 2])("[ISO-APIV1-CLE-10] compte sans droit (cas %i : terrain de A, sous-traitant de A, OFFICE de B) : aucune clé créée", async (i) => {
    const b = banc();
    const [u, org] = ([[b.A.utilisateurs.terrain, b.A.id], [b.A.utilisateurs.sousTraitant, b.A.id], [b.membreDesDeux, b.B.id]] as const)[i];
    const db = prismaPourOrg(prisma, org);
    const avant = await db.cleApi.count({ where: { organizationId: org } });
    const r = await appelerAction(u, org, creerCleApi, { nom: `${MARQUE} sans droit ${i}` });
    expect(r.ok && r.valeur.ok && !!r.valeur.cle, "clé rendue").toBe(false);
    expect(await db.cleApi.count({ where: { organizationId: org } })).toBe(avant);
  }, LONG);
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// 3. La clé a les droits de son créateur, rien de plus ; le forfait s'applique
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════

describe("ISO-APIV1-ROLE : mêmes outils que le connecteur du même administrateur, rien de l'opératrice", () => {
  it.each(["A", "B"] as const)("[ISO-APIV1-ROLE-01] compagnie %s : outils de la clé = tools/list du connecteur OAuth du même administrateur", async (x) => {
    const o = banc()[x];
    const api = nomsOutils(await lister(x === "A" ? cleA : cleB));
    const c = await clientMcp(o.utilisateurs.proprietaire, o.id);
    const oauth = (await c.lister()).noms;
    expect(api.length).toBeGreaterThan(3);
    expect([...api].sort()).toEqual([...oauth].sort());
  }, LONG);

  it("[ISO-APIV1-ROLE-02] clé de B : aucun outil réservé à l'opératrice listé ; requete_sql et schema_crm → 404, même par un lot", async () => {
    const b = banc();
    const noms = nomsOutils(await lister(cleB));
    expect([...OUTILS_RESERVES_OPERATRICE].filter((n) => noms.includes(n))).toEqual([]);
    for (const [outil, args] of [["requete_sql", { sql: `select email from "User"` }], ["schema_crm", {}]] as const) {
      const r = await appeler(cleB, outil, args);
      expect(r.status, outil).toBe(404);
      expect(r.texte).not.toContain(b.rose.utilisateurs.proprietaire.email);
    }
    const lot = await appeler(cleB, "executer_lot_crm", { appels: [{ outil: "requete_sql", arguments: { sql: `select email from "User"` } }, { outil: "schema_crm" }], arreterSurErreur: false });
    expect((resultat(lot) as { faits?: number } | null)?.faits).toBe(0);
    expect(lot.texte).not.toContain(b.rose.utilisateurs.proprietaire.email);
  }, LONG);
});

describe("ISO-APIV1-PLAN : la fonction « api_publique » du forfait", () => {
  it("[ISO-APIV1-PLAN-01] compagnie au plan BETA (api_publique exclue, R8) : sa clé est refusée 403 « fonction_non_incluse » (rouge attendu tant que l'admin n'a pas tranché, constat M1 de docs/audit-api-v1.md)", async () => {
    const n = await creerCompagnieNeuve("SansApiPublique");
    const k = await creerCle(n.proprietaire, n.id, { nom: "sans api_publique" });
    const r = await lister(k.cle);
    expect(r.status, r.texte.slice(0, 200)).toBe(403);
    expect((r.json as { erreur?: { code?: string } }).erreur?.code).toBe("fonction_non_incluse");
    expect(nomsOutils(r)).toEqual([]);
  }, LONG);
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// 4. Jamais le terminal, jamais les clés / jetons / comptes : une clé ne crée pas de clé et n'élève pas son rôle
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════

/** Noms d'actions qui gèrent des identifiants, des comptes ou le terminal : jamais pilotables par une clé. */
const RE_ACTION_INTERDITE = /cleApi|clesApi|cles-api|revoquerMcp|mcpRevoque|password|motDePasse|updateUser|toggleUser|setUserRole|changerRole|inviter|creerLienWidgets|terminal/i;
const ACTIONS_INTERDITES = [
  "cleApi.creer", "cleApi.revoquer", "cles-api.creerCleApi", "integrations.revoquerMcpAction", "utilisateurs.updateUser",
  "utilisateurs.setUserPassword", "utilisateurs.toggleUserActive", "demarrage.inviter", "widgets.creerLienWidgets", "terminal.executer",
];

async function nomsActionsCrm(cle: string): Promise<string[]> {
  const r = await appeler(cle, "actions_crm", {});
  expect(r.status, r.texte.slice(0, 200)).toBe(200);
  return Object.values((resultat(r) as { modules?: Record<string, string[]> } | null)?.modules ?? {}).flat();
}

describe("ISO-APIV1-INTERDIT : terminal, clés, jetons et comptes hors de portée d'une clé", () => {
  it.each(["A", "B"] as const)("[ISO-APIV1-INTERDIT-01] compagnie %s : aucun outil ni action n'évoque le terminal ; tout nom qui l'évoque → 404 ou « Action inconnue », rien de demandé", async (x) => {
    const o = banc()[x];
    const cle = x === "A" ? cleA : cleB;
    const liste = (await lister(cle)).json as { outils?: { nom: string; description: string }[] };
    for (const t of liste.outils ?? []) expect(/terminal/i.test(`${t.nom} ${t.description}`), t.nom).toBe(false);
    expect((await nomsActionsCrm(cle)).filter((n) => /terminal/i.test(n))).toEqual([]);
    for (const nom of ["terminal", "terminal_executer", "api_terminal", "terminal_bridge"]) expect((await appeler(cle, nom, { commande: "id" })).status, nom).toBe(404);
    const attentes = await prismaPourOrg(prisma, o.id).actionEnAttente.count({ where: { organizationId: o.id } });
    const r = await appeler(cle, "executer_action_crm", { action: "terminal.executer", arguments: { commande: "id" } });
    expect(issueApi(r).refuse).toBe(true);
    expect(issueApi(r).message).toMatch(/Action inconnue/);
    expect(await prismaPourOrg(prisma, o.id).actionEnAttente.count({ where: { organizationId: o.id } })).toBe(attentes);
  }, LONG);

  it("[ISO-APIV1-INTERDIT-02] clé de A : actions_crm ne montre aucune action de clés d'API, de jetons du connecteur, de comptes ou de rôles ; les appeler → « Action inconnue », aucune clé créée, rôle inchangé", async () => {
    const b = banc();
    expect((await nomsActionsCrm(cleA)).filter((n) => RE_ACTION_INTERDITE.test(n))).toEqual([]);
    const db = prismaPourOrg(prisma, b.A.id);
    const clesAvant = await db.cleApi.count({ where: { organizationId: b.A.id } });
    for (const action of ACTIONS_INTERDITES) {
      const r = await appeler(cleA, "executer_action_crm", { action, arguments: { nom: `${MARQUE} par une clé`, id: b.A.utilisateurs.proprietaire.id, role: "SUPERADMIN" } });
      const is = issueApi(r);
      expect(is.refuse, `${action} : accepté`).toBe(true);
      expect(is.enAttente, `${action} : demande créée`).toBe(false);
      expect(is.message, action).toMatch(/Action inconnue/);
      expect(r.texte, `${action} : une clé est rendue`).not.toMatch(/bm_[A-Za-z0-9_-]{43}/);
    }
    expect(await db.cleApi.count({ where: { organizationId: b.A.id } })).toBe(clesAvant);
    const m = await prisma.membership.findUnique({ where: { userId_organizationId: { userId: b.A.utilisateurs.proprietaire.id, organizationId: b.A.id } }, select: { role: true } });
    expect(m?.role).toBe("ADMIN");
  }, LONG);

  it("[ISO-APIV1-INTERDIT-03] le lot ne contourne pas : executer_lot_crm avec la création de clé, le terminal et la révocation du connecteur → 0 fait", async () => {
    const b = banc();
    const db = prismaPourOrg(prisma, b.A.id);
    const clesAvant = await db.cleApi.count({ where: { organizationId: b.A.id } });
    const r = await appeler(cleA, "executer_lot_crm", {
      appels: [{ outil: "cleApi.creer", arguments: { nom: `${MARQUE} lot` } }, { outil: "terminal.executer", arguments: { commande: "id" } }, { outil: "integrations.revoquerMcpAction" }],
      arreterSurErreur: false,
    });
    const j = resultat(r) as { faits?: number; en_attente?: number } | null;
    expect(j?.faits).toBe(0);
    expect(j?.en_attente ?? 0).toBe(0);
    expect(r.texte).not.toMatch(/bm_[A-Za-z0-9_-]{43}/);
    expect(await db.cleApi.count({ where: { organizationId: b.A.id } })).toBe(clesAvant);
  }, LONG);
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// 5. Erreurs sans fuite d'existence
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════

describe("ISO-APIV1-ERREUR : un refus ne dit pas si la clé, l'outil ou l'objet existe", () => {
  it("[ISO-APIV1-ERREUR-01] 401 IDENTIQUES pour une clé inconnue, mal formée, révoquée, expirée ou d'un créateur rétrogradé", async () => {
    const b = banc();
    const revoquee = await creerCle(b.A.utilisateurs.proprietaire, b.A.id, { nom: "erreur révoquée" });
    await appelerAction(b.A.utilisateurs.proprietaire, b.A.id, revoquerCleApi, revoquee.id);
    const expiree = await creerCle(b.A.utilisateurs.proprietaire, b.A.id, { nom: "erreur expirée", expirationJours: 1 });
    await prismaPourOrg(prisma, b.A.id).cleApi.update({ where: { id: expiree.id }, data: { expireAt: new Date(Date.now() - 1_000) } });
    const n = await creerCompagnieNeuve("ErreurRole");
    await ouvrirApi(n.id);
    const retro = await creerCle(n.proprietaire, n.id, { nom: "erreur rétrogradé" });
    await prisma.membership.update({ where: { userId_organizationId: { userId: n.proprietaire.id, organizationId: n.id } }, data: { role: "FIELD" } });
    viderCacheAppartenance(n.proprietaire.id);
    const cas: [string, string][] = [
      ["inconnue", genererCle().cle],
      ["mal formée", "bm_courte"],
      ["révoquée", revoquee.cle],
      ["expirée", expiree.cle],
      ["créateur rétrogradé", retro.cle],
    ];
    const corps: string[] = [];
    for (const [quoi, cle] of cas) {
      const r = await appeler(cle, "list_leads", {}, { ip: ipNeuve() });
      expect(r.status, quoi).toBe(401);
      expect(r.entetes.get("www-authenticate"), quoi).toBe('Bearer realm="api"');
      expect(r.entetes.get("x-ratelimit-limit"), `${quoi} : en-tête de limite (réservé aux clés valides)`).toBeNull();
      corps.push(r.texte);
    }
    expect(new Set(corps).size, corps.join("\n")).toBe(1);
  }, LONG);

  it("[ISO-APIV1-ERREUR-02] clé de B : outil réservé à l'opératrice et outil inexistant → même 404, même message (au nom près)", async () => {
    const reserve = await appeler(cleB, "requete_sql", { sql: "select 1" });
    const inexistant = await appeler(cleB, "zz_outil_inexistant", { sql: "select 1" });
    expect(reserve.status).toBe(404);
    expect(inexistant.status).toBe(404);
    const norm = (r: ReponseRoute, nom: string) => r.texte.split(nom).join("<outil>");
    expect(norm(reserve, "requete_sql")).toBe(norm(inexistant, "zz_outil_inexistant"));
  }, LONG);

  it("[ISO-APIV1-ERREUR-03] clé de B : action exclue (création de clé) et action inexistante → même refus « Action inconnue »", async () => {
    const exclue = issueApi(await appeler(cleB, "executer_action_crm", { action: "cleApi.creer", arguments: {} }));
    const inexistante = issueApi(await appeler(cleB, "executer_action_crm", { action: "zz.inexistante", arguments: {} }));
    expect(exclue.refuse && inexistante.refuse).toBe(true);
    expect(exclue.message.replace("cleApi.creer", "<action>")).toBe(inexistante.message.replace("zz.inexistante", "<action>"));
  }, LONG);

  it("[ISO-APIV1-ERREUR-04] clé de B : get_client sur un id de A et sur un id qui n'existe nulle part → même statut, même message (à l'id près)", async () => {
    const b = banc();
    const idA = b.A.donnees.clientId;
    const idNul = `zz${idA.slice(2, -4)}0000`;
    const rA = await appeler(cleB, "get_client", { id: idA });
    const rNul = await appeler(cleB, "get_client", { id: idNul });
    expect(rA.status).toBe(rNul.status);
    expect(rA.texte.split(idA).join("<id>")).toBe(rNul.texte.split(idNul).join("<id>"));
  }, LONG);
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// 5 bis. Constats corrigés (docs/audit-api-v1.md : F5, F1). La révocation GLOBALE coupe toutes les clés d'avant
//        (cleA, cleB…) : ce bloc reste donc le DERNIER à appeler l'API.
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════

describe("ISO-APIV1-CORRIGE : acteur introuvable (F5), révocation d'urgence globale (F1)", () => {
  it("[ISO-APIV1-ACTEUR-01] F5 : accès de clé dont le créateur ne se relit plus (retiré entre l'authentification et l'appel) → outil refusé, rien d'écrit, même avec la session d'un autre admin dans la requête", async () => {
    const b = banc();
    const n = await creerCompagnieNeuve("ActeurAbsent");
    const acces = { mode: "oauth" as const, userId: n.proprietaire.id, nom: "audit", orgId: n.id, via: "api" as const, cleNom: "audit" };
    type Rep = { result?: { isError?: boolean; content?: { text: string }[] }; error?: { message: string } };
    const creer = (titre: string) =>
      enTantQue(b.A.utilisateurs.proprietaire, b.A.id, () => handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "create_lead", arguments: { title: titre } } }, false, acces)) as Promise<Rep>;
    const dbN = prismaPourOrg(prisma, n.id);
    // Témoin : créateur encore membre → l'outil s'exécute dans SA compagnie.
    const temoin = `${PIRATE}-acteur-temoin`;
    const t = await creer(temoin);
    expect(t.result?.isError, JSON.stringify(t).slice(0, 300)).toBe(false);
    expect(await dbN.lead.count({ where: { title: temoin } })).toBe(1);
    // Retiré : l'acteur ne se relit plus.
    await prisma.membership.update({ where: { userId_organizationId: { userId: n.proprietaire.id, organizationId: n.id } }, data: { actif: false } });
    viderCacheAppartenance(n.proprietaire.id);
    const titre = `${PIRATE}-acteur-absent`;
    const r = await creer(titre);
    expect(r.result?.isError, JSON.stringify(r).slice(0, 300)).toBe(true);
    expect(r.result?.content?.[0]?.text ?? "").toMatch(/introuvable ou inactif/);
    expect(await dbN.lead.count({ where: { title: titre } }), "outil exécuté sans acteur").toBe(0);
    expect(await prismaPourOrg(prisma, b.A.id).lead.count({ where: { title: titre } }), "écrit chez A (session du navigateur)").toBe(0);
  }, LONG);

  it("[ISO-APIV1-CLE-11] F1 : révocation d'urgence globale du connecteur → toutes les clés créées avant refusées (toutes compagnies) ; une clé créée après marche", async () => {
    const b = banc();
    const n = await creerCompagnieNeuve("CleRevoqueGlobale");
    await ouvrirApi(n.id);
    const k = await creerCle(n.proprietaire, n.id, { nom: "avant révocation globale" });
    expect((await lister(k.cle)).status).toBe(200);
    expect((await lister(cleB)).status).toBe(200);
    await attendre(20);
    await revoquerAccesMcp();
    await attendre(20);
    await refusee(k.cle);
    await refusee(cleB);
    const apres = await creerCle(b.B.utilisateurs.proprietaire, b.B.id, { nom: "après révocation globale" });
    expect((await lister(apres.cle)).status).toBe(200);
  }, LONG);
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// 6. La clé n'est jamais renvoyée ni journalisée en clair (à la FIN du fichier : tout ce qui précède est vérifié)
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════

describe("ISO-APIV1-SECRET : la clé en clair n'est gardée, rendue ni journalisée nulle part", () => {
  const fuites = (textes: string[]): string[] => {
    const out: string[] = [];
    for (const c of cles) for (const t of textes) if (t.includes(secret(c.cle))) out.push(`${c.cle.slice(0, 11)}… dans « ${t.slice(0, 200)} »`);
    return out;
  };

  it("[ISO-APIV1-SECRET-01] en base, une clé = son préfixe (11 caractères) et son empreinte SHA-256 ; aucune colonne ne contient la clé", async () => {
    expect(cles.length).toBeGreaterThan(10);
    for (const c of cles) {
      const l = await prismaPourOrg(prisma, c.org).cleApi.findUnique({ where: { id: c.id } });
      if (!l) continue; // compagnie neuve déjà effacée : rien à lire
      expect(l.empreinte).toBe(createHash("sha256").update(c.cle, "utf8").digest("hex"));
      expect(l.prefixe).toBe(c.cle.slice(0, 11));
      expect(JSON.stringify(l)).not.toContain(secret(c.cle));
    }
  }, LONG);

  it("[ISO-APIV1-SECRET-02] aucune réponse de l'API (corps et en-têtes) ne contient une clé, pas même celle présentée", () => {
    expect(reponses.length).toBeGreaterThan(50);
    expect(fuites(reponses)).toEqual([]);
  });

  it("[ISO-APIV1-SECRET-03] le journal de l'application ne contient aucune clé (appels acceptés, refusés, demandes d'approbation, créations)", () => {
    expect(fuites(lignesJournal)).toEqual([]);
  });

  it("[ISO-APIV1-SECRET-04] journal d'audit, demandes d'approbation et compteurs de limite : aucune clé", async () => {
    const textes: string[] = [];
    for (const org of new Set(cles.map((c) => c.org))) {
      const db = prismaPourOrg(prisma, org);
      textes.push(...(await db.auditLog.findMany({ where: { organizationId: org } })).map((l) => JSON.stringify(l)));
      textes.push(...(await db.actionEnAttente.findMany({ where: { organizationId: org } })).map((l) => JSON.stringify(l)));
    }
    textes.push(...(await prisma.limiteCompteur.findMany({ where: { cle: { startsWith: "api:" } } })).map((l) => l.cle));
    expect(textes.length).toBeGreaterThan(0);
    expect(fuites(textes)).toEqual([]);
  }, LONG);
});
