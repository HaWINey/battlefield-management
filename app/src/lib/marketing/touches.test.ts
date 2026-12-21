/** Touches des leads (L2A-37) : attribution dernier / premier contact et lecture des paramètres de visite (code pur). */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/organisation/db", () => ({ prismaOrg: async () => ({ orgId: "org_principale", db: {} }) }));

import { attribuer, attributionDepuis, type ToucheLue } from "./touches";

const t = (leadId: string, iso: string, source: string, metaAdId: string | null = null): ToucheLue => ({
  leadId, date: new Date(iso), source, canal: null, metaAdId, metaCampaignId: null, gclid: null,
});

const debut = new Date("2026-12-01T05:00:00Z");
const fin = new Date("2026-12-16T05:00:00Z");

describe("attribuer", () => {
  it("site il y a 45 jours puis pub Meta hier : dernier contact = la pub", () => {
    const r = attribuer([t("L1", "2026-10-31T15:00:00Z", "WEB"), t("L1", "2026-12-14T15:00:00Z", "PUBLICITE", "AD1")], debut, fin);
    expect(r.get("L1")).toMatchObject({ source: "PUBLICITE", metaAdId: "AD1" });
  });
  it("premier contact : la touche d'origine, comptée seulement si elle tombe dans la période", () => {
    const touches = [t("L1", "2026-10-31T15:00:00Z", "WEB"), t("L1", "2026-12-14T15:00:00Z", "PUBLICITE", "AD1"), t("L2", "2026-12-02T15:00:00Z", "TELEPHONE")];
    const r = attribuer(touches, debut, fin, "premier");
    expect(r.has("L1")).toBe(false);
    expect(r.get("L2")?.source).toBe("TELEPHONE");
  });
  it("plusieurs touches dans la période : une seule par lead, la plus récente", () => {
    const r = attribuer([t("L1", "2026-12-02T15:00:00Z", "WEB"), t("L1", "2026-12-10T15:00:00Z", "TELEPHONE"), t("L1", "2026-12-05T15:00:00Z", "PUBLICITE")], debut, fin);
    expect(r.size).toBe(1);
    expect(r.get("L1")?.source).toBe("TELEPHONE");
  });
  it("hors période : rien", () => {
    expect(attribuer([t("L1", "2026-12-16T05:00:00Z", "WEB")], debut, fin).size).toBe(0);
  });
});

describe("attributionDepuis", () => {
  it("lit utm_* et gclid sous « attribution » ou à plat", () => {
    expect(attributionDepuis({ attribution: { utm_source: "facebook", gclid: "abc", fbclid: "x" } })).toEqual({ gclid: "abc", utm: { utm_source: "facebook" } });
    expect(attributionDepuis({ utm_campaign: "cuisine" })).toEqual({ gclid: null, utm: { utm_campaign: "cuisine" } });
    expect(attributionDepuis(null)).toEqual({ gclid: null, utm: null });
  });
});
