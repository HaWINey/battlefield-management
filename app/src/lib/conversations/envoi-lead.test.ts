import { beforeEach, describe, expect, it, vi } from "vitest";
import { EnvoiRefuse } from "@/lib/envoi/erreurs";

const h = vi.hoisted(() => ({
  sendText: vi.fn(),
  startChat: vi.fn(),
  sendEmail: vi.fn(),
  lead: null as Record<string, unknown> | null,
  jobUpdate: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/sms", () => ({ sendText: h.sendText, startChat: h.startChat }));
vi.mock("@/lib/gmail", () => ({ sendEmail: h.sendEmail }));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: vi.fn(async () => []) } }));
vi.mock("@/lib/organisation/contexte", () => ({ getOrgId: async () => "org_principale" }));
vi.mock("@/lib/organisation/db", () => ({
  prismaOrg: async () => ({
    orgId: "org_principale",
    db: {
      lead: { findUnique: async () => h.lead, update: vi.fn() },
      leadMessage: { create: vi.fn() },
      todo: { updateMany: vi.fn() },
      scheduledJob: { update: h.jobUpdate },
    },
  }),
}));
import { prisma } from "@/lib/prisma";
import { echapperHtml, envoyerCourrielLead, envoyerTexteLead, refusPlanification, traiterEnvoiPlanifie } from "./envoi-lead";

beforeEach(() => {
  h.sendText.mockReset().mockResolvedValue({ providerId: "SM1" });
  h.startChat.mockReset().mockResolvedValue({ chatGuid: "SMS;-;+14185551234", providerId: "SM2" });
  h.sendEmail.mockReset().mockResolvedValue(undefined);
  h.jobUpdate.mockReset().mockResolvedValue({});
  vi.mocked(prisma.$transaction).mockReset().mockResolvedValue([] as never);
  h.lead = { id: "L1", chatGuid: "SMS;-;+14185551234", phone: "+14185551234", engagementStatus: "CONTACTE_AUTO", contacts: [{ email: "jean@exemple.ca" }] };
});

