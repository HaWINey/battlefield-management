import { afterEach, describe, expect, it, vi } from "vitest";
import { ErreurTwilioDefinitive, envoyerSmsTwilio, estErreurTwilioDefinitive, signatureTwilio, signatureTwilioValide } from "@/lib/twilio";

describe("signature Twilio", () => {
  // Exemple de la documentation Twilio, recalculé indépendamment (Python hmac) : 0/KCTR6DLpKmkAf8muzZqo1nDgQ=
  const url = "https://mycompany.com/myapp.php?foo=1&bar=2";
  const params = { CallSid: "CA1234567890ABCDE", Caller: "+12349013030", Digits: "1234", From: "+12349013030", To: "+18005551212" };
  it("calcule la signature de référence", () => {
    expect(signatureTwilio("12345", url, params)).toBe("0/KCTR6DLpKmkAf8muzZqo1nDgQ=");
  });
  it("accepte la bonne, refuse une signature absente, fausse, ou un paramètre modifié", () => {
    expect(signatureTwilioValide("12345", url, params, "0/KCTR6DLpKmkAf8muzZqo1nDgQ=")).toBe(true);
    expect(signatureTwilioValide("12345", url, params, null)).toBe(false);
    expect(signatureTwilioValide("12345", url, params, "xxx")).toBe(false);
    expect(signatureTwilioValide("12345", url, { ...params, Digits: "9999" }, "0/KCTR6DLpKmkAf8muzZqo1nDgQ=")).toBe(false);
    expect(signatureTwilioValide("autre", url, params, "0/KCTR6DLpKmkAf8muzZqo1nDgQ=")).toBe(false);
  });
});

describe("envoyerSmsTwilio", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  function env() {
    vi.stubEnv("TWILIO_ACCOUNT_SID", "ACtest");
    vi.stubEnv("TWILIO_AUTH_TOKEN", "tok");
    vi.stubEnv("TWILIO_FROM_NUMBER", "+15815550199");
  }
  it("POST form-urlencoded authentifié, renvoie le SID", async () => {
    env();
    const f = vi.fn().mockResolvedValue(new Response(JSON.stringify({ sid: "SM123" }), { status: 201 }));
    vi.stubGlobal("fetch", f);
    await expect(envoyerSmsTwilio("+14185551234", "Allo é")).resolves.toBe("SM123");
    const [u, init] = f.mock.calls[0];
    expect(u).toBe("https://api.twilio.com/2010-04-01/Accounts/ACtest/Messages.json");
    expect(init.headers.Authorization).toBe("Basic " + Buffer.from("ACtest:tok").toString("base64"));
    const corps = new URLSearchParams(init.body);
    expect(corps.get("To")).toBe("+14185551234");
    expect(corps.get("From")).toBe("+15815550199");
    expect(corps.get("Body")).toBe("Allo é");
  });
  it("erreur Twilio → message en clair avec le code", async () => {
    env();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ code: 21610, message: "unsubscribed" }), { status: 400 })));
    await expect(envoyerSmsTwilio("+14185551234", "x")).rejects.toThrow(/21610.*STOP/);
  });
  it("401 (code 20003) → ErreurTwilioDefinitive ; 429 → erreur ordinaire (réessayée)", async () => {
    env();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ code: 20003, message: "Authenticate" }), { status: 401 })));
    const e = await envoyerSmsTwilio("+14185551234", "x").catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ErreurTwilioDefinitive);
    expect((e as ErreurTwilioDefinitive).code).toBe(20003);
    expect((e as Error).message).toMatch(/code 20003.*identifiants Twilio refusés/);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ code: 20429, message: "Too many" }), { status: 429 })));
    const e2 = await envoyerSmsTwilio("+14185551234", "x").catch((x: unknown) => x);
    expect(estErreurTwilioDefinitive(e2)).toBe(false);
  });
  it("variables absentes → erreur explicite, aucun appel réseau", async () => {
    vi.stubEnv("TWILIO_ACCOUNT_SID", "");
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    await expect(envoyerSmsTwilio("+14185551234", "x")).rejects.toThrow(/manquant/);
    expect(f).not.toHaveBeenCalled();
  });
});
