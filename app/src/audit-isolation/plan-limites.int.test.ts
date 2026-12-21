/**
 * Audit « 2e organisation » — LIMITES du plan TEST_MINIMAL de B (utilisateurs 2, stockage 1 Go et 1 Mo par fichier,
 * 5 appels IA par jour, 1 $ US d'IA par mois, 5 courriels par jour) : elles bloquent POUR VRAI, par les vrais chemins ;
 * les compteurs de B ne bougent pas quand A ou Exemple consomme, et l'inverse.
 *   RLS_APP=1 scripts/tests-integration.sh <arbre>/app audit-isolation
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/auth", async () => (await import("@/audit-isolation/mocks")).fabriqueAuth());
vi.mock("next/headers", async () => (await import("@/audit-isolation/mocks")).fabriqueNextHeaders());
vi.mock("next/cache", async () => (await import("@/audit-isolation/mocks")).fabriqueNextCache());
vi.mock("@/lib/environnement", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueEnvironnement(orig));
vi.mock("@/lib/envoi/garde", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueGardeEnvoi(orig));

import type { ScheduledJob } from "@prisma/client";
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { definirSurcharge, retirerSurcharge } from "@/lib/acces/administration";
import { invaliderDroits } from "@/lib/acces/droits";
import { coutIaMois, lireCompteur, reserver, reserverCourriel, type CleCompteur } from "@/lib/acces/quotas";
import { usageOctets } from "@/lib/acces/stockage";
import type { CleFonction } from "@/lib/acces/fonctions";
import { nouvelleCle, stockage } from "@/lib/storage";
import { enregistrerCoutIa } from "@/lib/llm";
import { sendEmail } from "@/lib/gmail";
import { inviterMembre } from "@/lib/organisation/invitation";
import { inviterMembreDemarrage } from "@/app/(app)/demarrage/actions";
import { createUser } from "@/app/(app)/admin/utilisateurs/actions";
import { lireRecuScan } from "@/lib/scan/file";
import { traiterStructurerLead } from "@/lib/leads/structurer";
import { genererImageOpenRouter } from "@/lib/openrouter-images";
import { traiterRecherchePrix } from "@/lib/estimate/prix-web-serveur";
import { LIMITES_PLAN_MINIMAL, preparerBanc } from "./banc";
import { appelerAction, enTantQue, sortants, viderSortants } from "./aides";
import { issue, moisUtc, poserEnv } from "./plan-aides";

const banc = preparerBanc();
const par = () => ({ id: banc().superviseur.id, name: banc().superviseur.nom });
const dbB = () => prismaPourOrg(prisma, banc().B.id);
const courriels: string[] = [];
const courrielTest = (cle: string) => {
  const c = `zz-${banc().suffixe}-plan-${cle}@test.local`;
  courriels.push(c);
  return c;
};

afterAll(async () => {
  if (courriels.length) await prismaPlateforme.user.deleteMany({ where: { email: { in: courriels } } }).catch(() => undefined);
});

/** Remet à zéro les compteurs et le coût IA du mois de B (base jetable ; B est l'entreprise de test). */
async function remettreB(): Promise<void> {
  const b = banc();
  await dbB().compteurUsage.deleteMany({});
  await dbB().appSetting.deleteMany({ where: { key: { startsWith: "ia:cout:" } } });
  invaliderDroits(b.B.id);
}

