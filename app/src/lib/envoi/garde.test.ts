/**
 * L1-01 — garde d'envoi : tableau des règles (catégories × désabonné SMS / courriel / prix / archivé), gabarits permis,
 * mode observation (rien de refusé, journal appelé) et bloquant (EnvoiRefuse). Aucune base : Prisma simulé.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    mode: null as string | null,
    modeIllisible: false,
    db: {
      lead: { findUnique: fn(), findFirst: fn() },
      desabonnementContact: { findFirst: fn() },
      client: { findFirst: fn() },
      referrer: { findFirst: fn() },
      sousTraitant: { findFirst: fn() },
    },
    journal: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  };
});

vi.mock("@/lib/prisma", () => ({ prisma: h.db }));
// Organisation active = l'OPÉRATRICE (Exemple) : défaut « observation ». Une autre compagnie est testée à part (défaut bloquant).
vi.mock("@/lib/organisation/contexte", () => ({ getOrgId: async () => "org_principale", prismaPourOrg: (db: unknown) => db }));
vi.mock("@/lib/reglages", () => ({ reglagesDe: () => ({ lire: async () => { if (h.modeIllisible) throw new Error("réglages illisibles"); return h.mode; }, ecrire: async (_k: string, v: string) => void (h.mode = v) }) }));
vi.mock("@/lib/journal", () => ({ journal: h.journal, ignorerErreur: () => () => undefined }));

import { adressesDe, dixChiffres, garderEnvoi, modeGarde, modeParDefaut, oublierModeGarde, regleEnvoi, refusEnvoi, type CategorieEnvoi, type FaitsEnvoi } from "./garde";
import { EnvoiRefuse, estEnvoiRefuse } from "./erreurs";

const base = (f: Partial<FaitsEnvoi>): FaitsEnvoi => ({
  canal: "SMS",
  categorie: "CLIENT_RELATION",
  gabarit: null,
  automatique: false,
  desabonne: false,
  desabonneTexto: false,
  desabonnementRecent: false,
  prix: false,
  leadArchive: false,
  ...f,
});

describe("regleEnvoi — tableau des règles", () => {
  const CATS: CategorieEnvoi[] = ["CLIENT_RELATION", "CLIENT_TRANSACTION", "PARTENAIRE", "INTERNE", "CONFIRMATION_DESABONNEMENT"];

  it("rien à signaler → permis pour toutes les catégories", () => {
    for (const categorie of CATS) for (const canal of ["SMS", "COURRIEL"] as const) expect(regleEnvoi(base({ categorie, canal })), `${categorie} ${canal}`).toBeNull();
  });

  it.each([
    // [catégorie, attendu]
    ["CLIENT_RELATION", "DESABONNE"],
    ["CLIENT_TRANSACTION", "DESABONNE"],
    ["PARTENAIRE", "DESABONNE"],
    ["INTERNE", null],
    ["CONFIRMATION_DESABONNEMENT", "DESABONNE"],
  ] as const)("numéro désabonné (SMS) : %s → %s", (categorie, attendu) => {
    expect(regleEnvoi(base({ canal: "SMS", categorie, desabonne: true }))).toBe(attendu);
  });

  it("l'adieu passe une fois, juste après le STOP (dans les 15 min), jamais avec un prix", () => {
    expect(regleEnvoi(base({ categorie: "CONFIRMATION_DESABONNEMENT", desabonne: true, desabonnementRecent: true }))).toBeNull();
    expect(regleEnvoi(base({ categorie: "CONFIRMATION_DESABONNEMENT", desabonne: true, desabonnementRecent: true, prix: true }))).toBe("PRIX");
  });

  it.each([
    ["CLIENT_RELATION", "DESABONNE"],
    ["CLIENT_TRANSACTION", null], // message lié à une transaction : exempté du désabonnement courriel (LCAP)
    ["PARTENAIRE", "DESABONNE"],
    ["INTERNE", null],
  ] as const)("adresse désabonnée (COURRIEL) : %s → %s", (categorie, attendu) => {
    expect(regleEnvoi(base({ canal: "COURRIEL", categorie, desabonne: true }))).toBe(attendu);
  });

  it("D-L1-a : STOP par texto → plus de courriel de relation AUTOMATIQUE ; manuel et transactionnel continuent", () => {
    expect(regleEnvoi(base({ canal: "COURRIEL", categorie: "CLIENT_RELATION", automatique: true, desabonneTexto: true }))).toBe("DESABONNE");
    expect(regleEnvoi(base({ canal: "COURRIEL", categorie: "CLIENT_RELATION", automatique: false, desabonneTexto: true }))).toBeNull();
    expect(regleEnvoi(base({ canal: "COURRIEL", categorie: "CLIENT_TRANSACTION", automatique: true, desabonneTexto: true }))).toBeNull();
  });

  it.each([
    ["SMS", "CLIENT_RELATION", "PRIX"],
    ["SMS", "CLIENT_TRANSACTION", "PRIX"],
    ["SMS", "PARTENAIRE", null],
    ["SMS", "INTERNE", null],
    ["COURRIEL", "CLIENT_RELATION", "PRIX"],
    ["COURRIEL", "CLIENT_TRANSACTION", "PRIX"],
    ["COURRIEL", "PARTENAIRE", null],
    ["COURRIEL", "INTERNE", null],
  ] as const)("prix : %s %s → %s", (canal, categorie, attendu) => {
    expect(regleEnvoi(base({ canal, categorie, prix: true }))).toBe(attendu);
  });

  it("gabarits permis : montant accepté dans un COURRIEL transactionnel confirmation_signature / facture / recu_paiement, jamais dans un texto", () => {
    for (const gabarit of ["confirmation_signature", "facture", "recu_paiement"]) {
      expect(regleEnvoi(base({ canal: "COURRIEL", categorie: "CLIENT_TRANSACTION", gabarit, prix: true })), gabarit).toBeNull();
      expect(regleEnvoi(base({ canal: "SMS", categorie: "CLIENT_TRANSACTION", gabarit, prix: true })), gabarit).toBe("PRIX");
      expect(regleEnvoi(base({ canal: "COURRIEL", categorie: "CLIENT_RELATION", gabarit, prix: true })), gabarit).toBe("PRIX");
    }
    expect(regleEnvoi(base({ canal: "COURRIEL", categorie: "CLIENT_TRANSACTION", gabarit: "rappel_depot", prix: true }))).toBe("PRIX");
  });

  it.each([
    ["CLIENT_RELATION", "LEAD_ARCHIVE"],
    ["CLIENT_TRANSACTION", "LEAD_ARCHIVE"],
    ["PARTENAIRE", null],
    ["INTERNE", null],
  ] as const)("lead archivé, envoi AUTOMATIQUE : %s → %s ; envoi manuel : permis", (categorie, attendu) => {
    expect(regleEnvoi(base({ categorie, leadArchive: true, automatique: true }))).toBe(attendu);
    expect(regleEnvoi(base({ categorie, leadArchive: true, automatique: false }))).toBeNull();
  });
});

describe("normalisation", () => {
  it("dixChiffres : guid, E.164, numéro formaté ; null si trop court", () => {
    expect(dixChiffres("SMS;-;+14185551234")).toBe("4185551234");
    expect(dixChiffres("(418) 555-1234")).toBe("4185551234");
    expect(dixChiffres("555-1234")).toBeNull();
  });
  it("adressesDe : « Nom <a@b> », plusieurs, minuscules", () => {
    expect(adressesDe("Julie <Julie@Exemple.CA>, autre@x.com")).toEqual(["julie@exemple.ca", "autre@x.com"]);
  });
});

describe("garderEnvoi — modes", () => {
  beforeEach(() => {
    oublierModeGarde();
    h.mode = null;
    h.modeIllisible = false;
    for (const m of Object.values(h.db)) for (const f of Object.values(m)) (f as ReturnType<typeof vi.fn>).mockReset().mockResolvedValue(null);
    h.journal.warn.mockReset();
  });

  it("observation (défaut) : numéro désabonné → rien n'est refusé, le journal dit « aurait refusé »", async () => {
    h.db.desabonnementContact.findFirst.mockResolvedValue({ createdAt: new Date(Date.now() - 3600_000) });
    await expect(garderEnvoi("SMS", "SMS;-;+14185551234", "Bonjour", { categorie: "CLIENT_RELATION", automatique: true })).resolves.toBeUndefined();
    expect(h.journal.warn.mock.calls.some((c) => String(c[0]).includes("aurait refusé (DESABONNE)"))).toBe(true);
  });

  it("bloquant : numéro désabonné → EnvoiRefuse (définitif, message clair)", async () => {
    h.mode = "bloquant";
    h.db.desabonnementContact.findFirst.mockResolvedValue({ createdAt: new Date(Date.now() - 3600_000) });
    const e = await garderEnvoi("SMS", "+14185551234", "Bonjour", { categorie: "CLIENT_TRANSACTION" }).catch((x) => x);
    expect(e).toBeInstanceOf(EnvoiRefuse);
    expect(estEnvoiRefuse(e)).toBe(true);
    expect(e.raison).toBe("DESABONNE");
    expect(e.message).toMatch(/désabonné des textos/);
  });

  it("bloquant : un dossier optOut (sans ligne dans la table) suffit pour le texto", async () => {
    h.mode = "bloquant";
    h.db.lead.findUnique.mockResolvedValue({ optOut: true, archivedAt: null });
    await expect(garderEnvoi("SMS", "+14185551234", "Bonjour", { categorie: "CLIENT_RELATION", leadId: "l1" })).rejects.toBeInstanceOf(EnvoiRefuse);
  });

  it("bloquant : courriel transactionnel à une adresse désabonnée = permis ; facture avec montant = permise ; relation avec prix = refusée", async () => {
    h.mode = "bloquant";
    h.db.desabonnementContact.findFirst.mockResolvedValue({ id: "d1" });
    await expect(garderEnvoi("COURRIEL", "Julie <julie@x.ca>", "Votre soumission", { categorie: "CLIENT_TRANSACTION" })).resolves.toBeUndefined();
    h.db.desabonnementContact.findFirst.mockResolvedValue(null);
    await expect(garderEnvoi("COURRIEL", "julie@x.ca", "Facture : 1 149,75 $", { categorie: "CLIENT_TRANSACTION", gabarit: "facture" })).resolves.toBeUndefined();
    await expect(garderEnvoi("COURRIEL", "julie@x.ca", "Seulement 500 $", { categorie: "CLIENT_RELATION" })).rejects.toMatchObject({ raison: "PRIX" });
  });

  it("bloquant : emailOptOut d'une fiche client compte comme une adresse désabonnée", async () => {
    h.mode = "bloquant";
    h.db.client.findFirst.mockResolvedValue({ id: "c1" });
    await expect(garderEnvoi("COURRIEL", "julie@x.ca", "Bonjour", { categorie: "CLIENT_RELATION" })).rejects.toMatchObject({ raison: "DESABONNE" });
  });

  it("bloquant : relance automatique d'un lead archivé refusée ; envoi manuel permis", async () => {
    h.mode = "bloquant";
    h.db.lead.findUnique.mockResolvedValue({ optOut: false, archivedAt: new Date() });
    await expect(garderEnvoi("SMS", "+14185551234", "Bonjour", { categorie: "CLIENT_RELATION", leadId: "l1", automatique: true })).rejects.toMatchObject({ raison: "LEAD_ARCHIVE" });
    await expect(garderEnvoi("SMS", "+14185551234", "Bonjour", { categorie: "CLIENT_RELATION", leadId: "l1" })).resolves.toBeUndefined();
  });

  it("INTERNE : aucune lecture, jamais refusé (même avec un prix, même désabonné)", async () => {
    h.mode = "bloquant";
    h.db.desabonnementContact.findFirst.mockResolvedValue({ createdAt: new Date() });
    await expect(garderEnvoi("SMS", "+14185551234", "Total 500 $", { categorie: "INTERNE" })).resolves.toBeUndefined();
    expect(h.db.desabonnementContact.findFirst).not.toHaveBeenCalled();
  });

  it("observation : base illisible → l'envoi passe (journalisé) ; bloquant : l'erreur remonte (réessai)", async () => {
    h.db.desabonnementContact.findFirst.mockRejectedValue(new Error("base indisponible"));
    await expect(garderEnvoi("SMS", "+14185551234", "Bonjour", { categorie: "CLIENT_RELATION" })).resolves.toBeUndefined();
    oublierModeGarde();
    h.mode = "bloquant";
    await expect(garderEnvoi("SMS", "+14185551234", "Bonjour", { categorie: "CLIENT_RELATION" })).rejects.toThrow(/base indisponible/);
  });

  it("observation : JAMAIS d'erreur, quelle que soit la lecture qui échoue (lead, adresse, mode, journal)", async () => {
    const ctx = { categorie: "CLIENT_RELATION", leadId: "l1", automatique: true } as const;
    h.db.lead.findUnique.mockRejectedValue(new Error("lead illisible"));
    await expect(garderEnvoi("SMS", "+14185551234", "Prix : 500 $", ctx)).resolves.toBeUndefined();
    h.db.lead.findUnique.mockResolvedValue(null);
    h.db.client.findFirst.mockRejectedValue(new Error("client illisible"));
    await expect(garderEnvoi("COURRIEL", "julie@x.ca", "Bonjour", ctx)).resolves.toBeUndefined();
    // Réglage du mode illisible → observation par défaut, l'envoi passe malgré un refus.
    oublierModeGarde();
    h.db.client.findFirst.mockResolvedValue(null);
    h.db.desabonnementContact.findFirst.mockResolvedValue({ createdAt: new Date(Date.now() - 3600_000) });
    h.modeIllisible = true;
    await expect(garderEnvoi("SMS", "+14185551234", "Bonjour", ctx)).resolves.toBeUndefined();
    expect(h.journal.warn.mock.calls.some((c) => String(c[0]).includes("aurait refusé (DESABONNE)"))).toBe(true);
    h.modeIllisible = false;
    // Le journal lui-même en panne : toujours rien de levé.
    oublierModeGarde();
    h.journal.warn.mockImplementation(() => { throw new Error("journal en panne"); });
    await expect(garderEnvoi("SMS", "+14185551234", "Bonjour", ctx)).resolves.toBeUndefined();
    h.db.desabonnementContact.findFirst.mockRejectedValue(new Error("base indisponible"));
    await expect(garderEnvoi("SMS", "+14185551234", "Bonjour", ctx)).resolves.toBeUndefined();
  });

  it("refusEnvoi donne la raison sans tenir compte du mode", async () => {
    h.db.desabonnementContact.findFirst.mockResolvedValue({ createdAt: new Date(Date.now() - 3600_000) });
    await expect(refusEnvoi("SMS", "+14185551234", "Bonjour", { categorie: "PARTENAIRE" })).resolves.toBe("DESABONNE");
    await expect(refusEnvoi("SMS", "+14185551234", "Bonjour", { categorie: "INTERNE" })).resolves.toBeNull();
  });
});

describe("garderEnvoi — défaut d'une autre compagnie (audit 2e organisation, M16)", () => {
  beforeEach(() => {
    oublierModeGarde();
    h.mode = null;
    h.modeIllisible = false;
    for (const m of Object.values(h.db)) for (const f of Object.values(m)) (f as ReturnType<typeof vi.fn>).mockReset().mockResolvedValue(null);
  });

  it("défaut : observation pour l'opératrice, bloquant pour toute autre compagnie", async () => {
    const { ORG_OPERATEUR_ID } = await import("@/lib/organisation/parametres");
    expect(modeParDefaut(ORG_OPERATEUR_ID)).toBe("observation");
    expect(modeParDefaut("org_principale")).toBe("observation");
    expect(modeParDefaut("org_b")).toBe("bloquant");
    expect(await modeGarde("org_principale")).toBe("observation");
    expect(await modeGarde("org_b")).toBe("bloquant");
  });

  it("autre compagnie sans réglage : numéro désabonné → EnvoiRefuse ; réglage « observation » posé → passe", async () => {
    h.db.desabonnementContact.findFirst.mockResolvedValue({ createdAt: new Date(Date.now() - 3600_000) });
    await expect(garderEnvoi("SMS", "+14185551234", "Bonjour", { categorie: "CLIENT_RELATION" }, "org_b")).rejects.toBeInstanceOf(EnvoiRefuse);
    oublierModeGarde();
    h.mode = "observation";
    await expect(garderEnvoi("SMS", "+14185551234", "Bonjour", { categorie: "CLIENT_RELATION" }, "org_b")).resolves.toBeUndefined();
  });

  it("autre compagnie, réglage illisible : bloquant (jamais observation par accident)", async () => {
    h.modeIllisible = true;
    expect(await modeGarde("org_b")).toBe("bloquant");
  });
});
