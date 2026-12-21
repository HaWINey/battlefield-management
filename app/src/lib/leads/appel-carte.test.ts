import { describe, expect, it, vi } from "vitest";

const { groupBy } = vi.hoisted(() => ({ groupBy: vi.fn() }));
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: async () => ({ db: { leadMessage: { groupBy } } }) }));
vi.mock("@/lib/organisation/contexte", () => ({ getOrgId: async () => "org_test" }));

import { derniersTextosSortants, infoAppelCarte, type LeadPourCarte } from "./appel-carte";

const lead = (o: Partial<LeadPourCarte> = {}): LeadPourCarte => ({
  id: "l1",
  title: "Cuisine Tremblay",
  phone: "418 555-1234",
  stage: "NOUVEAU",
  optOut: false,
  address: "12 rue des Érables",
  city: "Lévis",
  contacts: [{ nom: "Julie Tremblay", email: null }],
  categorieTravaux: { libelle: "Cuisine" },
  ...o,
});
const ctx = { appelsSansReponse: 2, signature: "Exemple", dernierTextoSortant: "2026-12-17T15:00:00.000Z" };

describe("bouton Appeler des cartes du tableau (L4-02)", () => {
  it("mêmes champs que la fiche pour la fenêtre « Résultat de l'appel »", () => {
    expect(infoAppelCarte(lead(), ctx)).toEqual({
      id: "l1",
      nom: "Cuisine Tremblay",
      telephone: "418 555-1234",
      etape: "NOUVEAU",
      appelsSansReponse: 2,
      prenom: "Julie",
      typeTravaux: "Cuisine",
      signature: "Exemple",
      optOut: false,
      dernierTextoSortant: "2026-12-17T15:00:00.000Z",
      hasEmail: false,
      defaultEndroit: "12 rue des Érables, Lévis",
    });
  });

  it("aucun numéro : pas de bouton", () => {
    expect(infoAppelCarte(lead({ phone: null }), ctx)).toBeNull();
    expect(infoAppelCarte(lead({ phone: "  " }), ctx)).toBeNull();
  });

  it("lead signé, en chantier, fini ou perdu : pas de bouton", () => {
    for (const stage of ["GAGNE", "EN_COURS", "FINI", "PERDU"] as const) expect(infoAppelCarte(lead({ stage }), ctx)).toBeNull();
    expect(infoAppelCarte(lead({ stage: "A_RELANCER" }), ctx)).not.toBeNull();
  });

  it("courriel d'un contact = hasEmail ; sans contact ni adresse : champs vides", () => {
    expect(infoAppelCarte(lead({ contacts: [{ nom: "A", email: "a@b.c" }] }), ctx)?.hasEmail).toBe(true);
    const r = infoAppelCarte(lead({ contacts: [], address: null, city: null, categorieTravaux: null }), ctx);
    expect(r).toMatchObject({ prenom: "", defaultEndroit: "", typeTravaux: null, hasEmail: false });
  });

  it("dernier texto parti par lead, une requête ; aucun lead = aucune requête", async () => {
    groupBy.mockResolvedValueOnce([{ leadId: "l1", _max: { createdAt: new Date("2026-12-17T15:00:00Z") } }]);
    const m = await derniersTextosSortants(["l1", "l2"]);
    expect(m.get("l1")).toBe("2026-12-17T15:00:00.000Z");
    expect(m.has("l2")).toBe(false);
    expect(groupBy).toHaveBeenCalledWith(expect.objectContaining({ by: ["leadId"], where: expect.objectContaining({ direction: "OUTBOUND", channel: { not: "EMAIL" } }) }));
    groupBy.mockClear();
    expect((await derniersTextosSortants([])).size).toBe(0);
    expect(groupBy).not.toHaveBeenCalled();
  });
});
