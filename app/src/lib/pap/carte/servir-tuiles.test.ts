/** Plan 18, ticket T1.5 (chantier B) : service des tuiles PMTiles (Range, ETag, liste blanche). */
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cheminGlyphes, cheminPmtiles, lirePlage, servirFichierTuiles } from "./servir-tuiles";

describe("lirePlage", () => {
  it("interprète les formes de Range", () => {
    expect(lirePlage(null, 100)).toBe("complet");
    expect(lirePlage("bytes=0-9", 100)).toEqual({ debut: 0, fin: 9 });
    expect(lirePlage("bytes=90-", 100)).toEqual({ debut: 90, fin: 99 });
    expect(lirePlage("bytes=-10", 100)).toEqual({ debut: 90, fin: 99 });
    expect(lirePlage("bytes=50-500", 100)).toEqual({ debut: 50, fin: 99 });
    expect(lirePlage("bytes=0-1,5-6", 100)).toBe("complet");
    expect(lirePlage("bytes=100-", 100)).toBe("invalide");
    expect(lirePlage("bytes=9-3", 100)).toBe("invalide");
    expect(lirePlage("items=0-3", 100)).toBe("complet");
  });
});

describe("listes blanches", () => {
  it("n'accepte que les fichiers et polices connus", () => {
    expect(cheminPmtiles("region.pmtiles")).toBe("region.pmtiles");
    expect(cheminPmtiles("../.env")).toBeNull();
    expect(cheminPmtiles("autre.pmtiles")).toBeNull();
    expect(cheminGlyphes("Noto Sans Regular", "0-255.pbf")).toBe(path.join("polices", "Noto Sans Regular", "0-255.pbf"));
    expect(cheminGlyphes("Inconnue,Noto Sans Medium", "256-511.pbf")).toBe(path.join("polices", "Noto Sans Medium", "256-511.pbf"));
    expect(cheminGlyphes("../../etc", "0-255.pbf")).toBeNull();
    expect(cheminGlyphes("Noto Sans Regular", "../x.pbf")).toBeNull();
    expect(cheminGlyphes("Noto Sans Regular", "1-256.pbf")).toBeNull();
  });
});

describe("servirFichierTuiles", () => {
  let dossier = "";
  const ancien = process.env.PAP_TUILES_DIR;
  beforeAll(() => {
    dossier = mkdtempSync(path.join(tmpdir(), "pap-tuiles-"));
    writeFileSync(path.join(dossier, "region.pmtiles"), Buffer.from("0123456789abcdef"));
    mkdirSync(path.join(dossier, "polices"));
    process.env.PAP_TUILES_DIR = dossier;
  });
  afterAll(() => {
    process.env.PAP_TUILES_DIR = ancien;
  });
  const req = (h: Record<string, string> = {}, method = "GET") => new Request("http://x/api/pap/tuiles/region.pmtiles", { headers: h, method });

  it("sert une plage en 206 avec Content-Range", async () => {
    const r = await servirFichierTuiles(req({ range: "bytes=2-5" }), "region.pmtiles", "application/vnd.pmtiles");
    expect(r.status).toBe(206);
    expect(r.headers.get("content-range")).toBe("bytes 2-5/16");
    expect(r.headers.get("content-length")).toBe("4");
    expect(r.headers.get("accept-ranges")).toBe("bytes");
    expect(r.headers.get("cache-control")).toMatch(/max-age=\d{6,}/);
    expect(await r.text()).toBe("2345");
  });

  it("sert le fichier complet sans Range, et 304 si l'ETag correspond", async () => {
    const r = await servirFichierTuiles(req(), "region.pmtiles", "application/vnd.pmtiles");
    expect(r.status).toBe(200);
    expect(await r.text()).toBe("0123456789abcdef");
    const etag = r.headers.get("etag")!;
    expect(etag).toMatch(/^".+"$/);
    const r2 = await servirFichierTuiles(req({ "if-none-match": etag }), "region.pmtiles", "x");
    expect(r2.status).toBe(304);
  });

  it("If-Range périmé → fichier complet ; plage hors fichier → 416", async () => {
    const r = await servirFichierTuiles(req({ range: "bytes=0-1", "if-range": '"vieux"' }), "region.pmtiles", "x");
    expect(r.status).toBe(200);
    const r2 = await servirFichierTuiles(req({ range: "bytes=99-" }), "region.pmtiles", "x");
    expect(r2.status).toBe(416);
    expect(r2.headers.get("content-range")).toBe("bytes */16");
  });

  it("HEAD : en-têtes sans corps ; fichier absent ou chemin sorti du dossier → 404", async () => {
    const r = await servirFichierTuiles(req({ range: "bytes=0-3" }, "HEAD"), "region.pmtiles", "x");
    expect(r.status).toBe(206);
    expect(r.body).toBeNull();
    expect((await servirFichierTuiles(req(), "absent.pmtiles", "x")).status).toBe(404);
    expect((await servirFichierTuiles(req(), "../../etc/passwd", "x")).status).toBe(404);
    expect((await servirFichierTuiles(req(), "polices", "x")).status).toBe(404);
  });
});
