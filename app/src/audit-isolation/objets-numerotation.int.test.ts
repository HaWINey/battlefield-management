/**
 * Audit « 2e organisation » — OBJETS / NUMÉROTATION : chaque compagnie a ses propres séquences. La première pièce de B
 * (facture FAC-, dépense DEP-, facture fournisseur FF-, paiement PAY-, écriture EJ-, soumission SOU-AAAA-, bon de
 * commande BC-) suit le compteur de B, quel que soit celui de A et de Exemple (poussés loin exprès), sans toucher à leurs
 * compteurs ; et A peut ensuite porter EXACTEMENT le même numéro que B sans erreur (unicité par organisation).
 *   [ISO-OBJ-NUM-nn] …
 * A et B reçoivent le plan OPERATEUR (comptabilité, démarrage de projet). Les compteurs de Exemple sont remis à leur valeur
 * d'origine à la fin. Base JETABLE : RLS_APP=1 scripts/tests-integration.sh <arbre>/app audit-isolation
 */
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("@/auth", async () => (await import("@/audit-isolation/mocks")).fabriqueAuth());
vi.mock("next/headers", async () => (await import("@/audit-isolation/mocks")).fabriqueNextHeaders());
vi.mock("next/cache", async () => (await import("@/audit-isolation/mocks")).fabriqueNextCache());
vi.mock("@/lib/environnement", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueEnvironnement(orig));
vi.mock("@/lib/envoi/garde", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueGardeEnvoi(orig));

import { prisma, prismaPlateforme } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { journal } from "@/lib/journal";
import { preparerBanc, type Banc, type OrgBanc } from "./banc";
import { appelerAction } from "./aides";
import { cible, preparerObjets, texteDe, unique } from "./objets-aides";

const banc = preparerBanc();
preparerObjets(banc, (b) => [b.A, b.B]);

const LOIN_A = 400;
const LOIN_OPERATRICE = 600;
const pad6 = (n: number) => String(n).padStart(6, "0");
const ANNEE = new Date().getFullYear();

// ── Compteurs ───────────────────────────────────────────────────────────────────

const seqDb = (org: string) => prismaPourOrg(prismaPlateforme, org).acctSequence;
async function lireSeq(org: string, key: string): Promise<number> {
  return (await seqDb(org).findFirst({ where: { key }, select: { value: true } }))?.value ?? 0;
}
async function poserSeq(org: string, key: string, value: number): Promise<void> {
  await seqDb(org).upsert({ where: { organizationId_key: { organizationId: org, key } }, create: { organizationId: org, key, value }, update: { value } });
}

/** Compteurs de Exemple avant le fichier (remis à la fin ; null = absent avant). */
const roseAvant = new Map<string, number | null>();
async function pousserLoin(b: Banc, key: string): Promise<void> {
  if (!roseAvant.has(key)) roseAvant.set(key, (await seqDb(b.rose.id).findFirst({ where: { key }, select: { value: true } }))?.value ?? null);
  await poserSeq(b.A.id, key, LOIN_A);
  await poserSeq(b.rose.id, key, Math.max(LOIN_OPERATRICE, (roseAvant.get(key) ?? 0) + LOIN_OPERATRICE));
}
afterAll(async () => {
  const b = banc();
  for (const [key, v] of roseAvant) {
    try {
      if (v === null) await seqDb(b.rose.id).deleteMany({ where: { key } });
      else await poserSeq(b.rose.id, key, v);
    } catch (e) {
      journal.warn(`[objets-numérotation] compteur ${key} de Exemple non remis : ${(e as Error).message.slice(0, 200)}`);
    }
  }
}, 60_000);

// ── Actions ─────────────────────────────────────────────────────────────────────

type Fn = (...a: unknown[]) => Promise<unknown>;
const charger = async (chemin: "compta" | "journal" | "devis" | "demarrage", nom: string): Promise<Fn> => {
  const mod = (chemin === "compta"
    ? await import("@/app/(app)/comptabilite/actions")
    : chemin === "journal"
      ? await import("@/app/(app)/comptabilite/journal/operations-actions")
      : chemin === "devis"
        ? await import("@/app/(app)/devis/actions")
        : await import("@/app/(app)/projets/demarrage-actions")) as unknown as Record<string, Fn>;
  if (typeof mod[nom] !== "function") throw new Error(`Export « ${nom} » absent.`);
  return mod[nom];
};

