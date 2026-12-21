/**
 * Suivi automatique des partenaires : plage d'envoi (heure de Québec, jours
 * ouvrables), arrêts (désabonné, intéressé, sans courriel), garde-fou adresse
 * postale, échecs d'envoi bornés, statut Contacté après le 1er courriel.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    db: {
      scheduledJob: { create: fn(), createMany: fn(), update: fn(), updateMany: fn(), count: fn() },
      referrer: { findUnique: fn(), update: fn() },
      auditLog: { create: fn() },
    },
    sendEmail: fn(),
    alerterBug: fn(),
  };
});

vi.mock("@/lib/prisma", () => ({ prisma: h.db }));
vi.mock("@/lib/organisation/parametres", async () => {
  const { IDENTITE_OPERATRICE } = await import("@/lib/organisation/identites.test.data");
  return { getIdentite: async () => IDENTITE_OPERATRICE, ORG_OPERATEUR_ID: "org_principale", viderCacheIdentite: () => {} };
});
vi.mock("@/lib/gmail", () => ({ sendEmail: h.sendEmail }));
vi.mock("@/lib/notify-admin", async (orig) => ({ ...(await orig<typeof import("@/lib/notify-admin")>()), alerterBug: h.alerterBug }));

import {
  dansPlageEnvoi,
  planifierSuivisPartenaire,
  prochainePlage,
  traiterSuiviPartenaire,
} from "@/lib/actions/partenaire-followup";
import { EnvoiRefuse } from "@/lib/envoi/erreurs";

// Mardi 3 novembre 2026 : 15 h UTC = 10 h à Québec (HNE, après le changement d'heure).
const MARDI_10H = new Date("2026-11-03T15:00:00Z");
// Samedi 31 octobre 2026, 14 h UTC = 10 h HAE.
const SAMEDI = new Date("2026-10-31T14:00:00Z");

function partenaire(over: Record<string, unknown> = {}) {
  return {
    id: "ref1",
    nom: "Julie Tremblay",
    type: "Designer intérieur",
    agence: null,
    email: "julie@exemple.test",
    emailOptOut: false,
    statut: "NOUVEAU",
    ...over,
  };
}

const job = (etape = "j0", tentatives?: number) => ({ id: "job1", payload: { referrerId: "ref1", etape, tentatives } });

beforeEach(() => {
  vi.resetAllMocks();
  process.env.ADRESSE_POSTALE_OPERATRICE = "1 rue Exemple, Québec QC G1A 1A1";
  process.env.AUTH_SECRET = "secret-de-test";
  h.db.scheduledJob.updateMany.mockResolvedValue({ count: 0 });
  h.db.auditLog.create.mockResolvedValue({});
});
afterEach(() => {
  delete process.env.ADRESSE_POSTALE_OPERATRICE;
});

describe("plage d'envoi (heure de Québec)", () => {
  it("jours ouvrables 9 h – 17 h seulement", () => {
    expect(dansPlageEnvoi(MARDI_10H)).toBe(true);
    expect(dansPlageEnvoi(new Date("2026-11-03T13:30:00Z"))).toBe(false); // 8 h 30
    expect(dansPlageEnvoi(new Date("2026-11-03T22:00:00Z"))).toBe(false); // 17 h
    expect(dansPlageEnvoi(SAMEDI)).toBe(false);
  });

  it("samedi → lundi 9 h heure de Québec", () => {
    const p = prochainePlage(SAMEDI);
    // Lundi 2 novembre 2026 = HNE (UTC−5) → 14 h UTC
    expect(p.toISOString()).toBe("2026-11-02T14:00:00.000Z");
  });
});

describe("planifierSuivisPartenaire", () => {
  it("crée 4 étapes à J0/J3/J7/J14, étalées selon le rang", async () => {
    await planifierSuivisPartenaire("ref1", 2, MARDI_10H);
    const data = h.db.scheduledJob.createMany.mock.calls[0][0].data as { runAt: Date; payload: { etape: string } }[];
    expect(data.map((d) => d.payload.etape)).toEqual(["j0", "j3", "j7", "j14"]);
    const depart = MARDI_10H.getTime() + 2 * 3 * 60_000;
    expect(data.map((d) => (d.runAt.getTime() - depart) / 86_400_000)).toEqual([0, 3, 7, 14]);
  });
});

describe("traiterSuiviPartenaire", () => {
  it("envoie, passe Nouveau → Contacté et journalise", async () => {
    h.db.referrer.findUnique.mockResolvedValue(partenaire());
    h.sendEmail.mockResolvedValue(undefined);
    expect(await traiterSuiviPartenaire(job(), MARDI_10H)).toBe("envoye");
    const envoi = h.sendEmail.mock.calls[0][0];
    expect(envoi.to).toBe("julie@exemple.test");
    expect(envoi.html).toContain("/partenaire/ref1/");
    expect(envoi.html).toContain("1 rue Exemple");
    expect(h.db.referrer.update).toHaveBeenCalledWith({
      where: { id: "ref1", organizationId: "org_principale" },
      data: { dernierContactAt: MARDI_10H, statut: "CONTACTE" },
    });
    expect(h.db.auditLog.create).toHaveBeenCalled();
  });

  for (const [cas, over] of [
    ["désabonné", { emailOptOut: true }],
    ["intéressé", { statut: "INTERESSE" }],
    ["actif", { statut: "ACTIF" }],
    ["sans courriel", { email: null }],
  ] as const) {
    it(`${cas} → rien n'est envoyé et les relances restantes sont annulées`, async () => {
      h.db.referrer.findUnique.mockResolvedValue(partenaire(over));
      expect(await traiterSuiviPartenaire(job("j3"), MARDI_10H)).toBe("saute");
      expect(h.sendEmail).not.toHaveBeenCalled();
      expect(h.db.scheduledJob.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { status: "CANCELLED" } }));
    });
  }

  it("partenaire supprimé → sauté, aucun envoi", async () => {
    h.db.referrer.findUnique.mockResolvedValue(null);
    expect(await traiterSuiviPartenaire(job(), MARDI_10H)).toBe("saute");
    expect(h.sendEmail).not.toHaveBeenCalled();
  });

  it("fin de semaine → reporté (remis PENDING) au lundi, aucun envoi", async () => {
    h.db.referrer.findUnique.mockResolvedValue(partenaire());
    expect(await traiterSuiviPartenaire(job(), SAMEDI)).toBe("reporte");
    expect(h.sendEmail).not.toHaveBeenCalled();
    const data = h.db.scheduledJob.update.mock.calls[0][0].data;
    expect(data.status).toBe("PENDING");
    expect(dansPlageEnvoi(data.runAt)).toBe(true);
  });

  it("adresse postale absente → rien ne part (garde-fou LCAP)", async () => {
    delete process.env.ADRESSE_POSTALE_OPERATRICE;
    h.db.referrer.findUnique.mockResolvedValue(partenaire());
    expect(await traiterSuiviPartenaire(job(), MARDI_10H)).toBe("reporte");
    expect(h.sendEmail).not.toHaveBeenCalled();
  });

  it("échec d'envoi → réessai dans 30 min, puis abandon au 3e échec", async () => {
    h.db.referrer.findUnique.mockResolvedValue(partenaire());
    h.sendEmail.mockRejectedValue(new Error("Gmail non autorisé"));

    expect(await traiterSuiviPartenaire(job("j0"), MARDI_10H)).toBe("reporte");
    let data = h.db.scheduledJob.update.mock.calls[0][0].data;
    expect(data.status).toBe("PENDING");
    expect(data.payload.tentatives).toBe(1);
    expect(data.runAt.getTime() - MARDI_10H.getTime()).toBe(30 * 60_000);

    expect(await traiterSuiviPartenaire(job("j0", 2), MARDI_10H)).toBe("abandonne");
    data = h.db.scheduledJob.update.mock.calls[1][0].data;
    expect(data.status).toBe("CANCELLED");
    expect(h.db.referrer.update).not.toHaveBeenCalled();
  });

  it("refus de la garde d'envoi → définitif : ni réessai ni alerte, relances du partenaire annulées, trace au journal", async () => {
    h.db.referrer.findUnique.mockResolvedValue(partenaire());
    h.db.scheduledJob.updateMany.mockResolvedValue({ count: 2 });
    h.sendEmail.mockRejectedValue(new EnvoiRefuse("DESABONNE", "COURRIEL"));

    expect(await traiterSuiviPartenaire(job("j0", 2), MARDI_10H)).toBe("saute");
    expect(h.db.scheduledJob.update).not.toHaveBeenCalled(); // ni PENDING (réessai) ni CANCELLED « abandonné »
    expect(h.db.scheduledJob.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { status: "CANCELLED" } }));
    expect(h.alerterBug).not.toHaveBeenCalled();
    expect(h.db.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ summary: expect.stringMatching(/refusé, relances arrêtées/) }) }));
    expect(h.db.referrer.update).not.toHaveBeenCalled();
  });
});
