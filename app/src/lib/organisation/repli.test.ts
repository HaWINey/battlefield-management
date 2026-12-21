import { afterEach, describe, expect, it, vi } from "vitest";

// Pas de session (webhook, script, job) : seule la règle du repli décide.
vi.mock("./session", () => ({ organisationDeLaSession: async () => null }));

import { avecOrganisation, getOrgId, organisationConnue, ContexteOrganisationManquant } from "./contexte";
import { journaliserRepli, modeRepli, oublierReplis, pileCourte } from "./repli";
import { ORG_OPERATEUR_ID } from "./parametres";

describe("repli implicite sur l'opératrice (audit 2e organisation, M3)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    oublierReplis();
  });

  it("mode : variable explicite, sinon strict en test et journal ailleurs (production, staging)", () => {
    expect(modeRepli({ ORG_REPLI_OPERATRICE: "strict" } as unknown as NodeJS.ProcessEnv)).toBe("strict");
    expect(modeRepli({ ORG_REPLI_OPERATRICE: " JOURNAL ", APP_ENV: "test" } as unknown as NodeJS.ProcessEnv)).toBe("journal");
    expect(modeRepli({ APP_ENV: "test" } as unknown as NodeJS.ProcessEnv)).toBe("strict");
    expect(modeRepli({ APP_ENV: "production" } as unknown as NodeJS.ProcessEnv)).toBe("journal");
    expect(modeRepli({ APP_ENV: "staging" } as unknown as NodeJS.ProcessEnv)).toBe("journal");
    expect(modeRepli({} as unknown as NodeJS.ProcessEnv)).toBe("journal");
    expect(modeRepli({ ORG_REPLI_OPERATRICE: "n'importe quoi" } as unknown as NodeJS.ProcessEnv)).toBe("journal");
  });

  it("strict : getOrgId() sans session ni avecOrganisation lève ContexteOrganisationManquant", async () => {
    vi.stubEnv("ORG_REPLI_OPERATRICE", "strict");
    await expect(getOrgId()).rejects.toBeInstanceOf(ContexteOrganisationManquant);
  });

  it("journal : rend l'opératrice comme avant ET écrit l'avertissement (une fois par pile)", async () => {
    vi.stubEnv("ORG_REPLI_OPERATRICE", "journal");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await getOrgId()).toBe(ORG_OPERATEUR_ID);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain("[organisation] repli implicite sur l'opératrice");
    const detail = warn.mock.calls[0][1] as { pile: string[] };
    expect(Array.isArray(detail.pile)).toBe(true);
  });

  it("avecOrganisation passe toujours avant le repli (aucun avertissement, même en strict)", async () => {
    vi.stubEnv("ORG_REPLI_OPERATRICE", "strict");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await avecOrganisation("org_b", () => getOrgId())).toBe("org_b");
    expect(await avecOrganisation(ORG_OPERATEUR_ID, () => getOrgId())).toBe(ORG_OPERATEUR_ID);
    expect(warn).not.toHaveBeenCalled();
  });

  it("organisationConnue : null sans session ni organisation imposée, sans repli ni avertissement", async () => {
    vi.stubEnv("ORG_REPLI_OPERATRICE", "journal");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await organisationConnue()).toBeNull();
    expect(await avecOrganisation("org_b", () => organisationConnue())).toBe("org_b");
    expect(warn).not.toHaveBeenCalled();
  });

  it("journaliserRepli : même pile une fois par 10 min, piles différentes chacune", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(journaliserRepli(["at a (src/x.ts:1:1)"], 0)).toBe(true);
    expect(journaliserRepli(["at a (src/x.ts:1:1)"], 60_000)).toBe(false);
    expect(journaliserRepli(["at b (src/y.ts:2:2)"], 60_000)).toBe(true);
    expect(journaliserRepli(["at a (src/x.ts:1:1)"], 11 * 60_000)).toBe(true);
    expect(warn).toHaveBeenCalledTimes(3);
  });

  it("pileCourte : chemins à partir de src/, sans les cadres du contexte ni de node_modules", () => {
    const pile = [
      "Error: x",
      "    at getOrgId (/app/src/lib/organisation/contexte.ts:45:17)",
      "    at prismaOrg (/app/src/lib/organisation/db.ts:11:9)",
      "    at POST (/app/src/app/api/webhooks/twilio-sms/route.ts:30:5)",
      "    at f (/app/node_modules/next/dist/server.js:1:1)",
    ].join("\n");
    expect(pileCourte(pile)).toEqual(["at prismaOrg (src/lib/organisation/db.ts:11:9)", "at POST (src/app/api/webhooks/twilio-sms/route.ts:30:5)"]);
  });
});