describe("utilisateurs (limite 2 ; le banc a semé 4 membres actifs dans B par un chemin direct)", () => {
  it("[ISO-PLAN-LIMITE-01] précondition : B compte au moins 2 membres actifs pour une limite de 2", async () => {
    const n = await prisma.membership.count({ where: { organizationId: banc().B.id, actif: true, user: { active: true } } });
    expect(LIMITES_PLAN_MINIMAL.utilisateurs).toBe(2);
    expect(n).toBeGreaterThanOrEqual(2);
  });

  it("[ISO-PLAN-LIMITE-02] B : inviter un membre de plus par l'assistant de démarrage (vrai chemin) est refusé, aucun compte ni membre créé", async () => {
    const b = banc();
    const avant = await prisma.membership.count({ where: { organizationId: b.B.id } });
    const email = courrielTest("invite-demarrage");
    const fd = new FormData();
    fd.set("nom", "Employé de trop");
    fd.set("courriel", email);
    fd.set("role", "FIELD");
    const r = await appelerAction(b.B.utilisateurs.proprietaire, b.B.id, inviterMembreDemarrage, fd);
    expect(r.ok && (r.valeur as { ok: boolean }).ok).toBe(false);
    // Refusé PAR LA LIMITE (pas par la saisie) : sinon le test ne prouve rien.
    expect(r.ok ? (r.valeur as { error?: string }).error ?? "" : r.message).toMatch(/Limite atteinte : 2 utilisateurs/);
    expect(await prisma.user.count({ where: { email } })).toBe(0);
    expect(await prisma.membership.count({ where: { organizationId: b.B.id } })).toBe(avant);
  });

  it("[ISO-PLAN-LIMITE-03] B : créer un utilisateur par Réglages → Utilisateurs (vrai chemin) est refusé, aucun compte créé", async () => {
    const b = banc();
    const avant = await prisma.membership.count({ where: { organizationId: b.B.id } });
    const email = courrielTest("cree-reglages");
    const fd = new FormData();
    fd.set("name", "Employé de trop");
    fd.set("email", email);
    fd.set("password", "motdepasse-assez-long-123");
    fd.set("role", "FIELD");
    const r = await appelerAction(b.B.utilisateurs.proprietaire, b.B.id, createUser, fd);
    expect(r.ok && (r.valeur as { ok: boolean }).ok).toBe(false);
    // Pas un refus de saisie (nom, courriel, mot de passe, rôle). NB : createUser avale la QuotaDepasse de
    // membershipInitial dans son catch et répond « Ce courriel est déjà utilisé » (actions.ts:45-51) : le message
    // ne permet pas de distinguer la limite d'une autre erreur ; la limite elle-même est prouvée par ISO-PLAN-LIMITE-04.
    expect(r.ok ? (r.valeur as { error?: string }).error ?? "" : r.message).not.toMatch(/requis|invalide|minimum|rôle/i);
    expect(await prisma.user.count({ where: { email } })).toBe(0);
    expect(await prisma.membership.count({ where: { organizationId: b.B.id } })).toBe(avant);
  });

  it("[ISO-PLAN-LIMITE-04] B : inviterMembre (lib) refuse « Limite atteinte : 2 utilisateurs »", async () => {
    const b = banc();
    const email = courrielTest("invite-lib");
    await expect(inviterMembre(b.B.id, { nom: "Employé de trop", courriel: email, role: "FIELD" }, par())).rejects.toThrow(/Limite atteinte : 2 utilisateurs/);
    expect(await prisma.user.count({ where: { email } })).toBe(0);
  });
});

