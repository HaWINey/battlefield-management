/**
 * L5-07 — partie « m » du service worker (public/sw-m.js), chargée telle quelle dans un bac à sable avec un faux
 * CacheStorage et un faux fetch. Vérifie ce qu'elle garde, ce qu'elle laisse passer et quand elle efface.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ORIGINE = "https://crm.test";
const CODE = readFileSync(path.join(__dirname, "../../../public/sw-m.js"), "utf8");

class FauxCache {
  m = new Map<string, Response>();
  cle(k: string | { url: string }) {
    return new URL(typeof k === "string" ? k : k.url, ORIGINE).href;
  }
  async match(k: string | { url: string }) {
    const r = this.m.get(this.cle(k));
    return r ? r.clone() : undefined;
  }
  async put(k: string | { url: string }, r: Response) {
    const corps = await r.arrayBuffer();
    this.m.set(this.cle(k), new Response(corps, { status: r.status, headers: r.headers }));
  }
  async keys() {
    return [...this.m.keys()];
  }
  async delete(k: string) {
    return this.m.delete(this.cle(k));
  }
}

class FauxCaches {
  m = new Map<string, FauxCache>();
  async open(n: string) {
    if (!this.m.has(n)) this.m.set(n, new FauxCache());
    return this.m.get(n)!;
  }
  async keys() {
    return [...this.m.keys()];
  }
  async delete(n: string) {
    return this.m.delete(n);
  }
  async match(k: string) {
    for (const c of this.m.values()) {
      const r = await c.match(k);
      if (r) return r;
    }
    return undefined;
  }
}

type Ecouteur = (e: unknown) => void;
interface Evenement {
  request?: unknown;
  data?: unknown;
  reponse?: Promise<Response>;
  attentes: Promise<unknown>[];
  respondWith(p: Promise<Response>): void;
  waitUntil(p: Promise<unknown>): void;
}

let ecouteurs: Record<string, Ecouteur[]>;
let caches: FauxCaches;
let ctx: Record<string, unknown> & { fetch: ReturnType<typeof vi.fn>; self: { navigator: { onLine: boolean } } };

function evenement(extra: Partial<Evenement>): Evenement {
  return {
    attentes: [],
    respondWith(p) {
      this.reponse = p;
    },
    waitUntil(p) {
      this.attentes.push(p);
    },
    ...extra,
  };
}

async function finir(e: Evenement) {
  const r = e.reponse ? await e.reponse : undefined;
  let n = -1;
  while (n !== e.attentes.length) {
    n = e.attentes.length;
    await Promise.all(e.attentes);
  }
  return r;
}

function requete(chemin: string, o: { mode?: string; method?: string; headers?: Record<string, string>; referrer?: string } = {}) {
  return { method: o.method ?? "GET", url: ORIGINE + chemin, mode: o.mode ?? "navigate", headers: new Headers(o.headers ?? {}), referrer: o.referrer ?? "" };
}

function envoyer(req: unknown) {
  const e = evenement({ request: req });
  for (const f of ecouteurs.fetch ?? []) f(e);
  return e;
}

function pageHtml(chemin: string, corps = "<html>jour de Paul</html>") {
  const r = new Response(corps, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
  Object.defineProperty(r, "url", { value: ORIGINE + chemin });
  return r;
}

const PAGE = "m-terrain-page-v1";
const STATIQUE = "m-terrain-statique-v1";

beforeEach(() => {
  ecouteurs = {};
  caches = new FauxCaches();
  ctx = {
    self: {
      location: { origin: ORIGINE },
      navigator: { onLine: true },
      addEventListener: (t: string, f: Ecouteur) => {
        (ecouteurs[t] ??= []).push(f);
      },
    },
    caches,
    fetch: vi.fn(),
    Response,
    Headers,
    URL,
    setTimeout,
    clearTimeout,
  } as never;
  vm.runInNewContext(CODE, ctx);
});

describe("sw-m.js (L5-07)", () => {
  it("Ma journée : réseau d'abord, copie gardée, puis servie hors ligne", async () => {
    ctx.fetch.mockResolvedValueOnce(pageHtml("/m/jour"));
    const r1 = await finir(envoyer(requete("/m/jour")));
    expect(await r1!.text()).toContain("jour de Paul");
    const garde = await (await caches.open(PAGE)).match("/m/jour");
    expect(garde).toBeTruthy();
    expect(garde!.headers.get("x-m-terrain-garde-le")).toBeTruthy();

    ctx.fetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const r2 = await finir(envoyer(requete("/m/jour")));
    expect(await r2!.text()).toContain("jour de Paul");
  });

  it("une nouvelle version est servie dès qu'il y a du réseau (la copie ne passe pas devant)", async () => {
    ctx.fetch.mockResolvedValueOnce(pageHtml("/m/jour", "<html>ancienne</html>"));
    await finir(envoyer(requete("/m/jour")));
    ctx.fetch.mockResolvedValueOnce(pageHtml("/m/jour", "<html>nouvelle</html>"));
    const r = await finir(envoyer(requete("/m/jour")));
    expect(await r!.text()).toContain("nouvelle");
    expect(await (await (await caches.open(PAGE)).match("/m/jour"))!.text()).toContain("nouvelle");
  });

  it("/m/jour avec paramètre : pas de copie gardée", async () => {
    ctx.fetch.mockResolvedValueOnce(pageHtml("/m/jour"));
    await finir(envoyer(requete("/m/jour?d=2026-12-20")));
    expect(await (await caches.open(PAGE)).match("/m/jour")).toBeUndefined();
  });

  it("copie trop vieille (plus de 4 jours) : pas servie", async () => {
    const vieux = String(Date.now() - 5 * 24 * 3600 * 1000);
    await (await caches.open(PAGE)).put("/m/jour", new Response("<html>vieux</html>", { headers: { "content-type": "text/html", "x-m-terrain-garde-le": vieux } }));
    ctx.fetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(finir(envoyer(requete("/m/jour")))).rejects.toThrow("Failed to fetch");
  });

  it("/m/jour renvoie ailleurs (session finie) : tout est effacé", async () => {
    ctx.fetch.mockResolvedValueOnce(pageHtml("/m/jour"));
    await finir(envoyer(requete("/m/jour")));
    ctx.fetch.mockResolvedValueOnce({ type: "opaqueredirect", status: 0, ok: false, redirected: false, url: ORIGINE + "/m/jour", headers: new Headers() });
    await finir(envoyer(requete("/m/jour")));
    expect((await caches.keys()).filter((n) => n.startsWith("m-terrain-"))).toEqual([]);
  });

  it("jamais : POST, API, RSC, préchargement, pages d'urgence (laissées à sw-urgence.js)", () => {
    for (const req of [
      requete("/m/jour", { method: "POST" }),
      requete("/api/terrain/pointage", { mode: "cors" }),
      requete("/m/jour?_rsc=abc", { mode: "cors" }),
      requete("/m/jour", { mode: "cors", headers: { RSC: "1" } }),
      requete("/m/rapport/x", { mode: "cors", headers: { "Next-Router-Prefetch": "1" } }),
      requete("/m/urgence"),
      requete("/m/sst/accident/abc"),
      requete("/terrain"),
      requete("/fiches/abcdef12/croquis"),
      requete("/login"),
    ]) {
      expect(envoyer(req).reponse).toBeUndefined();
    }
    expect(ctx.fetch).not.toHaveBeenCalled();
  });

  it("autre page /m/* : réseau seulement, jamais copiée ; hors ligne → page sans aucune donnée", async () => {
    ctx.fetch.mockResolvedValueOnce(pageHtml("/m/achats", "<html>12 345,67 $</html>"));
    await finir(envoyer(requete("/m/achats")));
    ctx.fetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const r = await finir(envoyer(requete("/m/achats")));
    const html = await r!.text();
    expect(r!.status).toBe(503);
    expect(html).toContain("Pas de réseau");
    expect(html).toContain('href="/m/jour"');
    expect(html).not.toContain("12 345");
    expect(html).not.toContain("<script");
    const tout = await Promise.all([...caches.m.values()].map((c) => c.keys()));
    expect(tout.flat().some((k) => k.includes("/m/achats"))).toBe(false);
  });

  it("« /dashboard » : en ligne laissé à sw-terrain.js ; hors ligne → Ma journée si une copie existe", async () => {
    expect(envoyer(requete("/dashboard")).reponse).toBeUndefined();
    ctx.fetch.mockResolvedValueOnce(pageHtml("/m/jour"));
    await finir(envoyer(requete("/m/jour")));
    ctx.self.navigator.onLine = false;
    ctx.fetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const r = await finir(envoyer(requete("/dashboard")));
    expect(r!.status).toBe(302);
    expect(r!.headers.get("location")).toBe(ORIGINE + "/m/jour");
  });

  it("« /dashboard » hors ligne : la page du porte-à-porte passe d'abord (comportement de sw-terrain.js)", async () => {
    ctx.self.navigator.onLine = false;
    await (await caches.open("pap-terrain-page-v1")).put("/terrain", new Response("<html>pap</html>"));
    ctx.fetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const r = await finir(envoyer(requete("/")));
    expect(r!.headers.get("location")).toBe(ORIGINE + "/terrain");
  });

  it("fichiers statiques demandés par /m/* : cache d'abord ; ceux des autres pages ne sont pas pris", async () => {
    const js = () => new Response("console.log(1)", { status: 200, headers: { "content-type": "application/javascript" } });
    ctx.fetch.mockResolvedValueOnce(js());
    const req = requete("/_next/static/chunks/a1b2.js", { mode: "no-cors", referrer: ORIGINE + "/m/jour" });
    await finir(envoyer(req));
    ctx.fetch.mockRejectedValue(new TypeError("Failed to fetch"));
    const r = await finir(envoyer(req));
    expect(await r!.text()).toBe("console.log(1)");
    expect(envoyer(requete("/_next/static/chunks/a1b2.js", { mode: "no-cors", referrer: ORIGINE + "/terrain" })).reponse).toBeUndefined();
    expect(envoyer(requete("/_next/static/chunks/a1b2.js", { mode: "no-cors", referrer: ORIGINE + "/m/urgence" })).reponse).toBeUndefined();
    expect(envoyer(requete("/_next/static/media/police.woff2", { mode: "cors", referrer: ORIGINE + "/_next/static/css/x.css" })).reponse).toBeUndefined();
  });

  it("« m:garder » d'une autre personne : la copie de la précédente est effacée", async () => {
    const message = async (data: unknown) => {
      const e = evenement({ data });
      for (const f of ecouteurs.message ?? []) f(e);
      await finir(e);
    };
    ctx.fetch.mockResolvedValueOnce(pageHtml("/m/jour", "<html>jour de Paul</html>"));
    await message({ type: "m:garder", utilisateur: "paul", statiques: [] });
    expect(await (await (await caches.open(PAGE)).match("/m/jour"))!.text()).toContain("Paul");

    ctx.fetch.mockRejectedValueOnce(new TypeError("Failed to fetch")); // Marie, hors ligne : rien de Paul ne reste
    await message({ type: "m:garder", utilisateur: "marie", statiques: [] });
    expect(await (await caches.open(PAGE)).match("/m/jour")).toBeUndefined();
    expect(await (await (await caches.open(PAGE)).match("/__m-terrain/utilisateur"))!.text()).toBe("marie");
  });

  it("« m:effacer » et activation : seuls les caches m-terrain- (et les anciennes versions) partent", async () => {
    await caches.open("m-terrain-page-v0");
    await caches.open(STATIQUE);
    await caches.open("releve-page-v1");
    await caches.open("pap-terrain-page-v1");
    const act = evenement({});
    for (const f of ecouteurs.activate ?? []) f(act);
    await finir(act);
    expect(await caches.keys()).toEqual([STATIQUE, "releve-page-v1", "pap-terrain-page-v1"]);
    const e = evenement({ data: { type: "m:effacer" } });
    for (const f of ecouteurs.message ?? []) f(e);
    await finir(e);
    expect(await caches.keys()).toEqual(["releve-page-v1", "pap-terrain-page-v1"]);
  });
});

describe("sw-chat.js charge sw-m.js en premier, chaque partie dans son try", () => {
  it("ordre et garde-fous", () => {
    const chat = readFileSync(path.join(__dirname, "../../../public/sw-chat.js"), "utf8");
    const i = (s: string) => chat.indexOf(`importScripts("${s}")`);
    expect(i("/sw-m.js")).toBeGreaterThan(-1);
    expect(i("/sw-m.js")).toBeLessThan(i("/sw-terrain.js"));
    expect(i("/sw-releve.js")).toBeGreaterThan(-1);
    expect(i("/sw-urgence.js")).toBeGreaterThan(-1);
    expect(chat).toMatch(/try \{ importScripts\("\/sw-m\.js"\); \} catch/);
  });
});
