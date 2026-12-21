import { describe, expect, it, vi } from "vitest";
import { convertirPlaces, rechercherPlaces, villeDepuisAdresse } from "./google-places";

const place = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  displayName: { text: `Studio ${id}` },
  formattedAddress: "123 rue Saint-Jean, Québec, QC G1R 1N4, Canada",
  nationalPhoneNumber: "(418) 555-0101",
  websiteUri: `https://${id}.exemple.test/`,
  businessStatus: "OPERATIONAL",
  ...extra,
});

function reponse(json: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => json } as unknown as Response;
}

describe("villeDepuisAdresse", () => {
  it("extrait la ville d'une adresse Google", () => {
    expect(villeDepuisAdresse("123 rue Saint-Jean, Québec, QC G1R 1N4, Canada")).toBe("Québec");
    expect(villeDepuisAdresse("5 av. des Pins, Lévis, QC G6V 1A1, Canada")).toBe("Lévis");
    expect(villeDepuisAdresse("Saint-Augustin-de-Desmaures, QC, Canada")).toBe("Saint-Augustin-de-Desmaures");
    expect(villeDepuisAdresse(null)).toBeNull();
  });
});

describe("convertirPlaces", () => {
  it("garde les champs utiles et écarte les commerces fermés définitivement", () => {
    const r = convertirPlaces({ places: [place("a"), place("b", { businessStatus: "CLOSED_PERMANENTLY" }), { id: "c" }] });
    expect(r).toEqual([
      { placeId: "a", nom: "Studio a", adresse: "123 rue Saint-Jean, Québec, QC G1R 1N4, Canada", ville: "Québec", telephone: "(418) 555-0101", site: "https://a.exemple.test/" },
    ]);
  });
});

describe("rechercherPlaces", () => {
  it("suit les pages jusqu'au maximum demandé et compte chaque appel AVANT de le faire", async () => {
    const fetchFn = vi.fn()
      .mockResolvedValueOnce(reponse({ places: [place("a")], nextPageToken: "p2" }))
      .mockResolvedValueOnce(reponse({ places: [place("b")], nextPageToken: "p3" }));
    const avantAppel = vi.fn().mockResolvedValue(true);
    const r = await rechercherPlaces({ requete: "designer Québec", cle: "k", pagesMax: 2, avantAppel, fetchFn });
    expect(r.places.map((p) => p.placeId)).toEqual(["a", "b"]);
    expect(r.appels).toBe(2);
    expect(avantAppel).toHaveBeenCalledTimes(2);
    const corps2 = JSON.parse(fetchFn.mock.calls[1][1].body);
    expect(corps2.pageToken).toBe("p2");
    expect(fetchFn.mock.calls[0][1].headers["X-Goog-Api-Key"]).toBe("k");
  });

  it("plafond atteint → aucun appel à Google", async () => {
    const fetchFn = vi.fn();
    const r = await rechercherPlaces({ requete: "x y z", cle: "k", pagesMax: 3, avantAppel: async () => false, fetchFn });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(r).toEqual({ places: [], appels: 0, arretQuota: true });
  });

  it("ne dépasse jamais 3 pages, même si on en demande plus", async () => {
    const fetchFn = vi.fn().mockResolvedValue(reponse({ places: [place("a")], nextPageToken: "encore" }));
    const r = await rechercherPlaces({ requete: "x y z", cle: "k", pagesMax: 10, avantAppel: async () => true, fetchFn });
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(r.appels).toBe(3);
  });

  it("erreur de Google → message clair", async () => {
    const fetchFn = vi.fn().mockResolvedValue(reponse({ error: { message: "API key not valid" } }, 400));
    await expect(rechercherPlaces({ requete: "x y z", cle: "k", pagesMax: 1, avantAppel: async () => true, fetchFn }))
      .rejects.toThrow(/400.*API key not valid/);
  });
});