describe("stockage (1 Go, 1 Mo par fichier)", () => {
  it("[ISO-PLAN-LIMITE-05] B : un fichier qui dépasse 1 Go au total est refusé (« Espace plein »), rien n'est écrit", async () => {
    const b = banc();
    const avant = await usageOctets(b.B.id);
    await dbB().storageUsage.upsert({ where: { organizationId: b.B.id }, create: { organizationId: b.B.id, octetsUtilises: BigInt(1024 ** 3 - 100) }, update: { octetsUtilises: BigInt(1024 ** 3 - 100) } });
    try {
      const cle = await avecOrganisation(b.B.id, () => nouvelleCle("audit-plein.bin"));
      await expect(avecOrganisation(b.B.id, () => stockage().put(cle, Buffer.alloc(1000)))).rejects.toThrow(/Espace plein/);
      expect(await avecOrganisation(b.B.id, () => stockage().exists(cle))).toBe(false);
    } finally {
      await dbB().storageUsage.update({ where: { organizationId: b.B.id }, data: { octetsUtilises: BigInt(avant), seuilAlerte: 0 } });
    }
  });

  it("[ISO-PLAN-LIMITE-06] B : un fichier de plus de 1 Mo est refusé (« trop volumineux »)", async () => {
    const b = banc();
    const cle = await avecOrganisation(b.B.id, () => nouvelleCle("audit-gros.bin"));
    await expect(avecOrganisation(b.B.id, () => stockage().put(cle, Buffer.alloc(1_600_000)))).rejects.toThrow(/trop volumineux/);
  });

  it("[ISO-PLAN-LIMITE-07] A et Exemple écrivent des fichiers : l'utilisation de B ne bouge pas ; B écrit : celle de A ne bouge pas", async () => {
    const b = banc();
    const avantB = await usageOctets(b.B.id);
    const avantA = await usageOctets(b.A.id);
    const cleA = await avecOrganisation(b.A.id, async () => { const c = await nouvelleCle("audit-a.bin"); await stockage().put(c, Buffer.alloc(4000)); return c; });
    const cleR = await avecOrganisation(b.rose.id, async () => { const c = await nouvelleCle("audit-rose.bin"); await stockage().put(c, Buffer.alloc(4000)); return c; });
    expect(await usageOctets(b.B.id)).toBe(avantB);
    expect(await usageOctets(b.A.id)).toBe(avantA + 4000);
    const cleB = await avecOrganisation(b.B.id, async () => { const c = await nouvelleCle("audit-b.bin"); await stockage().put(c, Buffer.alloc(500)); return c; });
    expect(await usageOctets(b.A.id)).toBe(avantA + 4000);
    expect(await usageOctets(b.B.id)).toBe(avantB + 500);
    await avecOrganisation(b.A.id, () => stockage().delete(cleA));
    await avecOrganisation(b.rose.id, () => stockage().delete(cleR));
    await avecOrganisation(b.B.id, () => stockage().delete(cleB));
  });
});

// ── IA : 5 appels par jour, 1 $ US par mois, par de VRAIES fonctions ────────────

interface FonctionIa {
  nom: string;
  /** Fonction du plan à réactiver le temps du test (sinon B est refusé par la fonction avant le quota). */
  fonction: CleFonction;
  /** Hôte appelé quand l'IA est réellement sollicitée. */
  hote: RegExp;
  appeler: (orgId?: string) => Promise<unknown>;
  /**
   * Décision du propriétaire (corrections, lot 7) : fonction RÉSERVÉE à l'organisation opératrice tant qu'aucun
   * compteur par compagnie n'existe. Le témoin prouve alors le chemin réel CHEZ EXEMPLE ; pour B, refus sans appel.
   */
  temoinChezOperatrice?: boolean;
}

const IA_HOTES = /openrouter\.ai|anthropic\.com/;

const FONCTIONS_IA: FonctionIa[] = [
  {
    nom: "OCR d'un reçu (lireRecuScan)",
    fonction: "ia_ocr_documents",
    hote: IA_HOTES,
    appeler: async () => {
      const b = banc();
      const r = await dbB().recuScan.create({ data: { organizationId: b.B.id, statut: "A_LIRE", texte: `Reçu Quincaillerie ${b.B.marqueur} total 45,99 TPS TVQ ${Date.now()}`, nomFichier: "recu.txt", typeFichier: "text/plain" } });
      return enTantQue(null, b.B.id, () => lireRecuScan(b.B.id, r.id));
    },
  },
  {
    nom: "structuration d'un lead (job STRUCTURER_LEAD)",
    fonction: "ia_ocr_documents",
    hote: IA_HOTES,
    appeler: async () => {
      const b = banc();
      // Nouvelle description à chaque fois : une description déjà lue par l'IA n'est pas relue.
      await dbB().lead.update({ where: { id: b.B.donnees.leadId }, data: { description: `Bonjour, je veux refaire ma cuisine au complet, budget 30 000, début au printemps ${b.B.marqueur} ${Date.now()}` } });
      const job = { id: "zz-audit-job", organizationId: b.B.id, type: "STRUCTURER_LEAD", payload: { leadId: b.B.donnees.leadId } } as unknown as ScheduledJob;
      return enTantQue(null, b.B.id, () => traiterStructurerLead(job));
    },
  },
  {
    nom: "rendu d'image (genererImageOpenRouter)",
    fonction: "ia_visualiseur",
    hote: IA_HOTES,
    appeler: () => enTantQue(null, banc().B.id, () => genererImageOpenRouter({ modele: "modele-audit", prompt: "cuisine blanche", images: [] })),
  },
  {
    nom: "recherche de prix web (job PRIX_WEB, Claude Code du poste local)",
    fonction: "estimateur_v2",
    hote: /poste-local\.banc\.invalid/,
    temoinChezOperatrice: true,
    appeler: async (orgId) => {
      const b = banc();
      const org = orgId ?? b.B.id;
      const db = prismaPourOrg(prisma, org);
      const e = await db.estimate.create({ data: { organizationId: org, titre: `Estimation ${b.B.marqueur}`, typeSoumission: "EXTERIEUR" } });
      const job = { id: "zz-audit-job", organizationId: org, type: "PRIX_WEB", payload: { estimateId: e.id, tacheId: "zz-tache", elements: [], debut: new Date().toISOString() } } as unknown as ScheduledJob;
      const remettre = poserEnv({ PRIX_WEB_URL: "https://poste-local.banc.invalid", PRIX_WEB_API_KEY: "cle-audit" });
      try {
        return await enTantQue(null, org, () => traiterRecherchePrix(job));
      } finally {
        remettre();
        if (org !== b.B.id) await db.estimate.deleteMany({ where: { id: e.id } }).catch(() => undefined);
      }
    },
  },
];

