import { describe, expect, it, beforeEach } from "vitest";
import { mesuresDe, noterAppel, resumer, viderMesures } from "./mesures";

const m = (outil: string, ms: number, octets = 100, ok = true, orgId = "a") => ({ orgId, outil, ms, octets, ok, le: Date.now() });

describe("mesures du connecteur", () => {
  beforeEach(viderMesures);
  it("résume par outil, le plus coûteux en temps total d'abord", () => {
    const r = resumer([m("get_quote", 10), m("get_quote", 30, 300, false), m("get_client", 100)]);
    expect(r.map((x) => x.outil)).toEqual(["get_client", "get_quote"]);
    expect(r[1]).toMatchObject({ appels: 2, echecs: 1, msMoyen: 20, msMax: 30, octetsMoyen: 200, octetsMax: 300 });
  });
  it("une entreprise ne voit que ses appels", () => {
    noterAppel(m("get_quote", 10, 100, true, "a"));
    noterAppel(m("get_client", 10, 100, true, "b"));
    expect(mesuresDe("a").parOutil.map((x) => x.outil)).toEqual(["get_quote"]);
    expect(mesuresDe("c").appels).toBe(0);
  });
  it("garde au plus 2 000 appels", () => {
    for (let i = 0; i < 2100; i++) noterAppel(m("x", 1));
    expect(mesuresDe("a").appels).toBe(2000);
  });
});
