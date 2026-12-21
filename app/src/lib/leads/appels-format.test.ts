import { describe, expect, it } from "vitest";
import { libelleAppels, quandAppel } from "./appels-format";

const maintenant = new Date("2026-11-25T20:00:00Z"); // 15 h à Québec

describe("appels sans réponse : affichage", () => {
  it("aujourd'hui / hier / date, en heure de Québec", () => {
    expect(quandAppel("2026-11-25T19:05:00Z", maintenant)).toBe("aujourd'hui 14 h 05");
    expect(quandAppel("2026-11-24T14:30:00Z", maintenant)).toBe("hier 9 h 30");
    expect(quandAppel("2026-11-20T19:05:00Z", maintenant)).toBe("ven. 20 nov.");
  });
  it("tard le soir à Québec = même jour à Québec (pas le lendemain UTC)", () => {
    expect(quandAppel("2026-11-25T03:30:00Z", new Date("2026-11-25T04:00:00Z"))).toBe("aujourd'hui 22 h 30");
  });
  it("singulier / pluriel", () => {
    expect(libelleAppels({ n: 1, dernier: "2026-11-25T19:05:00Z" }, maintenant)).toBe("1 appel · dernier aujourd'hui 14 h 05");
    expect(libelleAppels({ n: 3, dernier: "2026-11-24T14:30:00Z" }, maintenant)).toBe("3 appels · dernier hier 9 h 30");
  });
});
