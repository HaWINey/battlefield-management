import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./client", () => ({ telechargerTransactions: vi.fn() }));
vi.mock("@/lib/accounting/bank", () => ({ importerTransactionsBanque: vi.fn(async () => ({ ajoutees: 2, ignorees: 1 })) }));
vi.mock("@/lib/banque/rapprochement", () => ({ rapprocherCompte: vi.fn(async () => ({ examinees: 2, liees: 1, proposees: 0, aClasser: 1 })) }));
vi.mock("@/lib/journal", () => ({ journal: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }, ignorerErreur: () => () => undefined }));

import { HEURE_ALERTE, HEURE_IMPORT, REPRISE_MS, alerteDue, importDu, importerTransactionsAutoCore, panneDue } from "./import";
import { telechargerTransactions } from "./client";
import { importerTransactionsBanque } from "@/lib/accounting/bank";

const dbAvec = (comptes: unknown[]) => ({ bankAccount: { findMany: vi.fn(async () => comptes) } }) as never;

describe("import automatique des transactions (plan 20)", () => {
  afterEach(() => { vi.clearAllMocks(); delete process.env.COMPTA_CHROME_ORG_ID; });

  it("une autre entreprise ne peut jamais tirer les transactions du poste local", async () => {
    process.env.COMPTA_CHROME_ORG_ID = "org_principale";
    const db = dbAvec([{ id: "b1", sourceChrome: "accesd", refExterne: "012345-EOP", dernierImport: null }]);
    const r = await importerTransactionsAutoCore(db, "org_b");
    expect(r.ok).toBe(false);
    expect(telechargerTransactions).not.toHaveBeenCalled();
  });

  it("n'importe que le compte relié : un folio inconnu du CRM est ignoré", async () => {
    process.env.COMPTA_CHROME_ORG_ID = "org_principale";
    const db = dbAvec([{ id: "b1", sourceChrome: "accesd", refExterne: "012345-EOP", dernierImport: null }]);
    vi.mocked(telechargerTransactions).mockResolvedValue({
      ok: true,
      comptes: [
        { refExterne: "012345-EOP", transactions: [{ refBanque: "r1", date: "2026-11-20", description: "x", montant: -1 }] },
        { refExterne: "130228-PCA", transactions: [{ refBanque: "r2", date: "2026-11-20", description: "autre entreprise", montant: -9 }] },
      ],
    });
    const r = await importerTransactionsAutoCore(db, "org_principale");
    expect(r).toMatchObject({ ok: true, ajoutees: 2, ignorees: 1 });
    expect(importerTransactionsBanque).toHaveBeenCalledTimes(1);
    expect(vi.mocked(importerTransactionsBanque).mock.calls[0][2]).toBe("b1");
  });

  it("session expirée : signalée, rien d'importé", async () => {
    process.env.COMPTA_CHROME_ORG_ID = "org_principale";
    const db = dbAvec([{ id: "b1", sourceChrome: "accesd", refExterne: "012345-EOP", dernierImport: new Date("2026-11-01") }]);
    vi.mocked(telechargerTransactions).mockResolvedValue({ ok: false, session: "expiree" });
    const r = await importerTransactionsAutoCore(db, "org_principale");
    expect(r.sessionsExpirees).toEqual(["accesd"]);
    expect(importerTransactionsBanque).not.toHaveBeenCalled();
    expect(vi.mocked(telechargerTransactions).mock.calls[0]).toEqual(["accesd", "2026-11-01"]);
  });

  it("maintenance de la banque : import incomplet, aucune alerte de session", async () => {
    process.env.COMPTA_CHROME_ORG_ID = "org_principale";
    const db = dbAvec([{ id: "b1", sourceChrome: "accesd", refExterne: "012345-EOP", dernierImport: null }]);
    vi.mocked(telechargerTransactions).mockResolvedValue({ ok: false, error: "maintenance" });
    const r = await importerTransactionsAutoCore(db, "org_principale");
    expect(r).toMatchObject({ ok: true, incomplet: true, sessionsExpirees: [] });
  });
});

describe("import quotidien : quand le tenter", () => {
  const t = 1_800_000_000_000;
  it("pas avant 6 h (heure de Québec)", () => expect(importDu({}, "2026-11-22", HEURE_IMPORT - 1, t)).toBe(false));
  it("à partir de 6 h, une fois par jour", () => {
    expect(importDu({}, "2026-11-22", HEURE_IMPORT, t)).toBe(true);
    expect(importDu({ lastRun: "2026-11-22" }, "2026-11-22", 15, t)).toBe(false);
    expect(importDu({ lastRun: "2026-11-21" }, "2026-11-22", 7, t)).toBe(true);
  });
  it("essai raté : repris après 1 h, pas avant", () => {
    expect(importDu({ lastTry: t - REPRISE_MS + 1000 }, "2026-11-22", 9, t)).toBe(false);
    expect(importDu({ lastTry: t - REPRISE_MS - 1000 }, "2026-11-22", 9, t)).toBe(true);
  });
  it("alerte de session expirée : jamais avant 8 h, une seule fois par jour", () => {
    expect(alerteDue({}, "2026-11-22", HEURE_ALERTE - 1)).toBe(false);
    expect(alerteDue({}, "2026-11-22", HEURE_ALERTE)).toBe(true);
    expect(alerteDue({ alerteLe: "2026-11-22" }, "2026-11-22", 14)).toBe(false);
    expect(alerteDue({ alerteLe: "2026-11-21" }, "2026-11-22", 9)).toBe(true);
  });
  it("panne muette : avis après 2 jours sans import réussi, une fois par jour, jamais avant 8 h", () => {
    expect(panneDue({ lastRun: "2026-11-27" }, "2026-11-28", 9)).toBe(false);
    expect(panneDue({ lastRun: "2026-11-27" }, "2026-11-29", 9)).toBe(true);
    expect(panneDue({ lastRun: "2026-11-27" }, "2026-11-29", HEURE_ALERTE - 1)).toBe(false);
    expect(panneDue({ lastRun: "2026-11-27", alerteLe: "2026-11-29" }, "2026-11-29", 9)).toBe(false);
    expect(panneDue({}, "2026-11-29", 9)).toBe(false);
  });
});
