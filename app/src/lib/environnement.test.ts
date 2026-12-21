import { afterEach, describe, expect, it, vi } from "vitest";
import { appEnv, envoiBloque } from "./environnement";

afterEach(() => vi.unstubAllEnvs());

describe("R13 — garde APP_ENV", () => {
  it("R13 — production par défaut : rien n'est bloqué", () => {
    vi.stubEnv("APP_ENV", "");
    expect(appEnv()).toBe("production");
    expect(envoiBloque("texto", "x")).toBe(false);
  });
  it("R13 — staging bloque tout envoi réel", () => {
    vi.stubEnv("APP_ENV", "staging");
    for (const c of ["courriel", "texto", "meta", "postiz", "chatbotx"] as const) expect(envoiBloque(c, "x")).toBe(true);
  });
  it("R13 — une valeur inconnue = production (jamais un faux staging silencieux)", () => {
    vi.stubEnv("APP_ENV", "prod");
    expect(appEnv()).toBe("production");
  });
});
