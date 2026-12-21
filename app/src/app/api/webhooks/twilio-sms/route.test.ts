import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signatureTwilio } from "@/lib/twilio";

const h = vi.hoisted(() => ({ traiter: vi.fn(), orchestrer: vi.fn(), autreCompagnie: false }));
vi.mock("@/lib/sms-entrant", () => ({ traiterTexteEntrant: h.traiter, estNumeroInterne: async (p: string) => p === "+14185550100" }));
vi.mock("@/lib/orchestrator", () => ({ handleInboundMessage: h.orchestrer }));
vi.mock("@/lib/partenaires/reponses", () => ({ partenaireParTelephone: async () => null }));
// Lot 11 : table CanalEntrant vide → le numéro de Exemple (TWILIO_FROM_NUMBER) reste à Exemple. Un autre numéro va à Exemple
// (dit au journal) tant qu'aucune autre compagnie n'a de numéro actif (h.autreCompagnie), sinon il est rejeté (+ alerte).
vi.mock("@/lib/prisma", async (orig) => ({
  ...((await orig()) as object),
  prismaPlateforme: { $queryRaw: async (bouts: TemplateStringsArray) => (h.autreCompagnie && bouts.join("?").includes('"organizationId" <>') ? [{ un: 1 }] : []) },
}));
vi.mock("@/lib/notify-admin", async (orig) => ({ ...((await orig()) as object), alerterBug: async () => true }));

import { POST } from "./route";

const URL_PUB = "https://crm.example.com/api/webhooks/twilio-sms";

function requete(params: Record<string, string>, opts: { signature?: string; token?: string } = {}) {
  const sig = opts.signature ?? signatureTwilio(opts.token ?? "tok", URL_PUB, params);
  return new Request("http://localhost:3000/api/webhooks/twilio-sms", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Twilio-Signature": sig },
    body: new URLSearchParams(params).toString(),
  });
}

const base = { MessageSid: "SM1", From: "+14185551234", To: "+15815550199", Body: "Bonjour, une soumission?", NumMedia: "0" };

describe("POST /api/webhooks/twilio-sms", () => {
  beforeEach(() => {
    vi.stubEnv("TWILIO_AUTH_TOKEN", "tok");
    vi.stubEnv("TWILIO_FROM_NUMBER", "+15815550199");
    vi.stubEnv("AUTH_URL", "https://crm.example.com");
    vi.stubEnv("TWILIO_WEBHOOK_URL", "");
    h.orchestrer.mockResolvedValue({ ok: true, action: "reply" });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    h.traiter.mockReset();
    h.orchestrer.mockReset();
  });

  it("signature valide (calculée sur l'adresse PUBLIQUE) → traité, Jean lancée, TwiML vide", async () => {
    h.traiter.mockResolvedValue({ leadId: "L1", repondre: true, nouveau: true, doublon: false });
    const res = await POST(requete(base));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/text\/xml/);
    expect(await res.text()).toContain("<Response></Response>");
    expect(h.traiter).toHaveBeenCalledWith({ phone: "+14185551234", text: "Bonjour, une soumission?", providerId: "SM1" });
    expect(h.orchestrer).toHaveBeenCalledWith("L1");
  });
  it("signature fausse ou d'un autre jeton → 403, rien traité", async () => {
    expect((await POST(requete(base, { signature: "faux" }))).status).toBe(403);
    expect((await POST(requete(base, { token: "autre" }))).status).toBe(403);
    expect(h.traiter).not.toHaveBeenCalled();
  });
  it("numéro appelé non enregistré, Exemple seule (lot 11) → traité chez Exemple (dit au journal), rien de perdu", async () => {
    h.traiter.mockResolvedValue({ leadId: "L1", repondre: false, nouveau: false, doublon: false });
    const res = await POST(requete({ ...base, To: "+15815550000" }));
    expect(res.status).toBe(200);
    expect(h.traiter).toHaveBeenCalledTimes(1);
  });
  it("numéro appelé INCONNU alors qu'une autre compagnie a un numéro (lot 11) → TwiML vide, rien traité (jamais « par défaut chez Exemple »)", async () => {
    h.autreCompagnie = true;
    try {
      const res = await POST(requete({ ...base, To: "+15815550000" }));
      expect(res.status).toBe(200);
      expect(await res.text()).toContain("<Response></Response>");
      expect(h.traiter).not.toHaveBeenCalled();
    } finally {
      h.autreCompagnie = false;
    }
  });
  it("jeton absent → 503", async () => {
    vi.stubEnv("TWILIO_AUTH_TOKEN", "");
    expect((await POST(requete(base))).status).toBe(503);
  });
  it("repondre=false (humain a la main / doublon) → pas d'orchestrateur", async () => {
    h.traiter.mockResolvedValue({ leadId: "L1", repondre: false, nouveau: false, doublon: true });
    await POST(requete(base));
    expect(h.orchestrer).not.toHaveBeenCalled();
  });
  it("MMS sans texte → mention de la pièce jointe", async () => {
    h.traiter.mockResolvedValue({ leadId: "L1", repondre: false, nouveau: false, doublon: false });
    await POST(requete({ ...base, Body: "", NumMedia: "2" }));
    expect(h.traiter.mock.calls[0][0].text).toBe("[2 pièces jointes MMS — voir Twilio]");
  });
  it("message de notre propre numéro, d'un numéro de Exemple ou sans texte → ignoré", async () => {
    await POST(requete({ ...base, From: "+15815550199" }));
    await POST(requete({ ...base, From: "+14185550100" }));
    await POST(requete({ ...base, Body: "  " }));
    expect(h.traiter).not.toHaveBeenCalled();
  });
  it("erreur de base → 500 (Twilio réessaiera, idempotent par MessageSid)", async () => {
    h.traiter.mockRejectedValue(new Error("db"));
    expect((await POST(requete(base))).status).toBe(500);
  });
  it("une erreur de l'orchestrateur n'empêche pas l'accusé 200", async () => {
    h.traiter.mockResolvedValue({ leadId: "L1", repondre: true, nouveau: false, doublon: false });
    h.orchestrer.mockRejectedValue(new Error("LLM"));
    expect((await POST(requete(base))).status).toBe(200);
  });
});
