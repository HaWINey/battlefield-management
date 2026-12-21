import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  db: {
    referrer: { findMany: vi.fn(), findFirst: vi.fn(), update: vi.fn(), count: vi.fn() },
    scheduledJob: { update: vi.fn(), count: vi.fn(), create: vi.fn() },
  },
}));
vi.mock("@/lib/prisma", () => ({ prisma: h.db }));
vi.mock("@/lib/scrapers/courtiers", () => ({ importerCourtiersDepuisSites: vi.fn() }));

import { choisirCourriel, courrielPlausible, traiterRechercheCourriels } from "./partenaires-web";

beforeEach(() => vi.resetAllMocks());

describe("choisirCourriel", () => {
  it("préfère le courriel du domaine du site", () => {
    expect(choisirCourriel(["autre@gmail.com", "info@studio.ca"], "https://www.studio.ca/")).toBe("info@studio.ca");
    expect(choisirCourriel(["julie@gmail.com"], "https://studio.ca")).toBe("julie@gmail.com");
    expect(choisirCourriel([], "https://studio.ca")).toBeNull();
  });

  // Cas RÉELS vus le 2026-10-31 sur des sites de designers trouvés par Google.
  it("site Wix : les clés techniques Sentry ne sont jamais prises pour un courriel", () => {
    const wix = [
      "605a7baede844d278b89dc95ae0a9123@sentry-next.wixpress.com",
      "8eb368c655b84e029ed79ad7a5c1718e@sentry.wixpress.com",
      "d2a2b3c4e5f60718293a4b5c6d7e8f90@sentry.io",
    ];
    expect(choisirCourriel(wix, "https://atelier-design-exemple.ca/")).toBeNull();
    expect(choisirCourriel([...wix, "contact@studio-essai.ca"], "https://atelier-design-exemple.ca/")).toBe("contact@studio-essai.ca");
  });

  it("l'adresse d'exemple d'un formulaire est écartée même si elle vient en premier", () => {
    expect(choisirCourriel(["exemple@domaine.com", "info@studio-designer-essai.ca"], "https://studio-designer-essai.ca")).toBe("info@studio-designer-essai.ca");
    expect(choisirCourriel(["votre.nom@domaine.com"], "https://studio.ca")).toBeNull();
  });

  it("fiche d'annuaire (411habitation) : le courriel propre de l'entreprise est gardé", () => {
    expect(choisirCourriel(["info@designer-essai.ca"], "https://411habitation.com/design-interieur-decorateur/designer-essai")).toBe("info@designer-essai.ca");
  });

  it("courrielPlausible : vrais contacts gardés, techniques et modèles refusés", () => {
    for (const ok of ["info@studio.ca", "julie.design@gmail.com", "courriel@entreprise.ca", "nomade@studio.ca"]) expect(courrielPlausible(ok)).toBe(true);
    for (const non of ["abcdef0123456789abcd@exemple.ca", "x@sentry.io", "exemple@domaine.com", "john.doe@example.com", "your@yourdomain.com", "a@b"]) expect(courrielPlausible(non)).toBe(false);
  });
});

describe("traiterRechercheCourriels", () => {
  it("pose le courriel trouvé, marque le site vérifié, et termine quand il n'en reste plus", async () => {
    h.db.referrer.findMany.mockResolvedValue([{ id: "r1", website: "https://studio.ca" }, { id: "r2", website: "https://vide.ca" }]);
    h.db.referrer.findFirst.mockResolvedValue(null);
    h.db.referrer.count.mockResolvedValue(0);
    const chercher = vi.fn()
      .mockResolvedValueOnce([{ email: "info@studio.ca" }])
      .mockResolvedValueOnce([]);
    expect(await traiterRechercheCourriels({ id: "j" }, chercher)).toBe("termine");
    expect(h.db.referrer.update.mock.calls[0][0].data).toMatchObject({ email: "info@studio.ca" });
    expect(h.db.referrer.update.mock.calls[1][0].data.email).toBeUndefined();
    expect(h.db.referrer.update.mock.calls[1][0].data.webVerifieAt).toBeInstanceOf(Date);
  });

  it("courriel déjà présent dans Référencement → pas recopié (doublon)", async () => {
    h.db.referrer.findMany.mockResolvedValue([{ id: "r1", website: "https://studio.ca" }]);
    h.db.referrer.findFirst.mockResolvedValue({ id: "autre" });
    h.db.referrer.count.mockResolvedValue(0);
    await traiterRechercheCourriels({ id: "j" }, vi.fn().mockResolvedValue([{ email: "info@studio.ca" }]));
    expect(h.db.referrer.update.mock.calls[0][0].data.email).toBeUndefined();
  });

  it("site en erreur → marqué vérifié quand même (pas de boucle) ; il en reste → reporté et remis PENDING", async () => {
    h.db.referrer.findMany.mockResolvedValue([{ id: "r1", website: "https://panne.ca" }]);
    h.db.referrer.count.mockResolvedValue(4);
    expect(await traiterRechercheCourriels({ id: "j" }, vi.fn().mockRejectedValue(new Error("timeout")))).toBe("reporte");
    expect(h.db.referrer.update.mock.calls[0][0].data.webVerifieAt).toBeInstanceOf(Date);
    expect(h.db.scheduledJob.update.mock.calls[0][0].data.status).toBe("PENDING");
  });
});
