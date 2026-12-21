import { describe, expect, it } from "vitest";
import type { Item } from "./bilan";
import { avancerFile, extraireFile, garderPourFile, lireListeFile } from "./file";

const it_ = (id: string, leadId?: string): Item => ({ id, leadId, titre: id, pourquoi: "", score: 0, href: "/", actions: [] });

describe("file du jour (L4-07)", () => {
  const bilan = {
    urgent: [it_("msg:a", "a"), it_("rdv-client:c1"), it_("todo:t1", "b")],
    aContacter: [it_("contact:b", "b"), it_("contact:c", "c")],
  };
  it("ordre du Bilan (urgent puis à contacter), leads seulement, un lead une fois", () => {
    expect(extraireFile(bilan).map((e) => e.leadId)).toEqual(["a", "b", "c"]);
    expect(extraireFile(bilan, "urgent").map((e) => e.leadId)).toEqual(["a", "b"]);
    expect(extraireFile(bilan, "aContacter").map((e) => e.id)).toEqual(["contact:b", "contact:c"]);
  });
  it("liste lue de l'adresse : défaut tout", () => {
    expect(lireListeFile("urgent")).toBe("urgent");
    expect(lireListeFile("n'importe")).toBe("tout");
    expect(lireListeFile(undefined)).toBe("tout");
  });
  it("archivé, désabonné ou bidon : hors de la file", () => {
    const l = { title: "Cuisine — Jean Tremblay", description: "Refaire la cuisine", details: null, phone: "4185551234", archivedAt: null, optOut: false };
    expect(garderPourFile(l)).toBe(true);
    expect(garderPourFile({ ...l, archivedAt: new Date() })).toBe(false);
    expect(garderPourFile({ ...l, optOut: true })).toBe(false);
    expect(garderPourFile({ ...l, title: "Test lead" })).toBe(false);
    expect(garderPourFile(null)).toBe(false);
  });
  it("fait = retiré ; passer = remis en fin de file", () => {
    expect(avancerFile(["a", "b", "c"], "fait")).toEqual(["b", "c"]);
    expect(avancerFile(["a", "b", "c"], "passe")).toEqual(["b", "c", "a"]);
    expect(avancerFile([], "passe")).toEqual([]);
  });
});
