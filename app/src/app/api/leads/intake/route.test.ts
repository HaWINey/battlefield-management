import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  creer: vi.fn(),
  compterLeads: vi.fn(),
  limite: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: { lead: { count: h.compterLeads } } }));
vi.mock("@/lib/lead-intake", () => ({ creerLeadEntrant: h.creer, telephoneValide: (t?: string) => Boolean(t && t.replace(/\D/g, "").length >= 10) }));
vi.mock("@/lib/securite/limite-base", () => ({ ipPourLimite: () => "203.0.113.9", limiteParFenetre: h.limite }));

import { POST } from "./route";

const SITE = "secret-du-site";
const INTERNE = "secret-interne";
const fetchOrig = globalThis.fetch;

function requete(corps: unknown, secret = SITE): Request {
  return new Request("http://x/api/leads/intake", {
    method: "POST",
    headers: { "x-intake-secret": secret, "content-type": "application/json", "cf-connecting-ip": "203.0.113.9" },
    body: typeof corps === "string" ? corps : JSON.stringify(corps),
  });
}
const valide = {
  prenom: "Julie", nom: "Tremblay", telephone: "418 555-1234", courriel: "julie@exemple.com",
  type_projet: "Rénovation de cuisine", message: "Services : Cuisine\nVille : Lévis", consent: true,
  website: "", duree_ms: 45_000, "cf-turnstile-response": "jeton-ok",
};
function turnstile(reponse: Record<string, unknown>) {
  globalThis.fetch = vi.fn(async () => new Response(JSON.stringify(reponse))) as unknown as typeof fetch;
}

beforeEach(() => {
  vi.stubEnv("SITE_INTAKE_SECRET", SITE);
  vi.stubEnv("INTAKE_SECRET", INTERNE);
  vi.stubEnv("TURNSTILE_SECRET_KEY", "cle-secrete");
  h.creer.mockReset().mockResolvedValue({ leadId: "lead1", contacted: true, emailed: true });
  h.compterLeads.mockReset().mockResolvedValue(0);
  h.limite.mockReset().mockResolvedValue({ ok: true, compte: 1 });
  turnstile({ success: true, hostname: "exemple-construction.ca", action: "lead" });
});
afterEach(() => {
  vi.unstubAllEnvs();
  globalThis.fetch = fetchOrig;
});

describe("POST /api/leads/intake, mode site", () => {
  it("sans secret valide → 401, rien créé", async () => {
    expect((await POST(requete(valide, "faux"))).status).toBe(401);
    expect(h.creer).not.toHaveBeenCalled();
  });

  it("envoi valide → lead créé avec les seuls champs de la liste blanche", async () => {
    const res = await POST(requete({ ...valide, extra: { meta_leadgen_id: "x" }, sansPremierContact: true, code_postal: "G1A" }));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ ok: true, leadId: "lead1" });
    const appel = h.creer.mock.calls[0][0];
    expect(appel.telephone).toBe("+14185551234");
    expect(appel.extra).toBeUndefined();
    expect(appel.sansPremierContact).toBeUndefined();
    expect(appel.code_postal).toBeUndefined();
  });

  it("sans jeton Turnstile → refusé, rien créé", async () => {
    const { ["cf-turnstile-response"]: _, ...sansJeton } = valide;
    expect((await POST(requete(sansJeton))).status).toBe(403);
    expect(h.creer).not.toHaveBeenCalled();
  });

  it("jeton d'un autre domaine ou d'une autre action → refusé", async () => {
    turnstile({ success: true, hostname: "evil.example", action: "lead" });
    expect((await POST(requete(valide))).status).toBe(403);
    turnstile({ success: true, hostname: "exemple-construction.ca", action: "visualiseur" });
    expect((await POST(requete(valide))).status).toBe(403);
    expect(h.creer).not.toHaveBeenCalled();
  });

  it("drapeau INTAKE_TURNSTILE_REQUIRED=false : ancien site accepté sans jeton ni durée", async () => {
    vi.stubEnv("INTAKE_TURNSTILE_REQUIRED", "false");
    const { ["cf-turnstile-response"]: _, duree_ms: __, ...ancien } = valide;
    expect((await POST(requete(ancien))).status).toBe(201);
    expect(h.creer).toHaveBeenCalledTimes(1);
  });

  it("message de 50 000 caractères → 400, rien créé", async () => {
    expect((await POST(requete({ ...valide, message: "a".repeat(50_000) }))).status).toBe(400);
    expect((await POST(requete({ ...valide, message: "a".repeat(2001) }))).status).toBe(400);
    expect(h.creer).not.toHaveBeenCalled();
  });

  it("piège à robots rempli → faux succès sans création", async () => {
    const res = await POST(requete({ ...valide, website: "http://spam" }));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ ok: true });
    expect(h.creer).not.toHaveBeenCalled();
  });

  it("rempli en moins de 3 s → faux succès sans création", async () => {
    expect((await POST(requete({ ...valide, duree_ms: 900 }))).status).toBe(201);
    expect(h.creer).not.toHaveBeenCalled();
  });

  it("type de projet hors liste, téléphone hors NANP, prénom trop long → 400", async () => {
    expect((await POST(requete({ ...valide, type_projet: "Cliquez ici http://x" }))).status).toBe(400);
    expect((await POST(requete({ ...valide, telephone: "+33 6 12 34 56 78" }))).status).toBe(400);
    expect((await POST(requete({ ...valide, prenom: "x".repeat(51) }))).status).toBe(400);
    expect(h.creer).not.toHaveBeenCalled();
  });

  it("2e lead du même numéro en 24 h : créé sans texto ; 3e : rien créé", async () => {
    h.compterLeads.mockResolvedValueOnce(1);
    await POST(requete(valide));
    expect(h.creer.mock.calls[0][0].sansPremierContact).toBe(true);
    h.compterLeads.mockResolvedValueOnce(2);
    expect((await POST(requete(valide))).status).toBe(201);
    expect(h.creer).toHaveBeenCalledTimes(1);
  });

  it("plafond par IP atteint → 429 avant Turnstile et sans création", async () => {
    h.limite.mockResolvedValueOnce({ ok: false, compte: 11 });
    expect((await POST(requete(valide))).status).toBe(429);
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(h.creer).not.toHaveBeenCalled();
  });
});

describe("POST /api/leads/intake, mode interne (INTAKE_SECRET)", () => {
  it("`extra` et `sansPremierContact` du corps ignorés, aucun message d'erreur interne renvoyé", async () => {
    h.creer.mockResolvedValue({ leadId: "l2", contacted: false, emailed: false, warning: "Twilio 21211 détails" });
    const res = await POST(requete({ prenom: "A", telephone: "4185551234", extra: { meta_leadgen_id: "x" }, sansPremierContact: true }, INTERNE));
    expect(res.status).toBe(201);
    expect(JSON.stringify(await res.json())).not.toContain("Twilio");
    const appel = h.creer.mock.calls[0][0];
    expect(appel.extra).toBeUndefined();
    expect(appel.sansPremierContact).toBeUndefined();
  });
});
