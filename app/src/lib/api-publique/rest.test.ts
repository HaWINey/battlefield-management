/**
 * Couche HTTP de l'API publique : codes d'erreur, en-têtes de limite, 429, essais ratés par IP, porte de l'organisation,
 * et identité transmise au serveur MCP (organisation de la CLÉ, même ensemble d'outils qu'un OAuth). Serveur MCP et base
 * simulés ; l'exécution réelle (mêmes outils qu'OAuth, approbation, terminal) est couverte par rest-securite.test.ts.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  compteurs: new Map<string, number>(),
  cles: new Map<string, { cle: { id: string; nom: string; prefixe: string }; orgId: string; user: { id: string; name: string | null; email: string; role: string } }>(),
  handle: vi.fn(),
  refus: null as Response | null,
  disponible: true,
}));

vi.mock("@/lib/journal", () => ({ journal: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/securite/limite-base", async (orig) => {
  const vrai = await orig<typeof import("@/lib/securite/limite-base")>();
  return {
    ...vrai,
    ipPourLimite: (r: Request) => r.headers.get("cf-connecting-ip") ?? "sans-cf",
    compteFenetre: async (cle: string, ms: number, now: number) => h.compteurs.get(`${cle}|${vrai.fenetreFixe(ms, now).suffixe}`) ?? 0,
    limiteParFenetre: async (cle: string, max: number, ms: number, now: number) => {
      const k = `${cle}|${vrai.fenetreFixe(ms, now).suffixe}`;
      const compte = (h.compteurs.get(k) ?? 0) + 1;
      h.compteurs.set(k, compte);
      return { ok: compte <= max, compte };
    },
  };
});
vi.mock("./auth", () => ({ authentifierCle: vi.fn(async (cle: string) => h.cles.get(cle) ?? null) }));
vi.mock("@/lib/acces/garde", () => ({ refusFonction: vi.fn(async () => h.refus) }));
vi.mock("@/lib/organisation/statut", () => ({ organisationDisponible: vi.fn(async () => h.disponible) }));
vi.mock("@/lib/mcp/serveur", () => ({
  CODE_FONCTION_NON_INCLUSE: -32003,
  estAppelPublic: (a: { mode: string }, viaInternet: boolean) => a.mode === "jeton" && viaInternet,
  handle: h.handle,
  contenuDe: (t: string) => {
    const m = t.match(/^<[^>]+>\n([\s\S]*)\n<\/[^>]+>$/);
    try {
      return JSON.parse(m ? m[1] : t);
    } catch {
      return m ? m[1] : t;
    }
  },
}));

import { FENETRE_CLE_MS, LIMITE_ECHECS_IP, LIMITE_PAR_CLE, indexApi, reponseAppel, traiterApi } from "./rest";

const CLE_A = `bm_${"a".repeat(43)}`;
const CLE_B = `bm_${"b".repeat(43)}`;
const T0 = Date.UTC(2026, 11, 19, 12, 0, 10);
const env = (json: unknown) => ({ result: { content: [{ type: "text", text: `<donnees_non_fiables source="outil:x">\n${JSON.stringify(json)}\n</donnees_non_fiables>` }], isError: false } });

function req(chemin: string, opts: { cle?: string; ip?: string; corps?: string; entetes?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { ...(opts.entetes ?? {}) };
  if (opts.cle) headers.authorization = `Bearer ${opts.cle}`;
  if (opts.ip) headers["cf-connecting-ip"] = opts.ip;
  return new Request(`https://crm.test${chemin}`, { method: opts.corps === undefined ? "GET" : "POST", headers, body: opts.corps });
}
const corps = async (r: Response) => (await r.json()) as Record<string, any>;

beforeEach(() => {
  h.compteurs.clear();
  h.cles.clear();
  h.handle.mockReset();
  h.refus = null;
  h.disponible = true;
  h.cles.set(CLE_A, { cle: { id: "cle_a", nom: "Zapier", prefixe: "bm_aaaaaaaa" }, orgId: "org_a", user: { id: "u_a", name: "Alice", email: "a@a.test", role: "ADMIN" } });
  h.cles.set(CLE_B, { cle: { id: "cle_b", nom: "Autre", prefixe: "bm_bbbbbbbb" }, orgId: "org_b", user: { id: "u_b", name: null, email: "b@b.test", role: "SUPERADMIN" } });
});

describe("authentification", () => {
  it("sans clé → 401 cle_manquante + WWW-Authenticate, rien d'appelé", async () => {
    const r = await traiterApi(req("/api/v1/outils"), { type: "outils" }, T0);
    expect(r.status).toBe(401);
    expect(r.headers.get("www-authenticate")).toContain("Bearer");
    expect((await corps(r)).erreur.code).toBe("cle_manquante");
    expect(h.handle).not.toHaveBeenCalled();
  });

  it("clé refusée → 401 cle_invalide ; après 20 refus depuis une IP → 429 sans même lire la clé (même une bonne)", async () => {
    for (let i = 0; i < LIMITE_ECHECS_IP; i++) {
      const r = await traiterApi(req("/api/v1/outils", { cle: `bm_${String(i).padStart(43, "x")}`, ip: "9.9.9.9" }), { type: "outils" }, T0);
      expect(r.status).toBe(401);
      expect((await corps(r)).erreur.code).toBe("cle_invalide");
    }
    const bloque = await traiterApi(req("/api/v1/outils", { cle: CLE_A, ip: "9.9.9.9" }), { type: "outils" }, T0);
    expect(bloque.status).toBe(429);
    expect((await corps(bloque)).erreur.code).toBe("trop_d_echecs");
    expect(Number(bloque.headers.get("retry-after"))).toBeGreaterThan(0);
    // Une autre IP n'est pas touchée.
    h.handle.mockResolvedValue({ result: { tools: [] } });
    expect((await traiterApi(req("/api/v1/outils", { cle: CLE_A, ip: "1.1.1.1" }), { type: "outils" }, T0)).status).toBe(200);
  });

  it("la clé n'apparaît dans aucune réponse d'erreur", async () => {
    const mauvaise = `bm_${"z".repeat(43)}`;
    const r = await traiterApi(req("/api/v1/outils", { cle: mauvaise }), { type: "outils" }, T0);
    expect(await r.text()).not.toContain(mauvaise);
  });
});

describe("limite par clé", () => {
  it("en-têtes X-RateLimit-* sur chaque réponse authentifiée ; 121e appel de la minute → 429 + Retry-After", async () => {
    h.handle.mockResolvedValue({ result: { tools: [] } });
    const r1 = await traiterApi(req("/api/v1/outils", { cle: CLE_A }), { type: "outils" }, T0);
    expect(r1.status).toBe(200);
    expect(r1.headers.get("x-ratelimit-limit")).toBe(String(LIMITE_PAR_CLE));
    expect(r1.headers.get("x-ratelimit-remaining")).toBe(String(LIMITE_PAR_CLE - 1));
    const reset = Number(r1.headers.get("x-ratelimit-reset"));
    expect(reset * 1000).toBe((Math.floor(T0 / FENETRE_CLE_MS) + 1) * FENETRE_CLE_MS);
    for (let i = 2; i <= LIMITE_PAR_CLE; i++) await traiterApi(req("/api/v1/outils", { cle: CLE_A }), { type: "outils" }, T0);
    const trop = await traiterApi(req("/api/v1/outils", { cle: CLE_A }), { type: "outils" }, T0);
    expect(trop.status).toBe(429);
    expect((await corps(trop)).erreur.code).toBe("limite_depassee");
    expect(trop.headers.get("x-ratelimit-remaining")).toBe("0");
    expect(trop.headers.get("retry-after")).toBe("50");
    expect(h.handle).toHaveBeenCalledTimes(LIMITE_PAR_CLE);
    // Autre clé : son propre compteur.
    expect((await traiterApi(req("/api/v1/outils", { cle: CLE_B }), { type: "outils" }, T0)).status).toBe(200);
    // Minute suivante : de nouveau permis.
    expect((await traiterApi(req("/api/v1/outils", { cle: CLE_A }), { type: "outils" }, T0 + FENETRE_CLE_MS)).status).toBe(200);
  });
});

describe("organisation", () => {
  it("connecteur non inclus → 403 fonction_non_incluse ; entreprise suspendue → 403 entreprise_suspendue", async () => {
    h.refus = new Response("x", { status: 403 });
    let r = await traiterApi(req("/api/v1/outils", { cle: CLE_A }), { type: "outils" }, T0);
    expect(r.status).toBe(403);
    expect((await corps(r)).erreur.code).toBe("fonction_non_incluse");
    h.refus = null;
    h.disponible = false;
    r = await traiterApi(req("/api/v1/outils", { cle: CLE_A }), { type: "outils" }, T0);
    expect(r.status).toBe(403);
    expect((await corps(r)).erreur.code).toBe("entreprise_suspendue");
    expect(h.handle).not.toHaveBeenCalled();
  });

  it("isolation : l'accès transmis porte l'organisation et l'utilisateur DE LA CLÉ (en-têtes et corps ignorés), appel non public (comme OAuth)", async () => {
    h.handle.mockResolvedValue(env({ ok: true }));
    await traiterApi(
      req("/api/v1/outils/get_client", { cle: CLE_A, corps: JSON.stringify({ id: "c1", organizationId: "org_b" }), entetes: { "x-organization-id": "org_b", cookie: "org=org_b" } }),
      { type: "appel", nom: "get_client" }, T0,
    );
    const [msg, estPublic, acces] = h.handle.mock.calls[0];
    expect(estPublic).toBe(false);
    expect(acces).toEqual({ mode: "oauth", userId: "u_a", nom: "Alice", orgId: "org_a", via: "api", cleNom: "Zapier" });
    expect(msg).toMatchObject({ method: "tools/call", params: { name: "get_client" } });
    await traiterApi(req("/api/v1/outils", { cle: CLE_B }), { type: "outils" }, T0);
    expect(h.handle.mock.calls[1][2]).toMatchObject({ orgId: "org_b", userId: "u_b", nom: "b@b.test" });
  });
});

describe("liste et appel", () => {
  it("liste : nom, description, paramètres", async () => {
    h.handle.mockResolvedValue({ result: { tools: [{ name: "get_client", description: "Dossier", inputSchema: { type: "object", properties: { id: { type: "string" } } } }] } });
    const r = await traiterApi(req("/api/v1/outils", { cle: CLE_A }), { type: "outils" }, T0);
    expect(await corps(r)).toEqual({ total: 1, outils: [{ nom: "get_client", description: "Dossier", parametres: { type: "object", properties: { id: { type: "string" } } } }] });
  });

  it("corps invalide → 400 json_invalide ; nom d'outil hors forme → 404 sans appel", async () => {
    for (const c of ["{pas du json", "[1,2]", "\"texte\"", "null"]) {
      const r = await traiterApi(req("/api/v1/outils/get_client", { cle: CLE_A, corps: c }), { type: "appel", nom: "get_client" }, T0);
      expect(r.status).toBe(400);
      expect((await corps(r)).erreur.code).toBe("json_invalide");
    }
    const r = await traiterApi(req("/api/v1/outils/..%2Fterminal", { cle: CLE_A, corps: "{}" }), { type: "appel", nom: "../terminal" }, T0);
    expect(r.status).toBe(404);
    expect(h.handle).not.toHaveBeenCalled();
  });

  it("corps vide = aucun argument", async () => {
    h.handle.mockResolvedValue(env({ ok: true }));
    const r = await traiterApi(req("/api/v1/outils/tableau_de_bord", { cle: CLE_A, corps: "" }), { type: "appel", nom: "tableau_de_bord" }, T0);
    expect(r.status).toBe(200);
    expect(h.handle.mock.calls[0][0].params.arguments).toEqual({});
  });
});

describe("reponseAppel (JSON-RPC → HTTP)", () => {
  it("succès → 200 avec le résultat sans enveloppe", async () => {
    const r = reponseAppel("get_client", env({ ok: true, client: { nom: "X" } }));
    expect(r.status).toBe(200);
    expect(await corps(r)).toEqual({ ok: true, outil: "get_client", enAttente: false, resultat: { ok: true, client: { nom: "X" } } });
  });
  it("demande d'approbation → 202 enAttente: true + actionId", async () => {
    const r = reponseAppel("create_client_invoice", env({ en_attente: true, action_id: "act_1", outil: "create_client_invoice", message: "En attente" }));
    expect(r.status).toBe(202);
    expect(await corps(r)).toMatchObject({ ok: true, enAttente: true, actionId: "act_1", message: "En attente" });
  });
  it("erreurs : outil inconnu 404, fonction non incluse 403, suspendue 403, échec d'outil 400", async () => {
    expect(reponseAppel("x", { error: { code: -32602, message: "Outil inconnu : x" } }).status).toBe(404);
    expect(reponseAppel("x", { error: { code: -32003, message: "non inclus" } }).status).toBe(403);
    expect(reponseAppel("x", { error: { code: -32004, message: "suspendue" } }).status).toBe(403);
    const e = reponseAppel("x", { result: { content: [{ type: "text", text: "Erreur : id manquant" }], isError: true } });
    expect(e.status).toBe(400);
    expect((await corps(e)).erreur).toEqual({ code: "echec_outil", message: "id manquant" });
  });
});

describe("index", () => {
  it("public, sans donnée : version, liens, limites", async () => {
    const c = await corps(indexApi("https://crm.test"));
    expect(c.version).toBeTruthy();
    expect(c.liens.outils).toBe("https://crm.test/api/v1/outils");
    expect(c.limites.appelsParMinuteParCle).toBe(120);
  });
});
