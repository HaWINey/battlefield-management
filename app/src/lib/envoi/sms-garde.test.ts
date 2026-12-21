/**
 * L1-01 — lib/sms.ts et la garde : la garde passe AVANT l'envoi (et avant SMS_ENABLED=false), avec la catégorie de
 * l'appelant ; un refus Twilio 21610 inscrit le désabonnement du numéro et devient un EnvoiRefuse (définitif).
 */
import { afterEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  garde: vi.fn(async () => undefined),
  envoyer: vi.fn(),
  desabonner: vi.fn(async () => ({ issue: "cree", leadIds: [], jobsAnnules: 0 })),
}));

vi.mock("@/lib/envoi/garde", () => ({ garderEnvoi: h.garde }));
vi.mock("@/lib/envoi/desabonnements", () => ({ desabonnerNumero: h.desabonner }));
vi.mock("@/lib/twilio", () => ({ envoyerSmsTwilio: h.envoyer }));
vi.mock("@/lib/organisation/integrations", () => ({ exigerIntegration: async () => ({}) }));
vi.mock("@/lib/organisation/contexte", () => ({ getOrgId: async () => "org1" }));
vi.mock("@/lib/acces/quotas", () => ({ reserverTexto: async () => undefined }));
vi.mock("@/lib/journal", () => ({ journal: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { sendText, startChat } from "@/lib/sms";
import { EnvoiRefuse } from "./erreurs";

afterEach(() => {
  vi.unstubAllEnvs();
  h.garde.mockClear();
  h.envoyer.mockReset();
  h.desabonner.mockClear();
});

describe("sendText / startChat + garde d'envoi", () => {
  it("la garde reçoit le guid, le texte et la catégorie de l'appelant, avant Twilio", async () => {
    h.envoyer.mockResolvedValue("SM1");
    const ctx = { categorie: "CLIENT_TRANSACTION" as const, leadId: "l1", automatique: true };
    await startChat("+14185551234", "Rappel : RDV demain", ctx);
    expect(h.garde).toHaveBeenCalledWith("SMS", "SMS;-;+14185551234", "Rappel : RDV demain", ctx);
    expect(h.envoyer).toHaveBeenCalledTimes(1);
  });

  it("sendText : la catégorie de l'appelant est transmise telle quelle à la garde", async () => {
    h.envoyer.mockResolvedValue("SM2");
    const ctx = { categorie: "PARTENAIRE" as const, source: "relance partenaire" };
    await sendText("SMS;-;+14185551234", "Bonjour", ctx);
    expect(h.garde).toHaveBeenCalledWith("SMS", "SMS;-;+14185551234", "Bonjour", ctx);
  });

  it("SMS_ENABLED=false : la garde passe quand même (observation), rien n'est envoyé", async () => {
    vi.stubEnv("SMS_ENABLED", "false");
    await sendText("SMS;-;+14185551234", "x", { categorie: "INTERNE" });
    expect(h.garde).toHaveBeenCalledTimes(1);
    expect(h.envoyer).not.toHaveBeenCalled();
  });

  it("refus de la garde (bloquant) : Twilio jamais appelé", async () => {
    h.garde.mockRejectedValueOnce(new EnvoiRefuse("PRIX", "SMS") as never);
    await expect(sendText("SMS;-;+14185551234", "500 $", { categorie: "CLIENT_RELATION" })).rejects.toBeInstanceOf(EnvoiRefuse);
    expect(h.envoyer).not.toHaveBeenCalled();
  });

  it("Twilio 21610 : désabonnement du numéro inscrit + EnvoiRefuse", async () => {
    h.envoyer.mockRejectedValue(new Error("Twilio 400 (code 21610) : le destinataire a répondu STOP (désabonné chez Twilio)"));
    const e = await sendText("SMS;-;+14185551234", "Bonjour", { categorie: "CLIENT_RELATION", leadId: "l1" }).catch((x) => x);
    expect(e).toBeInstanceOf(EnvoiRefuse);
    expect(e.raison).toBe("DESABONNE");
    expect(h.desabonner).toHaveBeenCalledWith("+14185551234", expect.objectContaining({ source: "Twilio 21610", leadId: "l1" }));
  });

  it("autre erreur Twilio : remonte telle quelle", async () => {
    h.envoyer.mockRejectedValue(new Error("Twilio 400 (code 21614) : ligne fixe"));
    await expect(sendText("SMS;-;+14185551234", "x", { categorie: "CLIENT_RELATION" })).rejects.toThrow(/21614/);
    expect(h.desabonner).not.toHaveBeenCalled();
  });
});
