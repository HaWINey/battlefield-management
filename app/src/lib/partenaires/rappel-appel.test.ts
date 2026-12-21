/**
 * Rappel avant un appel partenaire / sous-traitant (rappel-appel.ts). Aucun réseau ni DB.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    db: {
      referrer: { findUnique: fn() },
      referrerMessage: { findMany: fn(), create: fn() },
      sousTraitant: { findUnique: fn() },
      sousTraitantMessage: { create: fn() },
    },
    sendEmail: fn(),
    sendText: fn(),
  };
});

vi.mock("@/lib/prisma", () => ({ prisma: h.db }));
vi.mock("@/lib/organisation/parametres", async () => {
  const { IDENTITE_OPERATRICE } = await import("@/lib/organisation/identites.test.data");
  return { getIdentite: async () => IDENTITE_OPERATRICE, ORG_OPERATEUR_ID: "org_principale", viderCacheIdentite: () => {} };
});
vi.mock("@/lib/gmail", () => ({ sendEmail: h.sendEmail, filCourriel: vi.fn(), createCalendarEvent: vi.fn(), getBusySlots: vi.fn() }));
vi.mock("@/lib/sms", () => ({ sendText: h.sendText, startChat: vi.fn(), toE164: (s: string) => s }));
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: vi.fn() , texterAdminSeulement: vi.fn(), lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false,}));

import { traiterRappelAppel } from "./rappel-appel";

// Mardi 10 novembre 2026, 10 h à Québec (15 h UTC) ; appel le lendemain à 10 h.
const MAINTENANT = new Date("2026-11-10T15:00:00Z");
const APPEL = new Date("2026-11-11T15:00:00Z");
const job = (payload: Record<string, unknown>) => ({ id: "J1", payload: { prevuA: APPEL.toISOString(), ...payload } });
const partenaire = (plus: Record<string, unknown> = {}) => ({ id: "R1", nom: "Julie Tremblay", agence: null, statut: "INTERESSE", phone: "+14185550000", email: "julie@exemple.ca", emailOptOut: false, appelPrevuAt: APPEL, ...plus });

beforeEach(() => {
  vi.clearAllMocks();
  process.env.QUIET_HOURS = "21-09";
  h.db.referrerMessage.findMany.mockResolvedValue([]);
});

describe("rappel d'appel — partenaire", () => {
  it("texto sur une conversation par texto, au « je », signé", async () => {
    h.db.referrer.findUnique.mockResolvedValue(partenaire());
    h.db.referrerMessage.findMany.mockResolvedValue([{ sens: "ENTRANT", canal: "SMS", sujet: null, corps: "Oui demain 10 h" }]);
    expect(await traiterRappelAppel(job({ referrerId: "R1" }), MAINTENANT)).toBe("envoye");
    const corps = h.sendText.mock.calls[0][1] as string;
    expect(corps).toBe("Bonjour Julie, petit rappel : je vous appelle demain à 10 h. Si le moment ne vous convient plus, répondez-moi et on en trouve un autre. — Alex Admin, Exemple Construction");
    expect(h.sendEmail).not.toHaveBeenCalled();
    expect(h.db.referrerMessage.create.mock.calls[0][0].data).toMatchObject({ referrerId: "R1", canal: "SMS", sens: "SORTANT" });
  });

  it("courriel sur une conversation par courriel", async () => {
    h.db.referrer.findUnique.mockResolvedValue(partenaire());
    h.db.referrerMessage.findMany.mockResolvedValue([{ sens: "ENTRANT", canal: "EMAIL", sujet: "Re: Partenariat", corps: "Appelez-moi demain à 10 h" }]);
    expect(await traiterRappelAppel(job({ referrerId: "R1" }), MAINTENANT)).toBe("envoye");
    expect(h.sendText).not.toHaveBeenCalled();
    expect(h.sendEmail.mock.calls[0][0]).toMatchObject({ to: "julie@exemple.ca", subject: "Rappel : notre appel demain à 10 h" });
  });

  it("appel déplacé depuis : rien n'est envoyé", async () => {
    h.db.referrer.findUnique.mockResolvedValue(partenaire({ appelPrevuAt: new Date("2026-11-12T15:00:00Z") }));
    expect(await traiterRappelAppel(job({ referrerId: "R1" }), MAINTENANT)).toBe("rien");
    expect(h.sendText).not.toHaveBeenCalled();
    expect(h.sendEmail).not.toHaveBeenCalled();
  });

  it("partenaire inactif : rien", async () => {
    h.db.referrer.findUnique.mockResolvedValue(partenaire({ statut: "INACTIF" }));
    expect(await traiterRappelAppel(job({ referrerId: "R1" }), MAINTENANT)).toBe("rien");
    expect(h.sendText).not.toHaveBeenCalled();
  });

  it("heures de silence (7 h à Québec) : rien", async () => {
    h.db.referrer.findUnique.mockResolvedValue(partenaire());
    expect(await traiterRappelAppel(job({ referrerId: "R1" }), new Date("2026-11-11T12:00:00Z"))).toBe("rien");
    expect(h.db.referrer.findUnique).not.toHaveBeenCalled();
  });
});

describe("rappel d'appel — sous-traitant", () => {
  const st = (plus: Record<string, unknown> = {}) => ({ id: "S1", nom: "Plomberie ABC", contactNom: "Marc", specialite: "PLOMBERIE", email: "marc@exemple.ca", emailOptOut: false, appelPrevuAt: APPEL, ...plus });

  it("courriel avec le moment de l'appel, gardé dans les échanges", async () => {
    h.db.sousTraitant.findUnique.mockResolvedValue(st());
    expect(await traiterRappelAppel(job({ sousTraitantId: "S1" }), MAINTENANT)).toBe("envoye");
    const envoi = h.sendEmail.mock.calls[0][0];
    expect(envoi.to).toBe("marc@exemple.ca");
    expect(envoi.text).toBe("Petit rappel : Alex vous appelle demain à 10 h. Si le moment ne vous convient plus, répondez à ce courriel et on en trouve un autre.");
    expect(envoi.html).not.toMatch(/\$/);
    expect(h.db.sousTraitantMessage.create.mock.calls[0][0].data).toMatchObject({ sousTraitantId: "S1", sens: "SORTANT" });
  });

  it("désabonné ou sans courriel : rien", async () => {
    h.db.sousTraitant.findUnique.mockResolvedValue(st({ emailOptOut: true }));
    expect(await traiterRappelAppel(job({ sousTraitantId: "S1" }), MAINTENANT)).toBe("rien");
    expect(h.sendEmail).not.toHaveBeenCalled();
  });
});
