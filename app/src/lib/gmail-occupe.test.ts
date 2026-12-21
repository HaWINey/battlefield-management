/**
 * L2A-17 — événement Google → plage occupée (events.list remplace free/busy) : mêmes règles que free/busy, plus
 * l'identifiant de l'événement et la marque « RDV du CRM ».
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { plageOccupee } from "@/lib/gmail";

describe("plageOccupee", () => {
  it("événement à heures : plage, identifiant et marque CRM", () => {
    expect(
      plageOccupee({
        id: "g1",
        start: { dateTime: "2031-03-12T10:00:00-04:00" },
        end: { dateTime: "2031-03-12T10:30:00-04:00" },
        extendedProperties: { private: { crm: "1" } },
      }),
    ).toEqual({ start: new Date("2031-03-12T14:00:00Z"), end: new Date("2031-03-12T14:30:00Z"), eventId: "g1", crm: true });
  });

  it("journée entière : de minuit à minuit, heure de Québec", () => {
    expect(plageOccupee({ id: "c", start: { date: "2031-12-24" }, end: { date: "2031-12-25" } })).toEqual({
      start: new Date("2031-12-24T05:00:00Z"),
      end: new Date("2031-12-25T05:00:00Z"),
      eventId: "c",
    });
  });

  it("annulé, « disponible » ou refusé : pas occupé (comme free/busy)", () => {
    const base = { start: { dateTime: "2031-03-12T14:00:00Z" }, end: { dateTime: "2031-03-12T15:00:00Z" } };
    expect(plageOccupee({ ...base, status: "cancelled" })).toBeNull();
    expect(plageOccupee({ ...base, transparency: "transparent" })).toBeNull();
    expect(plageOccupee({ ...base, attendees: [{ self: true, responseStatus: "declined" }] })).toBeNull();
    expect(plageOccupee({ ...base, attendees: [{ self: false, responseStatus: "declined" }] })).not.toBeNull();
  });
});
