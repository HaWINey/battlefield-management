import { afterEach, describe, expect, it, vi } from "vitest";
import { appelInterneValide, secretValide, secretsEgaux } from "./secret";
import { effacerEtatOAuth, etatOAuthValide, nouvelEtatOAuth, redirigerVersOAuth } from "./oauth-etat";

describe("secrets", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("compare à temps constant, longueurs différentes acceptées", () => {
    expect(secretsEgaux("abc", "abc")).toBe(true);
    expect(secretsEgaux("abc", "abcd")).toBe(false);
  });
  it("refuse si le secret attendu n'est pas configuré (jamais « vide = vide »)", () => {
    expect(secretValide("", "")).toBe(false);
    expect(secretValide(null, undefined)).toBe(false);
    expect(secretValide("x", undefined)).toBe(false);
  });
  it("appelInterneValide lit l'en-tête demandé", () => {
    vi.stubEnv("INTAKE_SECRET", "s3cret");
    const r = (h: Record<string, string>) => new Request("http://x/api", { headers: h });
    expect(appelInterneValide(r({ "x-worker-secret": "s3cret" }))).toBe(true);
    expect(appelInterneValide(r({ "x-worker-secret": "faux" }))).toBe(false);
    expect(appelInterneValide(r({ "x-intake-secret": "s3cret" }), "x-intake-secret")).toBe(true);
    expect(appelInterneValide(r({ "x-intake-secret": "s3cret" }))).toBe(false);
  });
});

describe("state OAuth", () => {
  it("le départ pose le cookie ; le retour n'est accepté qu'avec le même state", () => {
    const etat = nouvelEtatOAuth();
    const depart = redirigerVersOAuth("gmail", "https://accounts.google.com/o?x=1", etat);
    const cookie = depart.cookies.get("oauth_etat_gmail");
    expect(cookie?.value).toBe(etat);
    expect(cookie?.httpOnly).toBe(true);

    const retour = (state: string, c?: string) =>
      new Request(`https://crm/api/auth/gmail/callback?code=abc&state=${state}`, { headers: c ? { cookie: c } : {} });
    expect(etatOAuthValide(retour(etat, `autre=1; oauth_etat_gmail=${etat}`), "gmail")).toBe(true);
    expect(etatOAuthValide(retour("pirate", `oauth_etat_gmail=${etat}`), "gmail")).toBe(false);
    expect(etatOAuthValide(retour(etat), "gmail")).toBe(false); // sans cookie (autre navigateur)
    expect(etatOAuthValide(retour(etat, `oauth_etat_meta=${etat}`), "gmail")).toBe(false); // autre fournisseur
  });
  it("le cookie est effacé au retour (usage unique)", () => {
    const res = effacerEtatOAuth(redirigerVersOAuth("meta", "https://f/o", "x"), "meta");
    expect(res.cookies.get("oauth_etat_meta")?.value).toBe("");
  });
});
