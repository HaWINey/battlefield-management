/**
 * Plan 22 — parcours complet du contrat d'entreprise et de la garantie, sur base JETABLE : soumission mixte (pavé +
 * cuisine) de l'organisation opératrice → deux lignes de garantie → envoi refusé avant validation → validation →
 * soumission modifiée = « à revalider » → revalidation → signature par la VRAIE route publique (case obligatoire,
 * gel du PDF combiné, ContratSigne, document CONTRAT, double signature refusée) → projet terminé = certificat daté +
 * demande d'approbation de l'envoi. Seules les sorties (textos, courriels, Meta, démarrage de projet) sont simulées.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it as itVitest, vi } from "vitest";

vi.mock("@/lib/notify-admin", () => ({
  texterAdmin: vi.fn(async () => undefined), texterAdminSeulement: vi.fn(async () => undefined), lienCrm: (c: string) => `https://crm.test${c}`,
  estContactInterne: () => false, alerterBug: vi.fn(async () => undefined), notifyAdmin: vi.fn(async () => undefined),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
// Le catalogue du connecteur (demande d'approbation) importe des actions serveur, donc next-auth : hors session ici.
vi.mock("@/auth", () => ({ auth: async () => null, authBrut: async () => null, signIn: vi.fn(), signOut: vi.fn(), handlers: {}, majSession: vi.fn() }));
vi.mock("@/lib/gmail", async (orig) => ({ ...(await orig<typeof import("@/lib/gmail")>()), sendEmail: vi.fn(async () => undefined) }));
vi.mock("@/lib/marketing/meta-conversions", async (orig) => ({ ...(await orig<typeof import("@/lib/marketing/meta-conversions")>()), signalerClientGagne: vi.fn(async () => undefined) }));
// Démarrage de projet (module 16) hors du périmètre : le projet est rattaché à la main plus bas.
vi.mock("@/lib/projects/sans-soumission", async (orig) => ({ ...(await orig<typeof import("@/lib/projects/sans-soumission")>()), demarrageActif: vi.fn(async () => false) }));

import * as React from "react";
import sharp from "sharp";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { signQuoteToken } from "@/lib/public-link";
import { cleTeleversement, stockage } from "@/lib/storage";
import { POST as signer } from "@/app/api/public/soumission/[id]/[sig]/signer/route";
import { chargerContrat, contratDisponible, modifierGaranties, refusEnvoi, validerContrat } from "./service";
import { ACTION_ENVOI_CERTIFICAT, surStatutProjet } from "./certificat";

// Les gabarits PDF en .tsx sans import de React (runtime JSX de Next) : vitest compile en mode classique.
(globalThis as { React?: typeof React }).React ??= React;

const ORG = ORG_OPERATEUR_ID;
const it = (nom: string, fn: () => Promise<unknown>) => itVitest(nom, () => avecOrganisation(ORG, fn).then(() => undefined));
const db = prismaPourOrg(prisma, ORG);
const s = Date.now().toString(36);
const anciens = { UPLOAD_DIR: process.env.UPLOAD_DIR, AUTH_SECRET: process.env.AUTH_SECRET };
let dossier = "";
let user = { id: "", name: "L'admin Test" };
let clientId = "";
let quoteId = "";
let pngSignature = "";

/** Appel de la route publique de signature, comme le navigateur du client. */
const signerEnLigne = async (corps: Record<string, unknown>) => {
  const sig = signQuoteToken(quoteId);
  const req = new Request(`https://crm.test/api/public/soumission/${quoteId}/${sig}/signer`, {
    method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.7" }, body: JSON.stringify(corps),
  });
  const r = await signer(req, { params: { id: quoteId, sig } });
  return { status: r.status, json: (await r.json()) as { ok?: boolean; error?: string } };
};

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  dossier = await mkdtemp(path.join(tmpdir(), "contrat-"));
  process.env.UPLOAD_DIR = dossier;
  process.env.AUTH_SECRET = "secret-de-test-contrat";
  // L'organisation opératrice (org_principale) et son identité (NEQ, RBQ, représentant) sont semées par les migrations.
  user = { id: (await prisma.user.create({ data: { email: `contrat-${s}@test.local`, name: "L'admin Test", passwordHash: "x", role: "ADMIN" } })).id, name: "L'admin Test" };
  clientId = (await db.client.create({
    data: { organizationId: ORG, name: "Julie Tremblay", address: "12 rue des Érables", city: "Québec", postalCode: "G1B 2C3", email: "julie@client.test", phone: "418 555-0199" } as never,
  })).id;
  quoteId = (await db.quote.create({
    data: {
      organizationId: ORG, numero: `SOU-CT-${s}`, status: "BROUILLON", clientId,
      sousTotal: new Prisma.Decimal(20000), tps: new Prisma.Decimal(1000), tvq: new Prisma.Decimal(1995), total: new Prisma.Decimal(22995),
      dateValidite: new Date(Date.now() + 30 * 86_400_000),
      // Garantie imprimée = miroir des lignes confirmées plus bas (36 mois pour les deux) : la validation ne refait pas le PDF.
      aiDraft: { draft: { versements: [30, 70], garantie: { active: true, dureeMois: 36, texte: null } } },
      lignes: {
        create: [
          { organizationId: ORG, description: "Pavé-uni de l'entrée de garage, bordures et sable polymère", montant: new Prisma.Decimal(12000), prixUnitaire: new Prisma.Decimal(12000), ordre: 0 },
          { organizationId: ORG, description: "Rénovation de la cuisine : armoires et comptoir", montant: new Prisma.Decimal(8000), prixUnitaire: new Prisma.Decimal(8000), ordre: 1 },
        ],
      },
    } as never,
  })).id;
  // Image de signature : bruit opaque (au moins 500 octets, jamais transparente).
  const brut = randomBytes(200 * 60 * 4);
  for (let i = 3; i < brut.length; i += 4) brut[i] = 255;
  pngSignature = `data:image/png;base64,${(await sharp(brut, { raw: { width: 200, height: 60, channels: 4 } }).png().toBuffer()).toString("base64")}`;
}, 120_000);

