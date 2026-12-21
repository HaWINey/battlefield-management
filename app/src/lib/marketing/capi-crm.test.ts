import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ETAPES_CAPI, configCapiCrm, corpsEvenement, decider, sansJeton, tropVieux, capiCrmActif, estLeadDeTest } from "./capi-crm";

describe("capi-crm", () => {
  it("lead_id écrit comme nombre exact (17 chiffres, sans arrondi)", () => {
    const c = corpsEvenement({ eventName: "RDV_booke", eventTime: new Date("2026-11-21T12:00:00Z"), metaLeadId: "12345678901234567" });
    expect(c).toContain('"lead_id":12345678901234567');
    const e = JSON.parse(c)[0];
    expect(e).toMatchObject({ event_name: "RDV_booke", event_time: 1795262400, action_source: "system_generated", custom_data: { event_source: "crm", lead_event_source: "Battlefield" } });
    expect(() => corpsEvenement({ eventName: "Lead", eventTime: new Date(), metaLeadId: "abc" })).toThrow();
  });
  it("réessais : temporaire → attente croissante, 4xx → échec, 2xx → envoyé ou test", () => {
    expect(decider(200, 0, false)).toEqual({ statut: "ENVOYE" });
    expect(decider(200, 0, true)).toEqual({ statut: "TEST" });
    expect(decider(503, 0, false)).toEqual({ statut: "EN_ATTENTE", dansMin: 1 });
    expect(decider(0, 2, false)).toEqual({ statut: "EN_ATTENTE", dansMin: 15 });
    expect(decider(429, 6, false)).toEqual({ statut: "ECHEC" });
    expect(decider(400, 0, false)).toEqual({ statut: "ECHEC" });
  });
  it("le jeton n'apparaît jamais dans le journal", () => {
    expect(sansJeton("erreur EAAabcdefghijklmnopqrstuvwxyz123 et monjeton", "monjeton")).toBe("erreur *** et ***");
  });
  it("7 jours au plus", () => {
    const m = new Date("2026-11-21T00:00:00Z");
    expect(tropVieux(new Date("2026-11-13T00:00:00Z"), m)).toBe(true);
    expect(tropVieux(new Date("2026-11-15T00:00:00Z"), m)).toBe(false);
  });
  it("interrupteur coupé par défaut ; dataset = pixel si META_DATASET_ID vide", () => {
    expect(capiCrmActif({ META_PIXEL_ID: "1", META_CAPI_TOKEN: "t" })).toBe(false);
    expect(capiCrmActif({ META_CAPI_ENABLED: "true", META_PIXEL_ID: "1", META_CAPI_TOKEN: "t" })).toBe(true);
    expect(configCapiCrm({ META_DATASET_ID: "9", META_PIXEL_ID: "1" }).datasetId).toBe("9");
  });
  it("même table d'étapes que la fonction SQL du déclencheur (dernière version)", () => {
    const sql = readFileSync(join(__dirname, "../../../prisma/migrations/20261203180000_etape_proposition_3d/migration.sql"), "utf8");
    const paires = [...sql.matchAll(/WHEN '([A-Z0-9_]+)'\s+THEN '([A-Za-z0-9_]+)'/g)].map((m) => [m[1], m[2]]);
    expect(Object.fromEntries(paires)).toEqual(ETAPES_CAPI);
  });
  it("leads de test Meta ignorés", () => {
    expect(estLeadDeTest("<test lead: dummy data for full_name>")).toBe(true);
    expect(estLeadDeTest("<Test Lead: x>")).toBe(true);
    expect(estLeadDeTest("Julie <test lead")).toBe(false);
    expect(estLeadDeTest(null)).toBe(false);
  });
});