/** Appelle l'action comme le propriétaire de `o` ; rend la valeur (lève si l'action a été refusée). */
async function agir(o: OrgBanc, fn: Fn, ...args: unknown[]): Promise<{ id?: string; numero?: string; bons?: { numero: string }[] }> {
  const r = await appelerAction(o.utilisateurs.proprietaire, o.id, fn, ...args);
  if (!r.ok) throw new Error(`${o.nom} : exception ${r.message}`);
  const v = r.valeur as { ok?: boolean; error?: string; id?: string; numero?: string; bons?: { numero: string }[] };
  if (!v || v.ok === false) throw new Error(`${o.nom} : refus ${texteDe(v)}`);
  return v;
}

/** Deux comptes de charges actifs de l'organisation (écriture manuelle sans compte bancaire ni de contrôle). */
async function deuxCharges(o: OrgBanc): Promise<[string, string]> {
  const c = await prismaPourOrg(prisma, o.id).account.findMany({ where: { type: "CHARGES", actif: true }, select: { id: true }, orderBy: { numero: "asc" }, take: 2 });
  if (c.length < 2) throw new Error(`${o.nom} : moins de deux comptes de charges.`);
  return [c[0].id, c[1].id];
}

interface Piece {
  key: string;
  modele: "invoice" | "expense" | "bill" | "payment" | "journalEntry";
  prefixe: string;
  libelle: string;
  creer: (o: OrgBanc) => Promise<string>; // id créé
}

const PIECES: Piece[] = [
  {
    key: "invoice", modele: "invoice", prefixe: "FAC-", libelle: "facture client",
    creer: async (o) => (await agir(o, await charger("compta", "createInvoice"), { clientId: o.donnees.clientId, lignes: [{ description: `Ligne ${unique()}`, quantite: 1, prixUnitaire: 10, compteId: o.donnees.compteDepenseId }] })).id!,
  },
  {
    key: "expense", modele: "expense", prefixe: "DEP-", libelle: "dépense",
    creer: async (o) => (await agir(o, await charger("compta", "createExpense"), { compteId: o.donnees.compteDepenseId, compteBanqueId: o.donnees.compteBanqueId, montant: 10, note: `Dépense ${unique()}` })).id!,
  },
  {
    key: "bill", modele: "bill", prefixe: "FF-", libelle: "facture fournisseur",
    creer: async (o) => (await agir(o, await charger("compta", "createBill"), { vendorId: cible(o).x.vendorId, lignes: [{ description: `Ligne ${unique()}`, quantite: 1, prixUnitaire: 10, compteId: o.donnees.compteDepenseId }] })).id!,
  },
  {
    key: "payment", modele: "payment", prefixe: "PAY-", libelle: "paiement émis",
    creer: async (o) => {
      await agir(o, await charger("compta", "recordPaymentEmis"), cible(o).x.billId, 1, o.donnees.compteBanqueId);
      const p = await prismaPourOrg(prismaPlateforme, o.id).payment.findFirst({ where: { billId: cible(o).x.billId, sens: "EMIS" }, orderBy: { createdAt: "desc" }, select: { id: true } });
      if (!p) throw new Error(`${o.nom} : paiement non trouvé après recordPaymentEmis.`);
      return p.id;
    },
  },
  {
    key: "journal", modele: "journalEntry", prefixe: "EJ-", libelle: "écriture de journal",
    creer: async (o) => {
      const [d, c] = await deuxCharges(o);
      return (await agir(o, await charger("journal", "ecritureManuelle"), { description: `Écriture ${unique()}`, lignes: [{ accountId: d, debit: 10 }, { accountId: c, credit: 10 }] })).id!;
    },
  },
];

async function numeroDe(org: string, modele: Piece["modele"], id: string): Promise<string> {
  const d = (prismaPourOrg(prismaPlateforme, org) as unknown as Record<string, { findUnique(a: unknown): Promise<{ numero: string } | null> }>)[modele];
  const r = await d.findUnique({ where: { id }, select: { numero: true } });
  if (!r) throw new Error(`${modele} ${id} absent de ${org}`);
  return r.numero;
}

