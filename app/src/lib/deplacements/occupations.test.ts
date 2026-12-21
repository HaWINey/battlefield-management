/**
 * L2A-16 / L2A-19 — un RDV fait (ou client absent) dont la date reste sur la fiche du lead ne sort qu'une fois.
 */
import { describe, expect, it, vi } from "vitest";

const QUAND = new Date("2031-03-12T15:00:00.000Z");
const h = vi.hoisted(() => ({ appts: [] as unknown[], leads: [] as unknown[] }));

vi.mock("@/lib/organisation/db", () => ({
  prismaOrg: async () => ({
    db: {
      appointment: { findMany: async () => h.appts },
      lead: { findMany: async () => h.leads },
      client: { findMany: async () => [] },
      referrer: { findMany: async () => [] },
      sousTraitant: { findMany: async () => [] },
    },
  }),
}));
vi.mock("@/lib/agenda/serveur", () => ({ chargerEvenementsAgenda: async () => [] }));
vi.mock("./geo", () => ({ positionAdresse: async () => null, positionDe: async () => null }));

import { chargerOccupations, rdvFicheDejaRendezVous } from "./occupations";

const LEAD = { id: "l1", title: "Tremblay", assignedToId: null, lat: null, lng: null, address: null, city: null, phone: null };

describe("rdvFicheDejaRendezVous", () => {
  it("rendez-vous confirmé (même à une autre heure) → déjà représenté", () => {
    expect(rdvFicheDejaRendezVous(QUAND, [{ statut: "CONFIRME", dateHeure: new Date(QUAND.getTime() + 86_400_000) }])).toBe(true);
  });
  it("fait ou client absent à la même heure → déjà représenté", () => {
    expect(rdvFicheDejaRendezVous(QUAND, [{ statut: "COMPLETE", dateHeure: QUAND }])).toBe(true);
    expect(rdvFicheDejaRendezVous(QUAND, [{ statut: "NO_SHOW", dateHeure: QUAND }])).toBe(true);
  });
  it("annulé, ou fait à une autre date → la date de la fiche reste une occupation", () => {
    expect(rdvFicheDejaRendezVous(QUAND, [{ statut: "ANNULE", dateHeure: QUAND }])).toBe(false);
    expect(rdvFicheDejaRendezVous(QUAND, [{ statut: "COMPLETE", dateHeure: new Date("2030-01-01T15:00:00Z") }])).toBe(false);
    expect(rdvFicheDejaRendezVous(QUAND, [])).toBe(false);
  });
});

describe("chargerOccupations", () => {
  it("RDV COMPLETE dont la date est encore sur la fiche → une seule occupation", async () => {
    h.appts = [{ id: "a1", leadId: "l1", statut: "COMPLETE", type: "VISITE_SOUMISSION", dateHeure: QUAND, dureeMin: 30, adresse: null, assigneeId: null, lead: LEAD }];
    h.leads = [{ ...LEAD, rdvAt: QUAND, rdvType: "Visite", appointments: [{ statut: "COMPLETE", dateHeure: QUAND }] }];
    const occ = await chargerOccupations(new Date(QUAND.getTime() - 86_400_000), new Date(QUAND.getTime() + 86_400_000), { positions: false });
    expect(occ).toHaveLength(1);
    expect(occ[0].source).toBe("appointment");
  });

  it("RDV de fiche sans rendez-vous → toujours une occupation", async () => {
    h.appts = [];
    h.leads = [{ ...LEAD, rdvAt: QUAND, rdvType: "Appel", appointments: [] }];
    const occ = await chargerOccupations(new Date(QUAND.getTime() - 86_400_000), new Date(QUAND.getTime() + 86_400_000), { positions: false });
    expect(occ.map((o) => o.source)).toEqual(["leadRdv"]);
  });
});
