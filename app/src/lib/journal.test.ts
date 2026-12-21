import { afterEach, describe, expect, it, vi } from "vitest";
import { ignorerErreur, journal } from "./journal";

afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("journal", () => {
  it("production : une ligne JSON avec module, message et erreur sérialisée", () => {
    vi.stubEnv("NODE_ENV", "production");
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    journal.error("[jobs] SEND_SMS échoué :", new Error("Twilio 400"));
    const ligne = JSON.parse(err.mock.calls[0][0] as string);
    expect(ligne).toMatchObject({ niveau: "error", module: "jobs", message: "SEND_SMS échoué :", detail: { message: "Twilio 400", nom: "Error" } });
    expect(ligne.t).toMatch(/^\d{4}-\d\d-\d\dT/);
  });
  it("production : code, errno et cause (2 niveaux) d'une erreur réseau sont gardés", () => {
    vi.stubEnv("NODE_ENV", "production");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const profonde = Object.assign(new Error("niveau 3"), { code: "PROFOND" });
    const reseau = Object.assign(new Error("connect ECONNREFUSED 10.0.0.2:8092", { cause: profonde }), { code: "ECONNREFUSED", errno: -111 });
    journal.warn("[compta-chrome] appel échoué :", new TypeError("fetch failed", { cause: reseau }));
    const { detail } = JSON.parse(warn.mock.calls[0][0] as string);
    expect(detail).toMatchObject({ message: "fetch failed", nom: "TypeError", cause: { message: "connect ECONNREFUSED 10.0.0.2:8092", code: "ECONNREFUSED", errno: -111 } });
    expect(detail.cause.cause).toMatchObject({ message: "niveau 3", code: "PROFOND" });
    expect(detail.cause.pile).toBeUndefined();
  });
  it("hors production : console.* inchangé (lisible)", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    journal.warn("[sms] désactivé");
    expect(warn).toHaveBeenCalledWith("[sms] désactivé");
  });
  it("ignorerErreur : ENOENT silencieux, autre erreur signalée", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    ignorerErreur("fichiers")(Object.assign(new Error("absent"), { code: "ENOENT" }));
    expect(warn).not.toHaveBeenCalled();
    ignorerErreur("fichiers")(new Error("disque plein"));
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
