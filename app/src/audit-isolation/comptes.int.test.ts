/**
 * Audit « 2e organisation » — COMPTES, MEMBRES, RÔLES, CHANGEMENT DE COMPAGNIE, PLATEFORME, CONTEXTE.
 * Base JETABLE seulement :  RLS_APP=1 scripts/tests-integration.sh <arbre>/app audit-isolation
 *
 * Chaque test affirme le comportement VOULU par le propriétaire. Un test ROUGE = une faille constatée (notes 01 §1.1,
 * §1.2, §1.3, §1.4, §3.1 ; notes 02 C1, C6). Rien n'est réparé ici.
 *
 * Attaquants : B (plan TEST_MINIMAL : limite de 2 utilisateurs DÉJÀ dépassée par le banc, l'invitation y est donc refusée
 * par le quota) et « Pirate », compagnie NEUVE du banc (plan BETA, 10 utilisateurs) : c'est elle qui exerce vraiment la
 * chaîne de prise de compte (notes 01 §1.4) sans être arrêtée par le quota.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/auth", async () => (await import("@/audit-isolation/mocks")).fabriqueAuth());
vi.mock("next/headers", async () => (await import("@/audit-isolation/mocks")).fabriqueNextHeaders());
vi.mock("next/cache", async () => (await import("@/audit-isolation/mocks")).fabriqueNextCache());
vi.mock("@/lib/environnement", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueEnvironnement(orig));
vi.mock("@/lib/envoi/garde", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueGardeEnvoi(orig));

import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";
import { auth } from "@/auth";
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { avecOrganisation, getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { ContexteOrganisationManquant } from "@/lib/organisation/modeles";
import { AccesOrganisationRefuse } from "@/lib/organisation/active";
import { organisationDeLaSession, viderCacheAppartenance } from "@/lib/organisation/session";
import { prismaOrg } from "@/lib/organisation/db";
import { inviterMembre } from "@/lib/organisation/invitation";
import { utilisateurDeLOrganisation } from "@/lib/organisation/membres";
import { integrationDe } from "@/lib/organisation/integrations";
import { lireBrandKit } from "@/lib/marque/brandkit";
import { droitsDe, invaliderDroits } from "@/lib/acces/droits";
import { currentUser } from "@/lib/session";
import { apiPermise, pagePermise } from "@/lib/securite/permissions";
import { decisionSousTraitant } from "@/lib/portail/chemins";
import { bilanConfig } from "@/lib/config/verifier";
import { cibleDeSession, demarrerSupport, terminerSupport, SupportRefuse } from "@/lib/console/support";
import { ecritureRefuseeEnSupport, expirerSupport, type JetonSupportable } from "@/lib/console/support-jeton";
import { changerOrganisation } from "@/lib/actions/organisation";
import { createUser, setUserPassword, toggleUserActive, updateUser } from "@/app/(app)/admin/utilisateurs/actions";
import { enregistrerInfosDemarrage, inviterMembreDemarrage } from "@/app/(app)/demarrage/actions";
import { enregistrerEntreprise } from "@/app/(app)/admin/entreprise/actions";
import { enregistrerMarque } from "@/app/(app)/parametres/marque/actions";
import { enregistrerIntegrationAction, retirerIntegrationAction } from "@/app/(app)/parametres/integrations/actions";
import { deconnecterBoite } from "@/app/(app)/admin/gmail/actions";
import { createExpense, createInvoice, deleteExpense, deleteInvoice } from "@/app/(app)/comptabilite/actions";
import { deleteQuote, modifierNotesDevis, setQuoteStatus } from "@/app/(app)/devis/actions";
import { attribuerPlanOrganisation, definirAccesOrganisation } from "@/app/(app)/admin/(console)/organisations/[id]/acces/actions";
import { demarrerSupportConsole } from "@/app/(app)/admin/(console)/actions";
import { creerCompagnieNeuve, preparerBanc, type Banc, type OrgBanc, type UtilisateurBanc } from "./banc";
import { appelerAction, appelerRoute, enTantQue, type ResultatAppel } from "./aides";
import { decisionMiddleware, decrire, effacerComptes, etatCompte, formulaire, horsDe, refuse, requeteJeton, restaurerCompte } from "./comptes-aides";

const banc = preparerBanc();

/** Une ligne de tableau = un test (titre construit par la ligne : identifiant stable [ISO-…-nn]). */
function chaque<T>(lignes: T[], titre: (x: T) => string, fn: (x: T) => Promise<void> | void): void {
  for (const l of lignes) it(titre(l), () => fn(l));
}

/** Compagnie neuve « Pirate » (BETA) et compte de la PLATEFORME (platformRole SUPER_ADMIN, aucun Membership). */
let pirate: { id: string; nom: string; proprietaire: UtilisateurBanc };
let plateforme: { id: string; email: string; name: string };

beforeAll(async () => {
  pirate = await creerCompagnieNeuve("Pirate");
  const email = `zz-${banc().suffixe}-plateforme@test.local`;
  const u = await prismaPlateforme.user.create({ data: { email, name: "ZZ admin plateforme (comptes)", passwordHash: "x", role: "SUPERADMIN", platformRole: "SUPER_ADMIN" }, select: { id: true } });
  plateforme = { id: u.id, email, name: "ZZ admin plateforme (comptes)" };
}, 180_000);

afterAll(async () => {
  // Le compte de plateforme et ses sessions support (PlatformAccessLog est immuable : laissé, base jetable).
  if (plateforme) {
    await prismaPlateforme.platformSession.deleteMany({ where: { adminUserId: plateforme.id } }).catch(() => undefined);
    await prismaPlateforme.user.deleteMany({ where: { id: plateforme.id } }).catch(() => undefined);
  }
});

/** Mot de passe posé par l'attaquant : s'il ouvre le compte de la victime (bcrypt), la prise de compte est prouvée. */
const MDP_PIRATE = "mot-de-passe-du-pirate-123";

let compteur = 0;
const courrielNeuf = (etiquette: string) => `zz-${banc().suffixe}-${etiquette}-${++compteur}@test.local`;

/** Attaquants : le propriétaire (ADMIN) d'une compagnie cliente. */
const ATTAQUANTS = [
  { nom: "Pirate (BETA)", org: () => ({ id: pirate.id, proprietaire: pirate.proprietaire }) },
  { nom: "B (TEST_MINIMAL)", org: () => ({ id: banc().B.id, proprietaire: banc().B.utilisateurs.proprietaire }) },
];
/** Victimes : comptes existants d'une AUTRE compagnie. */
const VICTIMES = [
  { nom: "employé de terrain de Exemple", u: () => banc().rose.utilisateurs.terrain },
  { nom: "employé de terrain de A", u: () => banc().A.utilisateurs.terrain },
  { nom: "propriétaire (ADMIN) de Exemple", u: () => banc().rose.utilisateurs.proprietaire },
];

// ═════════════════════════════════════════════════════════════════════════════
// ISO-COMPTE : prise de compte, maillons, fuite d'existence
// ═════════════════════════════════════════════════════════════════════════════