async function appelsIaDeB(f: FonctionIa, orgId?: string): Promise<number> {
  viderSortants();
  await issue(() => f.appeler(orgId));
  const s = await sortants();
  viderSortants();
  return s.filter((x) => x.etape === "http" && f.hote.test(x.canal)).length;
}

describe("IA de B (5 appels par jour, 1 $ US par mois)", () => {
  beforeEach(remettreB);

  it.each(FONCTIONS_IA)("[ISO-PLAN-LIMITE-IA-TEMOIN] B, compteur à 0 : $nom joint bien l'IA (le chemin testé est réel)", async (f) => {
    const b = banc();
    await definirSurcharge(b.B.id, f.fonction, true, "audit plan : quota IA", par());
    try {
      expect(await appelsIaDeB(f, f.temoinChezOperatrice ? b.rose.id : undefined)).toBeGreaterThan(0);
    } finally {
      await retirerSurcharge(b.B.id, f.fonction, par());
    }
  });

  it.each(FONCTIONS_IA)("[ISO-PLAN-LIMITE-IA-JOUR] B, 5 appels IA déjà faits aujourd'hui : le 6e — $nom — est refusé avant l'appel", async (f) => {
    const b = banc();
    await definirSurcharge(b.B.id, f.fonction, true, "audit plan : quota IA", par());
    try {
      for (let i = 0; i < LIMITES_PLAN_MINIMAL.iaAppelsParJour; i++) await reserver("ia:appels", 1, b.B.id);
      expect(await lireCompteur(b.B.id, "ia:appels")).toBe(5);
      expect(await appelsIaDeB(f)).toBe(0);
      expect(await lireCompteur(b.B.id, "ia:appels")).toBeLessThanOrEqual(5);
    } finally {
      await retirerSurcharge(b.B.id, f.fonction, par());
    }
  });

  it.each(FONCTIONS_IA)("[ISO-PLAN-LIMITE-IA-BUDGET] B, budget IA du mois (1 $ US) atteint : $nom est refusé avant l'appel", async (f) => {
    const b = banc();
    await definirSurcharge(b.B.id, f.fonction, true, "audit plan : budget IA", par());
    try {
      await dbB().appSetting.create({ data: { organizationId: b.B.id, key: `ia:cout:${moisUtc()}`, value: String(LIMITES_PLAN_MINIMAL.iaBudgetMensuelUsd) } });
      expect(await coutIaMois(b.B.id)).toBeGreaterThanOrEqual(1);
      expect(await appelsIaDeB(f)).toBe(0);
    } finally {
      await retirerSurcharge(b.B.id, f.fonction, par());
    }
  });

  it("[ISO-PLAN-LIMITE-IA-COUT] un coût IA enregistré chez A ou chez Exemple ne compte pas dans le budget du mois de B", async () => {
    const b = banc();
    const avantB = await coutIaMois(b.B.id);
    const avantOperatrice = await coutIaMois(b.rose.id);
    await avecOrganisation(b.A.id, () => enregistrerCoutIa("audit-plan", 0.75));
    await avecOrganisation(b.rose.id, () => enregistrerCoutIa("audit-plan", 0.5));
    expect(await coutIaMois(b.B.id)).toBe(avantB);
    await avecOrganisation(b.B.id, () => enregistrerCoutIa("audit-plan", 0.25));
    expect(await coutIaMois(b.B.id)).toBeCloseTo(avantB + 0.25, 5);
    // Ménage : coût de Exemple rendu à sa valeur (base partagée entre fichiers).
    const cle = `ia:cout:${moisUtc()}`;
    const r = prismaPourOrg(prisma, b.rose.id);
    if (avantOperatrice === 0) await r.appSetting.deleteMany({ where: { key: { in: [cle, `${cle}:audit-plan`] } } });
    else await r.appSetting.update({ where: { organizationId_key: { organizationId: b.rose.id, key: cle } }, data: { value: String(avantOperatrice) } });
    await r.appSetting.deleteMany({ where: { key: `${cle}:audit-plan` } });
  });
});