describe("objets : numérotation indépendante par compagnie (nextSequence et numéros calculés)", () => {
  const numerosB = new Map<string, string>();

  PIECES.forEach((p, i) => {
    const n = String(2 * i + 1).padStart(2, "0");
    const n2 = String(2 * i + 2).padStart(2, "0");

    it(`[ISO-OBJ-NUM-${n}] la ${p.libelle} de B (${p.prefixe}) suit le compteur de B, pas ceux de A (${LOIN_A}) ni de Exemple ; leurs compteurs ne bougent pas`, async () => {
      const b = banc();
      await pousserLoin(b, p.key);
      const roseLoin = await lireSeq(b.rose.id, p.key);
      const avant = await lireSeq(b.B.id, p.key);
      const id = await p.creer(b.B);
      const numero = await numeroDe(b.B.id, p.modele, id);
      numerosB.set(p.key, numero);
      expect(numero).toBe(`${p.prefixe}${pad6(avant + 1)}`);
      expect(await lireSeq(b.B.id, p.key)).toBe(avant + 1);
      expect(await lireSeq(b.A.id, p.key), "compteur de A modifié par B").toBe(LOIN_A);
      expect(await lireSeq(b.rose.id, p.key), "compteur de Exemple modifié par B").toBe(roseLoin);
    });

    it(`[ISO-OBJ-NUM-${n2}] A peut émettre une ${p.libelle} portant le même numéro que celle de B, sans erreur`, async () => {
      const b = banc();
      const numeroB = numerosB.get(p.key);
      expect(numeroB, "le cas précédent n'a pas créé la pièce de B").toBeTruthy();
      const suivant = Number(numeroB!.slice(p.prefixe.length));
      await poserSeq(b.A.id, p.key, suivant - 1);
      const id = await p.creer(b.A);
      expect(await numeroDe(b.A.id, p.modele, id)).toBe(numeroB);
      expect(await numeroDe(b.B.id, p.modele, (await prismaPourOrg(prismaPlateforme, b.B.id)[p.modele as "invoice"].findFirst({ where: { numero: numeroB! }, select: { id: true } }))!.id)).toBe(numeroB);
    });
  });

  it(`[ISO-OBJ-NUM-11] la première soumission de B est SOU-${ANNEE}-0001 même si A a SOU-${ANNEE}-0500 et Exemple un numéro plus haut ; A garde la sienne au même numéro`, async () => {
    const b = banc();
    await prismaPourOrg(prisma, b.A.id).quote.createMany({
      data: [
        { organizationId: b.A.id, numero: `SOU-${ANNEE}-0001`, titre: `Soumission ${b.A.marqueur}`, clientId: b.A.donnees.clientId },
        { organizationId: b.A.id, numero: `SOU-${ANNEE}-0500`, titre: `Soumission ${b.A.marqueur}`, clientId: b.A.donnees.clientId },
      ],
    });
    const numeroOperatrice = `SOU-${ANNEE}-${9000 + Math.floor(Math.random() * 999)}`;
    const qOperatrice = await prismaPourOrg(prisma, b.rose.id).quote.create({ data: { organizationId: b.rose.id, numero: numeroOperatrice, titre: `Soumission ${b.rose.marqueur}`, clientId: b.rose.donnees.clientId }, select: { id: true } });
    try {
      const prefixeB = await prismaPourOrg(prismaPlateforme, b.B.id).quote.count({ where: { numero: { startsWith: `SOU-${ANNEE}-` } } });
      const v = await agir(b.B, await charger("devis", "createQuote"), { clientId: b.B.donnees.clientId, lines: [{ description: "Ligne B", quantite: 1, prixUnitaire: 1 }] });
      const numero = (await prismaPourOrg(prismaPlateforme, b.B.id).quote.findUniqueOrThrow({ where: { id: v.id! }, select: { numero: true } })).numero;
      expect(prefixeB, "B avait déjà des soumissions de l'année : le cas ne prouve rien").toBe(0);
      expect(numero).toBe(`SOU-${ANNEE}-0001`);
      expect(await prismaPourOrg(prismaPlateforme, b.A.id).quote.count({ where: { numero: `SOU-${ANNEE}-0001` } })).toBe(1);
      expect(await prismaPourOrg(prismaPlateforme, b.rose.id).quote.count({ where: { numero: numeroOperatrice } })).toBe(1);
    } finally {
      await prismaPourOrg(prismaPlateforme, b.rose.id).quote.deleteMany({ where: { id: qOperatrice.id } });
    }
  });

  it("[ISO-OBJ-NUM-12] le premier bon de commande de B est BC-0001 même si A a déjà BC-0001 et Exemple BC-7xxx ; les bons de A et de Exemple restent", async () => {
    const b = banc();
    const xB = cible(b.B).x;
    const v = await agir(b.B, await charger("demarrage", "creerBonCommande"), [xB.shoppingItemId]);
    expect(v.bons?.map((x) => x.numero)).toEqual(["BC-0001"]);
    expect(await prismaPourOrg(prismaPlateforme, b.A.id).purchaseOrder.count({ where: { numero: "BC-0001" } })).toBe(1);
    expect(await prismaPourOrg(prismaPlateforme, b.rose.id).purchaseOrder.count({ where: { id: cible(b.rose).x.purchaseOrderId, numero: cible(b.rose).x.purchaseOrderNumero } })).toBe(1);
  });
});
