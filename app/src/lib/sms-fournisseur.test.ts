import { afterEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ envoyer: vi.fn() }));
vi.mock("@/lib/twilio", async (orig) => ({ ...(await orig<typeof import("@/lib/twilio")>()), envoyerSmsTwilio: h.envoyer }));
// Garde d'envoi (L1-01) : testée à part (lib/envoi/garde.test.ts) ; ici, laissée passer sans base.
vi.mock("@/lib/envoi/garde", () => ({ garderEnvoi: async () => undefined }));

import { sendText, startChat } from "@/lib/sms";

const INTERNE = { categorie: "INTERNE", source: "test" } as const;

function twilioEnv() {
  vi.stubEnv("TWILIO_ACCOUNT_SID", "ACx");
  vi.stubEnv("TWILIO_AUTH_TOKEN", "t");
  vi.stubEnv("TWILIO_FROM_NUMBER", "+15815550199");
}

describe("envoi SMS (Twilio)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    h.envoyer.mockReset();
  });
  it("sendText avec un guid iMessage/SMS → Twilio vers le numéro E.164, guid SMS conservé", async () => {
    twilioEnv();
    vi.stubEnv("SMS_ENABLED", "true");
    h.envoyer.mockResolvedValue("SM1");
    await expect(sendText("iMessage;-;+14185551234", "Bonjour", INTERNE)).resolves.toEqual({ chatGuid: "SMS;-;+14185551234", providerId: "SM1" });
    expect(h.envoyer).toHaveBeenCalledWith("+14185551234", "Bonjour");
  });
  it("startChat avec un numéro brut", async () => {
    twilioEnv();
    h.envoyer.mockResolvedValue("SM2");
    const r = await startChat("+14185551234", "Salut", INTERNE);
    expect(r).toEqual({ chatGuid: "SMS;-;+14185551234", providerId: "SM2" });
  });
  it("SMS_ENABLED=false → aucun envoi (interrupteur conservé)", async () => {
    twilioEnv();
    vi.stubEnv("SMS_ENABLED", "false");
    await sendText("SMS;-;+14185551234", "x", INTERNE);
    expect(h.envoyer).not.toHaveBeenCalled();
  });
  it("erreur Twilio remonte à l'appelant", async () => {
    twilioEnv();
    h.envoyer.mockRejectedValue(new Error("Twilio 400 (code 21614)"));
    await expect(sendText("SMS;-;+14185551234", "x", INTERNE)).rejects.toThrow(/21614/);
  });
});
