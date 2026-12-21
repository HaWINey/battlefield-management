import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: vi.fn() }));
vi.mock("@/lib/gmail", () => ({ getBusySlots: vi.fn() }));
import { reglesPourType, elargirOccupations, demainQuebecCle, TAMPON_RDV_MIN } from "./availability";

const r = (typeRdv: string, jour = 1) => ({ id: `${typeRdv}${jour}`, jourSemaine: jour, heureDebut: "08:00", heureFin: "20:00", typeRdv });

describe("disponibilités par type", () => {
  it("appel : plages « appel » si elles existent, sinon « tous »", () => {
    expect(reglesPourType([r("tous"), r("appel")], "appel").map((x) => x.id)).toEqual(["appel1"]);
    expect(reglesPourType([r("tous")], "appel").map((x) => x.id)).toEqual(["tous1"]);
  });
  it("visite : ignore les heures d'appel", () => {
    expect(reglesPourType([r("tous"), r("appel")], "visite").map((x) => x.id)).toEqual(["tous1"]);
  });
  it("battement de 30 min avant et après", () => {
    expect(TAMPON_RDV_MIN).toBe(30);
    const [b] = elargirOccupations([{ start: new Date("2026-11-24T15:00:00Z"), end: new Date("2026-11-24T15:30:00Z") }]);
    expect(b.start.toISOString()).toBe("2026-11-24T14:30:00.000Z");
    expect(b.end.toISOString()).toBe("2026-11-24T16:00:00.000Z");
  });
  it("demain à Québec (vendredi 20 nov. 15 h → samedi 21)", () => {
    expect(demainQuebecCle(new Date("2026-11-20T20:12:00Z"))).toBe("2026-11-21");
    // 22 h 30 à Québec = 03 h 30 UTC le lendemain : toujours le 21
    expect(demainQuebecCle(new Date("2026-11-21T03:30:00Z"))).toBe("2026-11-21");
  });
});