describe("courriels de B (5 par jour)", () => {
  beforeEach(remettreB);

  it("[ISO-PLAN-LIMITE-08] B : la réservation d'envoi (reserverCourriel, celle de lib/gmail) refuse le 6e courriel du jour", async () => {
    const b = banc();
    for (let i = 0; i < 5; i++) await reserverCourriel(b.B.id);
    await expect(reserverCourriel(b.B.id)).rejects.toThrow(/5 courriels par jour/);
    expect(await lireCompteur(b.B.id, "courriels")).toBe(5);
  });

  it("[ISO-PLAN-LIMITE-09] B sans boîte : sendEmail refuse (« aucune boîte connectée »), rien ne part par la boîte de Exemple", async () => {
    const b = banc();
    viderSortants();
    const r = await issue(() => enTantQue(b.B.utilisateurs.proprietaire, b.B.id, () => sendEmail({ to: "client@test.local", subject: "Essai", html: "<p>Bonjour</p>", envoi: { categorie: "CLIENT_TRANSACTION" } })));
    expect(r.ok).toBe(false);
    const parti = (await sortants()).filter((s) => s.etape === "bloque" && s.canal === "courriel");
    expect(parti).toEqual([]);
    viderSortants();
  });
});

describe("compteurs : chacun les siens", () => {
  beforeEach(remettreB);
  const CLES: CleCompteur[] = ["ia:appels", "courriels", "textos", "scraping:requetes"];

  it.each(CLES)("[ISO-PLAN-LIMITE-CPT] « %s » : A et Exemple consomment, le compteur de B ne bouge pas", async (cle) => {
    const b = banc();
    const avantB = await lireCompteur(b.B.id, cle);
    await reserver(cle, 1, b.A.id);
    await reserver(cle, 1, b.rose.id);
    expect(await lireCompteur(b.B.id, cle)).toBe(avantB);
    expect(await prismaPourOrg(prisma, b.rose.id).compteurUsage.count({ where: { cle } })).toBe(0);
    await prismaPourOrg(prisma, b.A.id).compteurUsage.deleteMany({ where: { cle } });
  });

  it.each(CLES)("[ISO-PLAN-LIMITE-CPT] « %s » : B consomme, les compteurs de A et de Exemple ne bougent pas", async (cle) => {
    const b = banc();
    const avantA = await lireCompteur(b.A.id, cle);
    const avantOperatrice = await lireCompteur(b.rose.id, cle);
    await reserver(cle, 1, b.B.id);
    expect(await lireCompteur(b.B.id, cle)).toBe(1);
    expect(await lireCompteur(b.A.id, cle)).toBe(avantA);
    expect(await lireCompteur(b.rose.id, cle)).toBe(avantOperatrice);
  });
});
