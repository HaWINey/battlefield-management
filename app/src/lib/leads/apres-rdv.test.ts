import { describe, expect, it, vi } from "vitest";

// Base simulée pour avancerApresRdv : findMany respecte orderBy (rdvAt) et take, comme Prisma.
type Candidat = { id: string; title: string; rdvAt: Date; appointments: { dureeMin: number; statut: string; dateHeure: Date }[] };
const h = vi.hoisted(() => ({ leads: [] as Candidat[], avances: [] as string[] }));
vi.mock("@/lib/organisation/db", () => ({
  prismaOrg: async () => ({
    db: {
      lead: {
        findMany: async (a: { orderBy?: { rdvAt: "asc" | "desc" }; take?: number }) => {
          let l = [...h.leads];
          if (a.orderBy?.rdvAt) l.sort((x, y) => (a.orderBy!.rdvAt === "desc" ? -1 : 1) * (x.rdvAt.getTime() - y.rdvAt.getTime()));
          if (a.take !== undefined) l = l.slice(0, a.take);
          return l;
        },
        updateMany: async (a: { where: { id: string } }) => {
          h.avances.push(a.where.id);
          return { count: 1 };
        },
      },
      activity: { create: async () => ({}) },
    },
  }),
}));
vi.mock("@/lib/organisation/contexte", () => ({ getOrgId: async () => "org_test" }));
vi.mock("@/lib/audit", () => ({ recordAudit: async () => undefined }));

import { avancerApresRdv, rdvDeLaFiche, rdvTermine } from "./apres-rdv";

const maintenant = new Date("2026-12-10T18:00:00Z");
const ilYa = (min: number) => new Date(maintenant.getTime() - min * 60_000);

describe("après le RDV → « Soumission à faire »", () => {
  it("une heure après l'heure du RDV : terminé", () => {
    expect(rdvTermine(ilYa(61), null, maintenant)).toBe(true);
    expect(rdvTermine(ilYa(30), null, maintenant)).toBe(false);
  });
  it("RDV plus long qu'une heure : attend sa fin", () => {
    expect(rdvTermine(ilYa(70), { dureeMin: 90, statut: "CONFIRME" }, maintenant)).toBe(false);
    expect(rdvTermine(ilYa(95), { dureeMin: 90, statut: "CONFIRME" }, maintenant)).toBe(true);
  });
  it("client absent, RDV annulé ou sans date : ne bouge pas", () => {
    expect(rdvTermine(ilYa(300), { dureeMin: 30, statut: "NO_SHOW" }, maintenant)).toBe(false);
    expect(rdvTermine(ilYa(300), { dureeMin: 30, statut: "ANNULE" }, maintenant)).toBe(false);
    expect(rdvTermine(null, null, maintenant)).toBe(false);
  });
});

describe("rdvDeLaFiche", () => {
  const A = { dateHeure: ilYa(300), statut: "COMPLETE", dureeMin: 30 };
  const B = { dateHeure: ilYa(100), statut: "ANNULE", dureeMin: 30 };
  it("le rendez-vous à l'heure de la fiche décide, même s'il n'est pas le plus récent", () => {
    expect(rdvDeLaFiche(ilYa(300), [B, A])).toBe(A);
  });
  it("aucun à la même heure : le plus récent ; aucun rendez-vous : null", () => {
    expect(rdvDeLaFiche(ilYa(50), [B, A])).toBe(B);
    expect(rdvDeLaFiche(ilYa(50), [])).toBeNull();
  });
});

describe("avancerApresRdv (L2A-08)", () => {
  it("60 candidats dont 55 « client absent » : les 5 RDV terminés sont traités", async () => {
    const vrai = new Date();
    const il = (min: number) => new Date(vrai.getTime() - min * 60_000);
    // Les 55 « client absent » sont les plus anciens en base et sortaient en premier (aucun tri, 50 places).
    h.leads = [
      ...Array.from({ length: 55 }, (_, i) => ({ id: `absent-${i}`, title: "A", rdvAt: il(10_000 + i), appointments: [{ dureeMin: 30, statut: "NO_SHOW", dateHeure: il(10_000 + i) }] })),
      ...Array.from({ length: 5 }, (_, i) => ({ id: `fait-${i}`, title: "F", rdvAt: il(120 + i), appointments: [{ dureeMin: 30, statut: "CONFIRME", dateHeure: il(120 + i) }] })),
    ];
    h.avances = [];
    expect(await avancerApresRdv(vrai)).toBe(5);
    expect(h.avances.sort()).toEqual(["fait-0", "fait-1", "fait-2", "fait-3", "fait-4"]);
  });
});
