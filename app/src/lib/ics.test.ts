/**
 * L2A-16 — flux iCal : événement journée entière en VALUE=DATE (jours de Québec), les autres en heure UTC.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prismaPlateforme: {} }));
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: async () => ({}) }));
vi.mock("@/lib/reglages", () => ({ idReglage: () => ({}) }));

import { buildIcs } from "./ics";

const IDENTITE = { nom: "Exemple", site: "exemple.ca" };

describe("buildIcs", () => {
  it("journée entière : DTSTART / DTEND en VALUE=DATE, fin exclusive", () => {
    // Congé du 24 au 26 décembre 2031 (heure de Québec, UTC-5) : minuit du 24 → minuit du 27.
    const debut = new Date("2031-12-24T05:00:00.000Z");
    const ics = buildIcs([{ uid: "c1", start: debut, durationMin: 3 * 24 * 60, summary: "Congé", journeeEntiere: true }], IDENTITE);
    expect(ics).toContain("DTSTART;VALUE=DATE:20311224");
    expect(ics).toContain("DTEND;VALUE=DATE:20311227");
    expect(ics).not.toMatch(/DTSTART:2031/);
  });

  it("journée entière en été (UTC-4) : même jour civil", () => {
    const debut = new Date("2031-07-02T04:00:00.000Z");
    const ics = buildIcs([{ uid: "c2", start: debut, durationMin: 24 * 60, summary: "Fête", journeeEntiere: true }], IDENTITE);
    expect(ics).toContain("DTSTART;VALUE=DATE:20310702");
    expect(ics).toContain("DTEND;VALUE=DATE:20310703");
  });

  it("événement à heure fixe : DTSTART / DTEND en UTC", () => {
    const ics = buildIcs([{ uid: "r1", start: new Date("2031-03-12T15:00:00.000Z"), durationMin: 30, summary: "📍 Visite — X" }], IDENTITE);
    expect(ics).toContain("DTSTART:20310312T150000Z");
    expect(ics).toContain("DTEND:20310312T153000Z");
    expect(ics).toContain("UID:r1@exemple");
  });
});