afterAll(async () => {
  process.env.UPLOAD_DIR = anciens.UPLOAD_DIR;
  process.env.AUTH_SECRET = anciens.AUTH_SECRET;
  await rm(dossier, { recursive: true, force: true }).catch(() => undefined);
  await prisma.$disconnect();
});

describe("plan 22 — contrat et garantie, parcours complet", () => {
  it("contrat réservé à l'organisation opératrice ; soumission mixte = deux lignes de garantie suggérées", async () => {
    expect(contratDisponible(ORG)).toBe(true);
    expect(contratDisponible("org_autre")).toBe(false);
    const e = await chargerContrat(quoteId, { ecrire: true });
    expect(e).not.toBeNull();
    expect(e!.analyse.typesTravaux).toEqual(["HARDSCAPE", "RENO_CUISINE"]);
    expect(e!.garanties.map((g) => [g.typeTravaux, g.dureeMois, g.confirmee])).toEqual([["HARDSCAPE", 36, false], ["RENO_CUISINE", 36, false]]);
    expect(await db.garantieContrat.count({ where: { quoteId } })).toBe(2);
    expect(e!.statut).toBe("A_FAIRE");
    expect(e!.pdfGarantieAJour).toBe(true);
    expect(e!.manquants).toEqual([expect.stringContaining("Garantie non confirmée")]);
  });

  it("envoi refusé avant validation ; lignes confirmées ; validation ; envoi permis", async () => {
    expect(await refusEnvoi(quoteId, "BROUILLON")).toMatch(/pas encore validés/);
    expect(await validerContrat(user, quoteId)).toMatchObject({ ok: false, manquants: [expect.stringContaining("Garantie non confirmée")] });

    const e = (await chargerContrat(quoteId))!;
    const r = await modifierGaranties(user, quoteId, e.garanties.map((g) => ({ typeTravaux: g.typeTravaux, libelle: g.libelle, dureeMois: 36, couverture: g.couverture, visitesMax: g.visitesMax, confirmee: true })));
    expect(r).toEqual({ ok: true });

    const v = await validerContrat(user, quoteId);
    expect(v).toMatchObject({ ok: true, pdfRefait: false });
    const apres = (await chargerContrat(quoteId))!;
    expect(apres.statut).toBe("VALIDE");
    expect(apres.manquants).toEqual([]);
    expect(apres.empreinte).toBe(v.ok ? v.empreinte : "");
    expect(await refusEnvoi(quoteId, "BROUILLON")).toBeNull();
    // Mémoire des choix : la durée confirmée devient la suggestion du type « cuisine ».
    expect(await db.garantiePreference.findFirst({ where: { typeTravaux: "RENO_CUISINE" } })).toMatchObject({ dureeMois: 36 });
  });

  it("soumission modifiée après validation : « à revalider », envoi et signature refusés, puis revalidée", async () => {
    const ligne = await db.quoteLineItem.findFirstOrThrow({ where: { quoteId, ordre: 1 } });
    await db.quoteLineItem.update({ where: { id: ligne.id }, data: { montant: new Prisma.Decimal(9000), prixUnitaire: new Prisma.Decimal(9000) } });
    await db.quote.update({ where: { id: quoteId }, data: { sousTotal: new Prisma.Decimal(21000), tps: new Prisma.Decimal(1050), tvq: new Prisma.Decimal(2094.75), total: new Prisma.Decimal(24144.75) } });

    expect((await chargerContrat(quoteId))!.statut).toBe("A_REVALIDER");
    expect(await refusEnvoi(quoteId, "BROUILLON")).toMatch(/à revalider/);
    // Le client ne signe pas un contrat qui ne correspond plus à la soumission.
    expect((await signerEnLigne({ nom: "Julie Tremblay", signature: pngSignature, accepteContrat: true })).status).toBe(409);
    expect((await db.quote.findUniqueOrThrow({ where: { id: quoteId } })).signedAt).toBeNull();

    expect(await validerContrat(user, quoteId)).toMatchObject({ ok: true });
    expect((await chargerContrat(quoteId))!.statut).toBe("VALIDE");
    expect(await refusEnvoi(quoteId, "BROUILLON")).toBeNull();
    await db.quote.update({ where: { id: quoteId }, data: { status: "ENVOYE" } });
  });

  it("signature en ligne : case obligatoire, gel (ContratSigne, document CONTRAT, PDF combiné), double signature refusée", async () => {
    const sans = await signerEnLigne({ nom: "Julie Tremblay", signature: pngSignature });
    expect(sans.status).toBe(400);
    expect(sans.json.error).toMatch(/Cochez la case/);
    expect(await db.contratSigne.count({ where: { quoteId } })).toBe(0);

    const ok = await signerEnLigne({ nom: "Julie Tremblay", signature: pngSignature, accepteContrat: true, totalAttendu: 24144.75 });
    expect(ok).toEqual({ status: 200, json: { ok: true } });

    const q = await db.quote.findUniqueOrThrow({ where: { id: quoteId } });
    expect(q).toMatchObject({ status: "ACCEPTE", signedName: "Julie Tremblay", signedIp: "203.0.113.7" });
    expect(q.signedAt).not.toBeNull();

    const c = await db.contratSigne.findUniqueOrThrow({ where: { quoteId } });
    expect(c.clausesRetenues.length).toBeGreaterThan(0);
    expect(c.pdfSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(c.signedName).toBe("Julie Tremblay");
    expect(c.htmlRendu).toContain("GARANTIE");
    expect((c.garantiesSnapshot as unknown[]).length).toBe(2);
    expect((c.donneesSnapshot as { signature: { nom: string } }).signature.nom).toBe("Julie Tremblay");

    const doc = await db.document.findUniqueOrThrow({ where: { id: c.documentId! } });
    expect(doc).toMatchObject({ categorie: "CONTRAT", type: "application/pdf", clientId });
    const pdf = await stockage().get(cleTeleversement(doc.cheminFichier));
    expect(pdf.subarray(0, 4).toString("latin1")).toBe("%PDF");
    expect(createHash("sha256").update(pdf).digest("hex")).toBe(c.pdfSha256);

    // Une fois signée, l'envoi n'est plus bloqué par le contrat, et le contrat ne bouge plus.
    expect(await refusEnvoi(quoteId, "ACCEPTE")).toBeNull();
    expect(await modifierGaranties(user, quoteId, [{ libelle: "x", dureeMois: 12, couverture: "y" }])).toMatchObject({ ok: false });

    const encore = await signerEnLigne({ nom: "Julie Tremblay", signature: pngSignature, accepteContrat: true });
    expect(encore.status).toBe(409);
    expect(await db.contratSigne.count({ where: { quoteId } })).toBe(1);
    expect(await db.document.count({ where: { categorie: "CONTRAT", clientId } })).toBe(1);
  });

  it("projet terminé : certificat daté rangé au dossier, envoi au client soumis à l'approbation", async () => {
    const projet = await db.project.create({ data: { organizationId: ORG, name: `Projet contrat ${s}`, clientId, status: "EN_COURS" } as never });
    await db.quote.update({ where: { id: quoteId }, data: { projectId: projet.id } });
    await db.project.update({ where: { id: projet.id }, data: { status: "TERMINE" } });
    const termine = await db.project.findUniqueOrThrow({ where: { id: projet.id }, select: { termineLe: true } });
    expect(termine.termineLe).not.toBeNull(); // déclencheur project_termine_le

    await surStatutProjet(projet.id, "EN_COURS", "TERMINE", { userId: user.id, nom: user.name });

    const c = await db.contratSigne.findUniqueOrThrow({ where: { quoteId } });
    expect(c.garantieDebutLe).not.toBeNull();
    expect(c.certificatDocumentId).not.toBeNull();
    expect(c.certificatEnvoyeLe).toBeNull();
    const cert = await db.document.findUniqueOrThrow({ where: { id: c.certificatDocumentId! } });
    expect(cert).toMatchObject({ categorie: "CONTRAT", projectId: projet.id });
    expect((await stockage().get(cleTeleversement(cert.cheminFichier))).subarray(0, 4).toString("latin1")).toBe("%PDF");

    const demandes = await db.actionEnAttente.findMany({ where: { outil: `action:${ACTION_ENVOI_CERTIFICAT}` } });
    expect(demandes).toHaveLength(1);
    expect(demandes[0]).toMatchObject({ statut: "EN_ATTENTE", arguments: { quoteId } });
  });
});