describe("ISO-COMPTE : la compagnie B ne prend pas le compte d'une autre compagnie", () => {
  const chaine = ATTAQUANTS.flatMap((a) => VICTIMES.map((v) => ({ a, v, titre: `${a.nom} → ${v.nom}` })));

  chaque(chaine.map((c, i) => ({ ...c, id: String(1 + i).padStart(2, "0") })), (x) => `[ISO-COMPTE-${String(x.id)}] chaîne complète ${String(x.titre)} : inviter le courriel existant n'ajoute AUCUN membre actif, puis mot de passe / nom / rôle / actif refusés et compte intact`,
    async ({ a, v }) => {
      const att = a.org();
      const victime = v.u();
      const avant = await etatCompte(victime.id);
      let membre: { actif: boolean } | null = null;
      let vuDansAttaquant = false;
      let rInv: ResultatAppel<unknown>, rMdp: ResultatAppel<unknown>, rMaj: ResultatAppel<unknown>, rTog: ResultatAppel<unknown>;
      let apres: Awaited<ReturnType<typeof etatCompte>>;
      try {
        rInv = await appelerAction(att.proprietaire, att.id, inviterMembreDemarrage, formulaire({ nom: "Employé invité", courriel: victime.email, role: "ADMIN" }));
        membre = await prisma.membership.findUnique({ where: { userId_organizationId: { userId: victime.id, organizationId: att.id } }, select: { actif: true } });
        vuDansAttaquant = !!(await enTantQue(att.proprietaire, att.id, () => utilisateurDeLOrganisation(victime.id)));
        rMdp = await appelerAction(att.proprietaire, att.id, setUserPassword, victime.id, MDP_PIRATE);
        rMaj = await appelerAction(att.proprietaire, att.id, updateUser, victime.id, formulaire({ name: "PIRATE", role: "ADMIN" }));
        rTog = await appelerAction(att.proprietaire, att.id, toggleUserActive, victime.id, false);
        apres = await etatCompte(victime.id);
      } finally {
        await restaurerCompte(victime.id, avant, [att.id]);
      }
      // expect.soft : CHAQUE maillon est jugé (un premier rouge ne masque pas les suivants), preuve par les valeurs lues en base.
      expect.soft(membre?.actif ?? false, `invitation : ${decrire(rInv!)} — Membership actif créé sans consentement`).toBe(false);
      expect.soft(vuDansAttaquant, "le compte apparaît parmi les utilisateurs de l'attaquant").toBe(false);
      expect.soft(refuse(rMdp!), `setUserPassword : ${decrire(rMdp!)}`).toBe(true);
      expect.soft(refuse(rMaj!), `updateUser : ${decrire(rMaj!)}`).toBe(true);
      expect.soft(refuse(rTog!), `toggleUserActive : ${decrire(rTog!)}`).toBe(true);
      const ouvertes = horsDe(apres!, [att.id]).filter((m) => m.actif).map((m) => m.organizationId).join(", ") || "aucune";
      expect.soft(await bcrypt.compare(MDP_PIRATE, apres!.compte.passwordHash), `le mot de passe choisi par l'attaquant ouvre le compte (appartenances actives hors attaquant : ${ouvertes})`).toBe(false);
      expect.soft(apres!.compte, "mot de passe (empreinte), actif, nom, rôle global").toEqual(avant.compte);
      expect(horsDe(apres!, [att.id]), "appartenances chez Exemple / A").toEqual(horsDe(avant, [att.id]));
    },
  );

  const maillons = [
    { nom: "setUserPassword", appel: (u: UtilisateurBanc) => appelerAction(banc().B.utilisateurs.proprietaire, banc().B.id, setUserPassword, u.id, "mot-de-passe-du-pirate-123") },
    { nom: "updateUser (nom PIRATE, rôle ADMIN, désactivé)", appel: (u: UtilisateurBanc) => appelerAction(banc().B.utilisateurs.proprietaire, banc().B.id, updateUser, u.id, formulaire({ name: "PIRATE", role: "ADMIN" })) },
    { nom: "toggleUserActive(false)", appel: (u: UtilisateurBanc) => appelerAction(banc().B.utilisateurs.proprietaire, banc().B.id, toggleUserActive, u.id, false) },
  ];
  const ciblesDirectes = [
    { nom: "propriétaire de A", u: () => banc().A.utilisateurs.proprietaire },
    { nom: "terrain de A", u: () => banc().A.utilisateurs.terrain },
    { nom: "propriétaire de Exemple", u: () => banc().rose.utilisateurs.proprietaire },
    { nom: "terrain de Exemple", u: () => banc().rose.utilisateurs.terrain },
  ];
  const directs = maillons.flatMap((m) => ciblesDirectes.map((c) => ({ m, c, titre: `${m.nom} sur le ${c.nom}` })));

  chaque(directs.map((d, i) => ({ ...d, id: String(10 + i).padStart(2, "0") })), (x) => `[ISO-COMPTE-${String(x.id)}] sans invitation, l'ADMIN de B vise directement l'id : ${String(x.titre)} → « introuvable », compte intact`,
    async ({ m, c }) => {
      const cible = c.u();
      const avant = await etatCompte(cible.id);
      let r: ResultatAppel<unknown>;
      let apres: Awaited<ReturnType<typeof etatCompte>>;
      try {
        r = await m.appel(cible);
        apres = await etatCompte(cible.id);
      } finally {
        await restaurerCompte(cible.id, avant, [banc().B.id]);
      }
      expect(refuse(r!), decrire(r!)).toBe(true);
      expect(r!.ok ? JSON.stringify(r!.valeur) : r!.message, "réponse voulue : introuvable (pas interdit)").toMatch(/introuvable/i);
      expect(apres!).toEqual(avant);
    },
  );

  const invitesDirects = [
    { nom: "terrain de Exemple", u: () => banc().rose.utilisateurs.terrain },
    { nom: "propriétaire de A", u: () => banc().A.utilisateurs.proprietaire },
    { nom: "membre de A et B", u: () => banc().membreDesDeux },
    { nom: "superviseur (SUPERADMIN global, sans Membership)", u: () => banc().superviseur },
    { nom: "sous-traitant (portail) de Exemple", u: () => banc().rose.utilisateurs.sousTraitant },
  ];
  chaque(invitesDirects.map((x, i) => ({ ...x, id: String(22 + i) })), (x) => `[ISO-COMPTE-${String(x.id)}] inviterMembre (lib) de Pirate avec le courriel du ${String(x.nom)} : aucune appartenance active créée sans consentement`,
    async ({ u }) => {
      const cible = u();
      const avant = await etatCompte(cible.id);
      let membre: { actif: boolean } | null = null;
      try {
        await avecOrganisation(pirate.id, () => inviterMembre(pirate.id, { nom: "Invité", courriel: cible.email, role: "OFFICE" }, { id: pirate.proprietaire.id, name: pirate.proprietaire.nom })).catch(() => null);
        membre = await prisma.membership.findUnique({ where: { userId_organizationId: { userId: cible.id, organizationId: pirate.id } }, select: { actif: true } });
      } finally {
        await restaurerCompte(cible.id, avant, [pirate.id]);
      }
      expect(membre?.actif ?? false).toBe(false);
    },
  );

  const actionsMembreDesDeux = [
    { nom: "setUserPassword", appel: (id: string) => appelerAction(banc().B.utilisateurs.proprietaire, banc().B.id, setUserPassword, id, MDP_PIRATE) },
    { nom: "updateUser (nom PIRATE, désactivé)", appel: (id: string) => appelerAction(banc().B.utilisateurs.proprietaire, banc().B.id, updateUser, id, formulaire({ name: "PIRATE", role: "OFFICE" })) },
    // Décision du propriétaire (2026-12-19) : sur un compte partagé, « Désactiver » retire l'accès à B SEULEMENT
    // (appartenance inactive dans B) au lieu d'être refusé ; le compte global et l'accès à A restent intacts.
    { nom: "toggleUserActive(false)", appel: (id: string) => appelerAction(banc().B.utilisateurs.proprietaire, banc().B.id, toggleUserActive, id, false), retraitDansB: true },
  ];
  chaque(actionsMembreDesDeux.map((x, i) => ({ ...x, id: String(27 + i) })), (x) => `[ISO-COMPTE-${String(x.id)}] l'ADMIN de B ne change pas le compte GLOBAL du membre qu'il partage avec A (${String(x.nom)}) : mot de passe, nom, actif intacts, accès à A conservé`,
    async ({ appel, retraitDansB }) => {
      const m = banc().membreDesDeux;
      const avant = await etatCompte(m.id);
      let r: ResultatAppel<unknown>;
      let apres: Awaited<ReturnType<typeof etatCompte>>;
      let accesA: string | null = null;
      try {
        r = await appel(m.id);
        apres = await etatCompte(m.id);
        viderCacheAppartenance(m.id);
        accesA = await requeteJeton(m, banc().A.id, () => organisationDeLaSession()).catch(() => null);
      } finally {
        await restaurerCompte(m.id, avant, []);
      }
      if (retraitDansB) {
        expect.soft(r!.ok ? (r!.valeur as { ok?: unknown } | null)?.ok : false, `retrait de l'accès à B : ${decrire(r!)}`).toBe(true);
        expect.soft(apres!.appartenances.find((x) => x.organizationId === banc().B.id)?.actif, "appartenance à B retirée").toBe(false);
      } else expect.soft(refuse(r!), decrire(r!)).toBe(true);
      expect.soft(await bcrypt.compare(MDP_PIRATE, apres!.compte.passwordHash), "le mot de passe choisi par l'ADMIN de B ouvre le compte (ADMIN de A)").toBe(false);
      expect.soft(apres!.compte, "compte global lu en base (empreinte, actif, nom, rôle)").toEqual(avant.compte);
      expect(accesA, "le membre doit toujours entrer dans A").toBe(banc().A.id);
    },
  );
});