describe("envoi manuel depuis la fiche (garde d'envoi L1-01)", () => {
  it("texto : passe la catégorie CLIENT_RELATION, manuel, avec le lead", async () => {
    expect(await envoyerTexteLead("L1", "Bonjour Jean")).toEqual({ ok: true });
    expect(h.sendText).toHaveBeenCalledWith("SMS;-;+14185551234", "Bonjour Jean", expect.objectContaining({ categorie: "CLIENT_RELATION", leadId: "L1", automatique: false }));
  });
  it("numéro désabonné : { ok:false } avec la raison en clair, rien de journalisé", async () => {
    h.sendText.mockRejectedValue(new EnvoiRefuse("DESABONNE", "SMS"));
    const r = await envoyerTexteLead("L1", "Bonjour Jean");
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/désabonné/);
  });
  it("prix dans le courriel : { ok:false } avec la raison", async () => {
    h.sendEmail.mockRejectedValue(new EnvoiRefuse("PRIX", "COURRIEL"));
    const r = await envoyerCourrielLead("L1", "Votre projet", "C'est 4 500 $");
    expect(r).toMatchObject({ ok: false });
    expect(r.error).toMatch(/prix/);
  });
  it("envoi planifié (automatique) : le refus remonte tel quel (définitif pour le répartiteur)", async () => {
    h.sendText.mockRejectedValue(new EnvoiRefuse("LEAD_ARCHIVE", "SMS"));
    await expect(envoyerTexteLead("L1", "Bonjour", { automatique: true })).rejects.toBeInstanceOf(EnvoiRefuse);
  });
  it("autre erreur (Twilio en panne) : remonte", async () => {
    h.sendText.mockRejectedValue(new Error("Twilio 500"));
    await expect(envoyerTexteLead("L1", "Bonjour")).rejects.toThrow("Twilio 500");
  });
  it("le HTML saisi est échappé avant les sauts de ligne", async () => {
    await envoyerCourrielLead("L1", "Objet", "<script>alert(1)</script>\nA & B");
    const opts = h.sendEmail.mock.calls[0][0];
    expect(opts.html).toBe("&lt;script&gt;alert(1)&lt;/script&gt;<br>A &amp; B");
    expect(opts.text).toBe("<script>alert(1)</script>\nA & B");
    expect(opts.envoi).toMatchObject({ categorie: "CLIENT_RELATION", leadId: "L1", automatique: false });
  });
  it("echapperHtml", () => expect(echapperHtml(`<a href="x">&</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;"));
});

// Mercredi 25 novembre 2026, 14 h à Québec (19 h UTC).
const MAINTENANT = new Date("2026-11-25T19:00:00Z");
const quebec = (iso: string) => new Date(`${iso}-05:00`);

describe("planifier un texto ou un courriel", () => {
  it("texto demain 9 h : permis", () => expect(refusPlanification({ canal: "SMS", texte: "Bonjour, Exemple", quand: quebec("2026-11-26T09:00:00") }, MAINTENANT)).toBeNull());
  it("texto après 20 h ou avant 8 h : refusé ; courriel à 21 h : permis", () => {
    expect(refusPlanification({ canal: "SMS", texte: "Bonjour", quand: quebec("2026-11-26T20:30:00") }, MAINTENANT)).toMatch(/8 h et 20 h/);
    expect(refusPlanification({ canal: "SMS", texte: "Bonjour", quand: quebec("2026-11-26T07:00:00") }, MAINTENANT)).toMatch(/8 h et 20 h/);
    expect(refusPlanification({ canal: "COURRIEL", objet: "Suivi", texte: "Bonjour", quand: quebec("2026-11-26T21:00:00") }, MAINTENANT)).toBeNull();
  });
  it("jamais de prix, objet requis, futur, 6 mois max", () => {
    expect(refusPlanification({ canal: "SMS", texte: "C'est 4 500 $", quand: quebec("2026-11-26T09:00:00") }, MAINTENANT)).toMatch(/prix/);
    expect(refusPlanification({ canal: "COURRIEL", texte: "Bonjour", quand: quebec("2026-11-26T09:00:00") }, MAINTENANT)).toMatch(/Objet/);
    expect(refusPlanification({ canal: "SMS", texte: "Bonjour", quand: quebec("2026-11-25T10:00:00") }, MAINTENANT)).toMatch(/futur/);
    expect(refusPlanification({ canal: "SMS", texte: "Bonjour", quand: quebec("2027-08-01T10:00:00") }, MAINTENANT)).toMatch(/6 mois/);
    expect(refusPlanification({ canal: "SMS", texte: "Bonjour", quand: new Date("x") }, MAINTENANT)).toMatch(/invalide/);
  });
});

describe("une relance ne part jamais deux fois (L2A-10)", () => {
  it("texto parti mais journal en échec : ok (pas d'exception, donc pas de réessai ni de 2e texto)", async () => {
    vi.mocked(prisma.$transaction).mockRejectedValue(new Error("base indisponible"));
    expect(await envoyerTexteLead("L1", "Bonjour Jean", { automatique: true })).toEqual({ ok: true });
    expect(h.sendText).toHaveBeenCalledTimes(1);
  });
  it("courriel parti mais journal en échec : ok", async () => {
    vi.mocked(prisma.$transaction).mockRejectedValue(new Error("base indisponible"));
    expect(await envoyerCourrielLead("L1", "Objet", "Bonjour", { automatique: true })).toEqual({ ok: true });
    expect(h.sendEmail).toHaveBeenCalledTimes(1);
  });
  it("texto planifié dont le réessai tombe à 20 h 10 : reporté à 8 h, rien d'envoyé", async () => {
    const job = { id: "J1", payload: { canal: "SMS", leadId: "L1", texte: "Bonjour Jean" } };
    expect(await traiterEnvoiPlanifie(job, quebec("2026-11-26T20:10:00"))).toBe("reporte");
    expect(h.sendText).not.toHaveBeenCalled();
    expect(h.jobUpdate).toHaveBeenCalledWith({ where: { id: "J1" }, data: { status: "PENDING", runAt: quebec("2026-11-27T08:00:00") } });
  });
  it("texto planifié à 14 h : envoyé", async () => {
    const job = { id: "J1", payload: { canal: "SMS", leadId: "L1", texte: "Bonjour Jean" } };
    expect(await traiterEnvoiPlanifie(job, MAINTENANT)).toBeUndefined();
    expect(h.sendText).toHaveBeenCalledTimes(1);
  });
});