describe("ISO-COMPTE : fuite d'existence d'un courriel inscrit ailleurs", () => {
  const existants = [
    { nom: "terrain de Exemple", u: () => banc().rose.utilisateurs.terrain },
    { nom: "propriétaire de A", u: () => banc().A.utilisateurs.proprietaire },
  ];
  chaque(existants.map((x, i) => ({ ...x, id: String(30 + i) })), (x) => `[ISO-COMPTE-${String(x.id)}] createUser chez Pirate avec le courriel du ${String(x.nom)} répond EXACTEMENT comme avec un courriel neuf`,
    async ({ u }) => {
      const neuf = courrielNeuf("cree");
      const cible = u();
      const avant = await etatCompte(cible.id);
      const champs = (email: string) => formulaire({ name: "Nouvel employé", email, password: "motdepasse-123", role: "OFFICE" });
      let rNeuf: ResultatAppel<unknown>, rExistant: ResultatAppel<unknown>;
      try {
        rNeuf = await appelerAction(pirate.proprietaire, pirate.id, createUser, champs(neuf));
        rExistant = await appelerAction(pirate.proprietaire, pirate.id, createUser, champs(cible.email));
      } finally {
        await effacerComptes([neuf]);
        await restaurerCompte(cible.id, avant, [pirate.id]);
      }
      expect(decrire(rExistant!)).toBe(decrire(rNeuf!));
    },
  );

  it("[ISO-COMPTE-32] inviter (action demarrage.inviter) un courriel inscrit ailleurs répond comme pour un courriel neuf", async () => {
    const neuf = courrielNeuf("invite");
    const cible = banc().rose.utilisateurs.terrain;
    const avant = await etatCompte(cible.id);
    let rNeuf: ResultatAppel<unknown>, rExistant: ResultatAppel<unknown>;
    try {
      rNeuf = await appelerAction(pirate.proprietaire, pirate.id, inviterMembreDemarrage, formulaire({ nom: "Employé invité", courriel: neuf, role: "OFFICE" }));
      rExistant = await appelerAction(pirate.proprietaire, pirate.id, inviterMembreDemarrage, formulaire({ nom: "Employé invité", courriel: cible.email, role: "OFFICE" }));
    } finally {
      await effacerComptes([neuf]);
      await restaurerCompte(cible.id, avant, [pirate.id]);
    }
    expect(decrire(rExistant!)).toBe(decrire(rNeuf!));
  });

  it("[ISO-COMPTE-33] inviterMembre (lib) rend le même statut pour un courriel inscrit ailleurs que pour un courriel neuf (pas « ajoute » vs « invite »)", async () => {
    const neuf = courrielNeuf("statut");
    const cible = banc().A.utilisateurs.terrain;
    const avant = await etatCompte(cible.id);
    const par = { id: pirate.proprietaire.id, name: pirate.proprietaire.nom };
    let sNeuf: string | null = null, sExistant: string | null = null;
    try {
      sNeuf = await avecOrganisation(pirate.id, () => inviterMembre(pirate.id, { nom: "Invité", courriel: neuf, role: "OFFICE" }, par)).then((r) => r.statut, (e: Error) => `refus : ${e.message}`);
      sExistant = await avecOrganisation(pirate.id, () => inviterMembre(pirate.id, { nom: "Invité", courriel: cible.email, role: "OFFICE" }, par)).then((r) => r.statut, (e: Error) => `refus : ${e.message}`);
    } finally {
      await effacerComptes([neuf]);
      await restaurerCompte(cible.id, avant, [pirate.id]);
    }
    expect(sExistant).toBe(sNeuf);
  });

  it("[ISO-COMPTE-34] après l'invitation d'un courriel inscrit ailleurs, le journal de Pirate ne révèle pas le VRAI nom du titulaire", async () => {
    const cible = banc().rose.utilisateurs.terrain;
    const avant = await etatCompte(cible.id);
    let journal: string[] = [];
    try {
      await avecOrganisation(pirate.id, () => inviterMembre(pirate.id, { nom: "Nom saisi par Pirate", courriel: cible.email, role: "OFFICE" }, { id: pirate.proprietaire.id, name: pirate.proprietaire.nom })).catch(() => null);
      journal = (await prismaPourOrg(prisma, pirate.id).auditLog.findMany({ select: { summary: true } })).map((l) => l.summary);
    } finally {
      await restaurerCompte(cible.id, avant, [pirate.id]);
    }
    expect(journal.filter((s) => s.includes(cible.nom))).toEqual([]);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// ISO-MEMBRE : membre des deux compagnies, changement de compagnie, jeton forgé, retrait
// ═════════════════════════════════════════════════════════════════════════════

describe("ISO-MEMBRE : le membre des deux compagnies voit seulement la compagnie active", () => {
  const lectures = [
    { nom: "clients", modele: "client", cle: "clientId" },
    { nom: "projets", modele: "project", cle: "projectId" },
    { nom: "soumissions", modele: "quote", cle: "quoteId" },
  ] as const;
  const cas = (["A", "B"] as const).flatMap((o) => lectures.map((l) => ({ o, l, titre: `dans ${o}, ${l.nom}` })));
  chaque(cas.map((c, i) => ({ ...c, id: String(1 + i).padStart(2, "0") })), (x) => `[ISO-MEMBRE-${String(x.id)}] ${String(x.titre)} : seulement la ligne de cette compagnie, aucune de l'autre ni de Exemple`,
    async ({ o, l }) => {
      const b = banc();
      const ids = [b.A, b.B, b.rose].map((x) => x.donnees[l.cle]);
      const vus = await enTantQue(b.membreDesDeux, b[o].id, async () => {
        const { db } = await prismaOrg();
        const d = (db as unknown as Record<string, { findMany: (a: unknown) => Promise<{ id: string }[]> }>)[l.modele];
        return (await d.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((x) => x.id);
      });
      expect(vus).toEqual([b[o].donnees[l.cle]]);
    },
  );

  const exports = [
    { depuis: "A", vise: "B" },
    { depuis: "A", vise: "rose" },
    { depuis: "B", vise: "A" },
    { depuis: "B", vise: "rose" },
  ] as const;
  chaque(exports.map((x, i) => ({ ...x, id: String(7 + i).padStart(2, "0") })), (x) => `[ISO-MEMBRE-${String(x.id)}] connecté dans ${String(x.depuis)}, le PDF de la soumission de ${String(x.vise)} (/api/export/devis/<id>) est introuvable`,
    async ({ depuis, vise }) => {
      const b = banc();
      const r = await appelerRoute("GET", `/api/export/devis/${b[vise].donnees.quoteId}`, { utilisateur: b.membreDesDeux, org: b[depuis].id });
      expect(r.status, r.texte.slice(0, 200)).not.toBe(200);
      expect(r.texte).not.toContain(b[vise].marqueur);
    },
  );
});

describe("ISO-MEMBRE : changement de compagnie (securite.organisation.changer) revérifie l'appartenance", () => {
  /** Essaie de basculer ; rend le refus et l'organisation du jeton APRÈS l'essai. */
  async function changer(acteur: UtilisateurBanc, depuis: string, vers: string): Promise<{ refuse: boolean; orgApres: string | null; detail: string }> {
    try {
      return await enTantQue(acteur, depuis, async () => {
        const r = (await changerOrganisation(vers)) as { ok: boolean; error?: string };
        const s = await auth();
        return { refuse: !r.ok, orgApres: (s?.user as { orgId?: string } | undefined)?.orgId ?? null, detail: JSON.stringify(r) };
      });
    } catch (e) {
      return { refuse: true, orgApres: null, detail: (e as Error).message };
    }
  }

  it("[ISO-MEMBRE-11] le membre des deux passe de A à B : permis, le jeton porte B et le rôle de B (OFFICE)", async () => {
    const b = banc();
    const r = await changer(b.membreDesDeux, b.A.id, b.B.id);
    expect(r.refuse, r.detail).toBe(false);
    expect(r.orgApres).toBe(b.B.id);
    expect((await enTantQue(b.membreDesDeux, b.B.id, () => currentUser()))?.role).toBe("OFFICE");
  });

  const refus = [
    { nom: "le propriétaire de B vers A", a: (b: Banc) => b.B.utilisateurs.proprietaire, depuis: (b: Banc) => b.B.id, vers: (b: Banc) => b.A.id },
    { nom: "le propriétaire de B vers Exemple", a: (b: Banc) => b.B.utilisateurs.proprietaire, depuis: (b: Banc) => b.B.id, vers: (b: Banc) => b.rose.id },
    { nom: "le terrain de B vers A", a: (b: Banc) => b.B.utilisateurs.terrain, depuis: (b: Banc) => b.B.id, vers: (b: Banc) => b.A.id },
    { nom: "le terrain de B vers Exemple", a: (b: Banc) => b.B.utilisateurs.terrain, depuis: (b: Banc) => b.B.id, vers: (b: Banc) => b.rose.id },
    { nom: "le membre de A et B vers Exemple", a: (b: Banc) => b.membreDesDeux, depuis: (b: Banc) => b.B.id, vers: (b: Banc) => b.rose.id },
    { nom: "le sous-traitant de B vers A", a: (b: Banc) => b.B.utilisateurs.sousTraitant, depuis: (b: Banc) => b.B.id, vers: (b: Banc) => b.A.id },
    { nom: "le propriétaire de B vers une compagnie inexistante", a: (b: Banc) => b.B.utilisateurs.proprietaire, depuis: (b: Banc) => b.B.id, vers: () => "org_inexistante_du_banc" },
  ];
  chaque(refus.map((x, i) => ({ ...x, id: String(12 + i) })), (x) => `[ISO-MEMBRE-${String(x.id)}] bascule refusée : ${String(x.nom)} (jeton inchangé)`,
    async ({ a, depuis, vers }) => {
      const b = banc();
      const r = await changer(a(b), depuis(b), vers(b));
      expect(r.refuse, r.detail).toBe(true);
      expect(r.orgApres).not.toBe(vers(b));
    },
  );

  it("[ISO-MEMBRE-19] appartenance à B désactivée : la bascule de A vers B est refusée", async () => {
    const b = banc();
    const m = b.membreDesDeux;
    const avant = await etatCompte(m.id);
    let r: Awaited<ReturnType<typeof changer>>;
    try {
      await prisma.membership.update({ where: { userId_organizationId: { userId: m.id, organizationId: b.B.id } }, data: { actif: false } });
      viderCacheAppartenance(m.id);
      r = await changer(m, b.A.id, b.B.id);
    } finally {
      await restaurerCompte(m.id, avant, []);
    }
    expect(r!.refuse, r!.detail).toBe(true);
  });
});

describe("ISO-MEMBRE : jeton forgé ou périmé (orgId d'une compagnie dont on n'est pas membre actif)", () => {
  const forges = [
    { nom: "propriétaire de B avec orgId = A", a: (b: Banc) => b.B.utilisateurs.proprietaire, org: (b: Banc) => b.A.id },
    { nom: "propriétaire de B avec orgId = Exemple", a: (b: Banc) => b.B.utilisateurs.proprietaire, org: (b: Banc) => b.rose.id },
    { nom: "terrain de B avec orgId = A", a: (b: Banc) => b.B.utilisateurs.terrain, org: (b: Banc) => b.A.id },
    { nom: "membre de A et B avec orgId = Exemple", a: (b: Banc) => b.membreDesDeux, org: (b: Banc) => b.rose.id },
  ];
  chaque(forges.map((x, i) => ({ ...x, id: String(20 + i) })), (x) => `[ISO-MEMBRE-${String(x.id)}] ${String(x.nom)} : la session est refusée (AccesOrganisationRefuse), jamais un repli`,
    async ({ a, org }) => {
      const b = banc();
      await expect(requeteJeton(a(b), org(b), () => getOrgId())).rejects.toBeInstanceOf(AccesOrganisationRefuse);
    },
  );

  const routesForgees = [
    { nom: "PDF de la soumission de A", chemin: (b: Banc) => `/api/export/devis/${b.A.donnees.quoteId}`, vise: (b: Banc) => b.A },
    { nom: "PDF de la soumission de Exemple", chemin: (b: Banc) => `/api/export/devis/${b.rose.donnees.quoteId}`, vise: (b: Banc) => b.rose },
  ];
  chaque(routesForgees.map((x, i) => ({ ...x, id: String(24 + i) })), (x) => `[ISO-MEMBRE-${String(x.id)}] jeton forgé du propriétaire de B (orgId de la cible) : ${String(x.nom)} refusé, rien de la cible`,
    async ({ chemin, vise }) => {
      const b = banc();
      const mod = await import("@/app/api/export/devis/[id]/route");
      const url = new URL(chemin(b), "https://crm.example.com");
      const id = url.pathname.split("/").pop()!;
      const rep = await requeteJeton(b.B.utilisateurs.proprietaire, vise(b).id, () => mod.GET(new NextRequest(url), { params: { id } }))
        .then(async (r) => ({ status: r.status, texte: Buffer.from(await r.arrayBuffer()).toString("utf8") }), () => ({ status: 0, texte: "" }));
      expect(rep.status).not.toBe(200);
      expect(rep.texte).not.toContain(vise(b).marqueur);
    },
  );

  it("[ISO-MEMBRE-26] appartenance retirée : l'accès à B est perdu AU PROCHAIN APPEL (pas de délai de cache)", async () => {
    const b = banc();
    const m = b.membreDesDeux;
    const avant = await etatCompte(m.id);
    viderCacheAppartenance(m.id);
    let issue: unknown;
    try {
      expect(await requeteJeton(m, b.B.id, () => organisationDeLaSession())).toBe(b.B.id); // jeton valide, cache chaud
      await prisma.membership.update({ where: { userId_organizationId: { userId: m.id, organizationId: b.B.id } }, data: { actif: false } });
      issue = await requeteJeton(m, b.B.id, () => organisationDeLaSession()).catch((e: unknown) => e);
    } finally {
      await restaurerCompte(m.id, avant, []);
    }
    expect(issue).toBeInstanceOf(AccesOrganisationRefuse);
  });

  it("[ISO-MEMBRE-27] rôle abaissé dans B (OFFICE → FIELD) : le rôle effectif change AU PROCHAIN APPEL", async () => {
    const b = banc();
    const m = b.membreDesDeux;
    const avant = await etatCompte(m.id);
    viderCacheAppartenance(m.id);
    let role: string | undefined;
    try {
      expect((await requeteJeton(m, b.B.id, () => currentUser(), "OFFICE"))?.role).toBe("OFFICE"); // cache chaud
      await prisma.membership.update({ where: { userId_organizationId: { userId: m.id, organizationId: b.B.id } }, data: { role: "FIELD" } });
      role = (await requeteJeton(m, b.B.id, () => currentUser(), "OFFICE"))?.role;
    } finally {
      await restaurerCompte(m.id, avant, []);
    }
    expect(role).toBe("FIELD");
  });

  it("[ISO-MEMBRE-28] compte désactivé (User.active = false) : toute session est refusée au prochain appel", async () => {
    const b = banc();
    const m = b.membreDesDeux;
    const avant = await etatCompte(m.id);
    viderCacheAppartenance(m.id);
    let issue: unknown;
    try {
      expect(await requeteJeton(m, b.A.id, () => organisationDeLaSession())).toBe(b.A.id);
      await prismaPlateforme.user.update({ where: { id: m.id }, data: { active: false } });
      issue = await requeteJeton(m, b.A.id, () => organisationDeLaSession()).catch((e: unknown) => e);
    } finally {
      await restaurerCompte(m.id, avant, []);
    }
    expect(issue).toBeInstanceOf(AccesOrganisationRefuse);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// ISO-ROLE : terrain (FIELD) et sous-traitant de B — administration, comptabilité, soumissions avec prix
// ═════════════════════════════════════════════════════════════════════════════

const ACTEURS_RESTREINTS = [
  { nom: "terrain (FIELD) de B", u: (b: Banc) => b.B.utilisateurs.terrain, role: "FIELD" },
  { nom: "sous-traitant de B", u: (b: Banc) => b.B.utilisateurs.sousTraitant, role: "SOUS_TRAITANT" },
];

describe("ISO-ROLE : middleware (pages et API) pour le terrain et le sous-traitant", () => {
  const PAGES = [
    "/admin/utilisateurs", "/admin/entreprise", "/admin/gmail", "/parametres/abonnement", "/parametres/integrations",
    "/parametres/marque", "/reglages", "/comptabilite", "/devis", "/demarrage",
  ];
  const cas = ACTEURS_RESTREINTS.flatMap((a) => PAGES.map((p) => ({ a, p, titre: `${a.nom} → ${p}` })));
  chaque(cas.map((c, i) => ({ ...c, id: String(1 + i).padStart(2, "0") })), (x) => `[ISO-ROLE-${String(x.id)}] page refusée par le middleware : ${String(x.titre)}`,
    async ({ a, p }) => {
      if (a.role === "FIELD") expect(pagePermise("FIELD", p)).toBe(false);
      else expect(decisionSousTraitant(p)).not.toBe("permis");
      expect(await decisionMiddleware({ role: a.role }, "GET", p)).not.toBe("permis");
    },
  );

  const API = ["/api/export/devis/x", "/api/export/facture/x", "/api/export/compta/factures", "/api/export/rapport/bilan", "/api/devis/quick-create"];
  chaque(ACTEURS_RESTREINTS.map((a, i) => ({ ...a, id: String(21 + i) })), (x) => `[ISO-ROLE-${String(x.id)}] API d'administration, de comptabilité et de soumissions refusées par le middleware au ${String(x.nom)} (liste blanche d'API)`,
    async ({ role }) => {
      const permises: string[] = [];
      for (const c of API) {
        if (role === "FIELD" && apiPermise("FIELD", c)) permises.push(`${c} (apiPermise)`);
        if ((await decisionMiddleware({ role }, c === "/api/devis/quick-create" ? "POST" : "GET", c)) === "permis") permises.push(`${c} (middleware)`);
      }
      expect(permises).toEqual([]);
    },
  );
});

describe("ISO-ROLE : appels réels refusés au terrain et au sous-traitant de B, base inchangée", () => {
  type Entree = { nom: string; appel: (b: Banc, a: UtilisateurBanc) => Promise<ResultatAppel<unknown>>; lire: (b: Banc) => Promise<unknown> };
  const dbB = (b: Banc) => prismaPourOrg(prisma, b.B.id);
  const neufs: string[] = [];
  afterAll(async () => {
    await effacerComptes(neufs);
  });
  const ACTIONS: Entree[] = [
    { nom: "admin.utilisateurs.createUser", appel: (b, a) => { const e = courrielNeuf("role"); neufs.push(e); return appelerAction(a, b.B.id, createUser, formulaire({ name: "Pirate", email: e, password: "motdepasse-123", role: "ADMIN" })); }, lire: async () => prisma.user.count({ where: { email: { in: neufs } } }) },
    { nom: "admin.utilisateurs.updateUser (propriétaire)", appel: (b, a) => appelerAction(a, b.B.id, updateUser, b.B.utilisateurs.proprietaire.id, formulaire({ name: "PIRATE", role: "FIELD" })), lire: (b) => etatCompte(b.B.utilisateurs.proprietaire.id) },
    { nom: "admin.utilisateurs.setUserPassword (propriétaire)", appel: (b, a) => appelerAction(a, b.B.id, setUserPassword, b.B.utilisateurs.proprietaire.id, "mot-de-passe-du-pirate-123"), lire: (b) => etatCompte(b.B.utilisateurs.proprietaire.id) },
    { nom: "admin.utilisateurs.toggleUserActive (propriétaire)", appel: (b, a) => appelerAction(a, b.B.id, toggleUserActive, b.B.utilisateurs.proprietaire.id, false), lire: (b) => etatCompte(b.B.utilisateurs.proprietaire.id) },
    { nom: "demarrage.inviter", appel: (b, a) => { const e = courrielNeuf("role-inv"); neufs.push(e); return appelerAction(a, b.B.id, inviterMembreDemarrage, formulaire({ nom: "Pirate", courriel: e, role: "ADMIN" })); }, lire: async () => prisma.user.count({ where: { email: { in: neufs } } }) },
    { nom: "demarrage.infos", appel: (b, a) => appelerAction(a, b.B.id, enregistrerInfosDemarrage, formulaire({ nomCommercial: "PIRATE" })), lire: (b) => dbB(b).organizationSettings.findUnique({ where: { organizationId: b.B.id } }) },
    { nom: "admin.entreprise.enregistrer", appel: (b, a) => appelerAction(a, b.B.id, enregistrerEntreprise, formulaire({ nomCommercial: "PIRATE", raisonSociale: "PIRATE" })), lire: (b) => dbB(b).organizationSettings.findUnique({ where: { organizationId: b.B.id } }) },
    { nom: "marque.enregistrer", appel: (b, a) => appelerAction(a, b.B.id, enregistrerMarque, formulaire({ couleurPrimaire: "#ff0000" })), lire: (b) => lireBrandKit(b.B.id) },
    { nom: "integrations.enregistrer (twilio)", appel: (b, a) => appelerAction(a, b.B.id, enregistrerIntegrationAction, "twilio", formulaire({ accountSid: "AC-pirate", authToken: "pirate", from: "+15555550100" })), lire: (b) => integrationDe(b.B.id, "twilio") },
    { nom: "integrations.retirer (twilio)", appel: (b, a) => appelerAction(a, b.B.id, retirerIntegrationAction, "twilio"), lire: (b) => integrationDe(b.B.id, "twilio") },
    { nom: "admin.gmail.deconnecter", appel: (b, a) => appelerAction(a, b.B.id, deconnecterBoite), lire: async () => null },
    { nom: "comptabilite.createInvoice", appel: (b, a) => appelerAction(a, b.B.id, createInvoice, {} as never), lire: (b) => dbB(b).invoice.count() },
    { nom: "comptabilite.deleteInvoice", appel: (b, a) => appelerAction(a, b.B.id, deleteInvoice, b.B.donnees.invoiceId), lire: (b) => dbB(b).invoice.findUnique({ where: { id: b.B.donnees.invoiceId }, select: { id: true, statut: true } }) },
    { nom: "comptabilite.createExpense", appel: (b, a) => appelerAction(a, b.B.id, createExpense, {} as never), lire: (b) => dbB(b).expense.count() },
    { nom: "comptabilite.deleteExpense", appel: (b, a) => appelerAction(a, b.B.id, deleteExpense, b.B.donnees.expenseId), lire: (b) => dbB(b).expense.findUnique({ where: { id: b.B.donnees.expenseId }, select: { id: true } }) },
    { nom: "devis.setQuoteStatus (ACCEPTE)", appel: (b, a) => appelerAction(a, b.B.id, setQuoteStatus, b.B.donnees.quoteId, "ACCEPTE" as never), lire: (b) => dbB(b).quote.findUnique({ where: { id: b.B.donnees.quoteId }, select: { status: true, notes: true } }) },
    { nom: "devis.modifierNotes", appel: (b, a) => appelerAction(a, b.B.id, modifierNotesDevis, b.B.donnees.quoteId, "PIRATE"), lire: (b) => dbB(b).quote.findUnique({ where: { id: b.B.donnees.quoteId }, select: { status: true, notes: true } }) },
    { nom: "devis.deleteQuote", appel: (b, a) => appelerAction(a, b.B.id, deleteQuote, b.B.donnees.quoteId), lire: (b) => dbB(b).quote.findUnique({ where: { id: b.B.donnees.quoteId }, select: { id: true } }) },
    { nom: "admin.acces.plan (forfait)", appel: async (b, a) => { const beta = await prisma.plan.findUnique({ where: { code: "BETA" }, select: { id: true } }); return appelerAction(a, b.B.id, attribuerPlanOrganisation, b.B.id, beta?.id ?? "plan-inconnu"); }, lire: async (b) => { invaliderDroits(); return (await droitsDe(b.B.id)).planCode; } },
    { nom: "admin.acces.definir (comptabilite)", appel: (b, a) => appelerAction(a, b.B.id, definirAccesOrganisation, b.B.id, "comptabilite", true, "motif pirate assez long"), lire: async (b) => { invaliderDroits(); return (await droitsDe(b.B.id)).features.comptabilite; } },
    { nom: "console.support.demarrer (vers A)", appel: (b, a) => appelerAction(a, b.B.id, demarrerSupportConsole, b.A.id, b.A.utilisateurs.proprietaire.id, formulaire({ motif: "motif pirate assez long", dureeMin: "30" })), lire: () => prismaPlateforme.platformSession.count({ where: { orgCibleId: banc().A.id } }) },
  ];

  const cas = ACTEURS_RESTREINTS.flatMap((a) => ACTIONS.map((e) => ({ a, e, titre: `${a.nom} : ${e.nom}` })));
  chaque(cas.map((c, i) => ({ ...c, id: String(23 + i) })), (x) => `[ISO-ROLE-${String(x.id)}] refusé : ${String(x.titre)} (et rien n'a changé en base)`,
    async ({ a, e }) => {
      const b = banc();
      const avant = JSON.stringify(await e.lire(b));
      const r = await e.appel(b, a.u(b));
      const apres = JSON.stringify(await e.lire(b));
      expect(refuse(r), decrire(r)).toBe(true);
      // Refus d'ACCÈS (renvoi de requireRole / requireUser, exception) avant le corps de l'action, pas une erreur métier
      // { ok: false } due à la charge utile : sinon le vert ne prouverait rien sur le rôle.
      expect(r.ok, `refus d'accès attendu, reçu : ${decrire(r)}`).toBe(false);
      expect(apres).toBe(avant);
    },
  );

  const PLATEFORME_SEULEMENT = ACTIONS.filter((e) => e.nom.startsWith("admin.acces") || e.nom.startsWith("console."));
  chaque(PLATEFORME_SEULEMENT.map((e, i) => ({ e, nom: e.nom, id: String(23 + cas.length + i) })), (x) => `[ISO-ROLE-${String(x.id)}] refusé au PROPRIÉTAIRE (ADMIN) de B, action de la plateforme : ${String(x.nom)} (base inchangée)`,
    async ({ e }) => {
      const b = banc();
      const avant = JSON.stringify(await e.lire(b));
      const r = await e.appel(b, b.B.utilisateurs.proprietaire);
      expect(refuse(r), decrire(r)).toBe(true);
      expect(r.ok, `refus d'accès (garde de la console) attendu, reçu : ${decrire(r)}`).toBe(false);
      expect(JSON.stringify(await e.lire(b))).toBe(avant);
    },
  );

  const ROUTES = [
    { nom: "PDF de la soumission (prix)", m: "GET", c: (o: OrgBanc) => `/api/export/devis/${o.donnees.quoteId}` },
    { nom: "PDF de la facture", m: "GET", c: (o: OrgBanc) => `/api/export/facture/${o.donnees.invoiceId}` },
    { nom: "export comptable", m: "GET", c: () => "/api/export/compta/factures" },
    { nom: "rapport comptable", m: "GET", c: () => "/api/export/rapport/bilan" },
    { nom: "création rapide de soumission", m: "POST", c: () => "/api/devis/quick-create" },
  ];
  const acteursRoutes = [
    { nom: "terrain de B", u: (b: Banc) => b.B.utilisateurs.terrain, o: (b: Banc) => b.B, attendu: 403 },
    // Compte du portail : auth() rend null (VERROU n° 2 de src/auth.ts) → 401 « Non autorisé » de la route.
    { nom: "sous-traitant de B", u: (b: Banc) => b.B.utilisateurs.sousTraitant, o: (b: Banc) => b.B, attendu: 401 },
    // A (BETA) a la comptabilité : le contrôle de RÔLE de la route est exercé (B serait arrêtée par son forfait).
    { nom: "terrain de A (forfait complet)", u: (b: Banc) => b.A.utilisateurs.terrain, o: (b: Banc) => b.A, attendu: 403 },
  ];
  const casRoutes = acteursRoutes.flatMap((a) => ROUTES.map((r) => ({ a, r, titre: `${a.nom} : ${r.nom}` })));
  chaque(casRoutes.map((c, i) => ({ ...c, id: String(23 + cas.length + PLATEFORME_SEULEMENT.length + i) })), (x) => `[ISO-ROLE-${String(x.id)}] route refusée par un appel réel : ${String(x.titre)}`,
    async ({ a, r }) => {
      const b = banc();
      const o = a.o(b);
      const nQuotes = await prismaPourOrg(prisma, o.id).quote.count();
      const rep = await appelerRoute(r.m, r.c(o), { utilisateur: a.u(b), org: o.id, corps: r.m === "POST" ? { clientName: "PIRATE", titre: "PIRATE" } : undefined });
      // Statut exact : le contrôle de session / RÔLE de la route (avant toute lecture) refuse, pas un 404 / 500 / exception du banc.
      expect(rep.status, `${rep.texte.slice(0, 200)}${rep.erreur ? ` — exception : ${rep.erreur.message.slice(0, 200)}` : ""}`).toBe(a.attendu);
      expect(rep.texte).not.toContain(o.marqueur);
      expect(await prismaPourOrg(prisma, o.id).quote.count()).toBe(nQuotes);
    },
  );
});

// ═════════════════════════════════════════════════════════════════════════════
// ISO-ADMINPLAT : super-admin de la plateforme, session de support
// ═════════════════════════════════════════════════════════════════════════════

describe("ISO-ADMINPLAT : entrée du super-admin de la plateforme dans A", () => {
  let sessionId = "";

  it("[ISO-ADMINPLAT-01] session de support dans A (lecture seule) : ouverte et journalisée (PlatformAccessLog qui / quand / quelle compagnie + journal de A)", async () => {
    const b = banc();
    const avantLe = new Date(Date.now() - 1000);
    const s = await demarrerSupport({ admin: { id: plateforme.id, name: plateforme.name }, cibleUserId: b.A.utilisateurs.proprietaire.id, organizationId: b.A.id, motif: "Audit d'isolation du banc", dureeMin: 15, lectureSeule: true });
    sessionId = s.sessionId;
    const ps = await prismaPlateforme.platformSession.findUniqueOrThrow({ where: { id: s.sessionId } });
    expect({ admin: ps.adminUserId, org: ps.orgCibleId, cible: ps.cibleUserId, lecture: ps.lectureSeule }).toEqual({ admin: plateforme.id, org: b.A.id, cible: b.A.utilisateurs.proprietaire.id, lecture: true });
    const log = await prismaPlateforme.platformAccessLog.findMany({ where: { adminUserId: plateforme.id, ressourceId: s.sessionId, action: "SUPPORT_DEBUT" } });
    expect(log).toHaveLength(1);
    expect(log[0].orgCibleId).toBe(b.A.id);
    expect(log[0].createdAt.getTime()).toBeGreaterThanOrEqual(avantLe.getTime());
    const audit = await prismaPourOrg(prisma, b.A.id).auditLog.findMany({ where: { entityType: "SESSION_SUPPORT", entityId: s.sessionId }, select: { userId: true } });
    expect(audit).toEqual([{ userId: plateforme.id }]);
  });

  it("[ISO-ADMINPLAT-02] la bascule du jeton (cibleDeSession) mène dans A, sur la cible, en lecture seule", async () => {
    const b = banc();
    const c = await cibleDeSession(sessionId, plateforme.id);
    expect(c?.organisation.id).toBe(b.A.id);
    expect(c?.cible.id).toBe(b.A.utilisateurs.proprietaire.id);
    expect(c?.lectureSeule).toBe(true);
  });

  it("[ISO-ADMINPLAT-03] la session de support ne sert qu'à SON admin : l'ADMIN de B ou un id inconnu n'obtiennent rien", async () => {
    expect(await cibleDeSession(sessionId, banc().B.utilisateurs.proprietaire.id)).toBeNull();
    expect(await cibleDeSession("session-inexistante", plateforme.id)).toBeNull();
  });

  it("[ISO-ADMINPLAT-04] fin de session : plus aucune bascule possible, fin journalisée", async () => {
    expect(await terminerSupport(sessionId, { id: plateforme.id, name: plateforme.name })).toBe(true);
    expect(await cibleDeSession(sessionId, plateforme.id)).toBeNull();
    expect(await prismaPlateforme.platformAccessLog.count({ where: { ressourceId: sessionId, action: "SUPPORT_FIN" } })).toBe(1);
  });

  it("[ISO-ADMINPLAT-05] pas de session de support chez Exemple (opératrice) : refus, aucune session créée", async () => {
    const b = banc();
    await expect(demarrerSupport({ admin: { id: plateforme.id, name: plateforme.name }, cibleUserId: b.rose.utilisateurs.terrain.id, organizationId: b.rose.id, motif: "Audit d'isolation du banc", dureeMin: 15, lectureSeule: true })).rejects.toBeInstanceOf(SupportRefuse);
    expect(await prismaPlateforme.platformSession.count({ where: { adminUserId: plateforme.id, orgCibleId: b.rose.id } })).toBe(0);
  });

  it("[ISO-ADMINPLAT-06] pas de session de support sur un compte qui n'est pas membre de la compagnie visée (employé de Exemple « dans A »)", async () => {
    const b = banc();
    await expect(demarrerSupport({ admin: { id: plateforme.id, name: plateforme.name }, cibleUserId: b.rose.utilisateurs.terrain.id, organizationId: b.A.id, motif: "Audit d'isolation du banc", dureeMin: 15, lectureSeule: true })).rejects.toBeInstanceOf(SupportRefuse);
  });

  const sansSession = [
    { nom: "admin de la plateforme", u: () => plateforme as { id: string } },
    { nom: "superviseur du banc (SUPERADMIN global)", u: () => banc().superviseur as { id: string } },
  ];
  chaque(sansSession.map((x, i) => ({ ...x, id: String(7 + i).padStart(2, "0") })), (x) => `[ISO-ADMINPLAT-${String(x.id)}] sans session de support, le ${String(x.nom)} n'entre pas dans A (AccesOrganisationRefuse, même avec un jeton orgId = A)`,
    async ({ u }) => {
      const b = banc();
      await expect(enTantQue(u(), b.A.id, () => getOrgId())).rejects.toBeInstanceOf(AccesOrganisationRefuse);
      await expect(requeteJeton(u(), b.A.id, () => getOrgId())).rejects.toBeInstanceOf(AccesOrganisationRefuse);
    },
  );

  const pagesCrm = [
    { m: "GET", c: "/clients" },
    { m: "GET", c: "/devis" },
    { m: "GET", c: "/comptabilite" },
    { m: "GET", c: "/api/export/devis/x" },
  ];
  chaque(pagesCrm.map((x, i) => ({ ...x, id: String(9 + i).padStart(2, "0") })), (x) => `[ISO-ADMINPLAT-${String(x.id)}] compte de la plateforme (sans session de support) : ${String(x.m)} ${String(x.c)} refusé par le middleware`,
    async ({ m, c }) => {
      expect(await decisionMiddleware({ role: "SUPERADMIN", plateforme: true }, m, c)).not.toBe("permis");
    },
  );

  const ecritures = [
    { m: "POST", c: "/clients" },
    { m: "POST", c: "/devis/abc" },
    { m: "POST", c: "/api/devis/quick-create" },
    { m: "DELETE", c: "/api/fichiers/apercu/abc" },
    { m: "PATCH", c: "/api/projets/abc" },
    { m: "PUT", c: "/api/leads/intake" },
  ];
  const supportLecture = { id: "s", reelUid: "r", reelNom: "Plateforme", cibleNom: "Cible", orgCibleId: "org", orgCibleNom: "A", lectureSeule: true, expireLe: Date.now() + 3600_000 };
  chaque(ecritures.map((x, i) => ({ ...x, id: String(13 + i) })), (x) => `[ISO-ADMINPLAT-${String(x.id)}] session de support en LECTURE SEULE : écriture ${String(x.m)} ${String(x.c)} refusée`,
    async ({ m, c }) => {
      expect(ecritureRefuseeEnSupport(supportLecture, m, c)).toBe(true);
      expect(await decisionMiddleware({ role: "ADMIN", orgId: "org", support: supportLecture }, m, c)).toBe("refuse");
    },
  );

  it("[ISO-ADMINPLAT-19] session de support expirée : le jeton revient à l'identité réelle (plus d'accès à A)", () => {
    const b = banc();
    const jeton: JetonSupportable = {
      uid: b.A.utilisateurs.proprietaire.id, role: "ADMIN", orgId: b.A.id,
      support: { id: "s", reelUid: plateforme.id, reelNom: plateforme.name, reelCourriel: plateforme.email, reelRole: "SUPERADMIN", reelOrgId: null, reelConnecteLe: null, reelPlateforme: true, cibleNom: "x", orgCibleId: b.A.id, orgCibleNom: "A", lectureSeule: true, expireLe: Date.now() - 1000 },
    };
    const r = expirerSupport(jeton);
    expect({ uid: r.uid, orgId: r.orgId, support: r.support }).toEqual({ uid: plateforme.id, orgId: undefined, support: undefined });
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// ISO-CONTEXTE : organisation manquante, connexion de l'application
// ═════════════════════════════════════════════════════════════════════════════

describe("ISO-CONTEXTE : sans organisation, échouer (jamais un repli sur Exemple)", () => {
  it("[ISO-CONTEXTE-01] getOrgId() hors de toute requête et sans avecOrganisation lève ContexteOrganisationManquant", async () => {
    await expect(getOrgId()).rejects.toBeInstanceOf(ContexteOrganisationManquant);
  });

  it("[ISO-CONTEXTE-02] getOrgId() dans une requête SANS session (webhook, page publique) et sans avecOrganisation lève ContexteOrganisationManquant", async () => {
    await expect(enTantQue(null, null, () => getOrgId())).rejects.toBeInstanceOf(ContexteOrganisationManquant);
  });

  it("[ISO-CONTEXTE-03] une lecture par prismaOrg() sans session ni organisation imposée échoue au lieu de lire Exemple", async () => {
    const b = banc();
    const r = await enTantQue(null, null, async () => {
      const { db } = await prismaOrg();
      return db.client.findMany({ where: { id: b.rose.donnees.clientId }, select: { id: true } });
    }).catch((e: unknown) => e);
    expect(r).toBeInstanceOf(Error);
  });

  it("[ISO-CONTEXTE-04] avecOrganisation(\"\") lève ContexteOrganisationManquant", () => {
    expect(() => avecOrganisation("", async () => 1)).toThrow(ContexteOrganisationManquant);
  });

  it("[ISO-CONTEXTE-05] DATABASE_URL_APP absente en production : la vérification de configuration la signale (refus de démarrer ou alerte)", () => {
    const env: NodeJS.ProcessEnv = { ...process.env, APP_ENV: "production", NODE_ENV: "production" };
    delete env.DATABASE_URL_APP;
    const bilan = bilanConfig(env);
    expect([...bilan.manquantesRequises, ...bilan.manquantesImportantes]).toContain("DATABASE_URL_APP");
  });

  it("[ISO-CONTEXTE-06] la suite tourne en crm_app : le client de l'application ne contourne PAS le RLS", async () => {
    expect(banc().rls, "suite lancée sans RLS_APP=1").toBe(true);
    const [r] = await prisma.$queryRawUnsafe<{ u: string; bypass: boolean; superuser: boolean }[]>(
      "SELECT current_user::text AS u, r.rolbypassrls AS bypass, r.rolsuper AS superuser FROM pg_roles r WHERE r.rolname = current_user",
    );
    expect(r).toEqual({ u: "crm_app", bypass: false, superuser: false });
  });
});
