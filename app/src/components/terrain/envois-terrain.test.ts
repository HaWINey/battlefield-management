import { describe, expect, it } from "vitest";
import { ajouter, fileVide, vider, type Depot, type ElementFile, type FileAttente } from "@/lib/hors-ligne/file";
import { executeurDuRegistre } from "@/lib/hors-ligne/terrain";
import { DELAI_MAX_PARENT_MS, ERREUR_PARENT_ABSENT, cleRapport, executeurPhoto, type ChargePhoto } from "./envois-terrain";

/** L5-03 : photos du terrain envoyées par la file hors ligne (upload idempotent, puis rattachement au parent). */

const json = (status: number, corps: unknown) => new Response(JSON.stringify(corps), { status, headers: { "Content-Type": "application/json" } });

function element(charge: Partial<ChargePhoto>, ajouteLe = 0): ElementFile<unknown> {
  return { cle: "0f8e4c2a-1b2c-4d5e-8f90-a1b2c3d4e5f6", genre: "photo", charge, jeton: 1, ajouteLe, essais: 0, prochainEssai: 0 };
}
const photo = (cible?: ChargePhoto["cible"]): ChargePhoto => ({ blob: new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: "image/jpeg" }), nom: "a.jpg", type: "image/jpeg", projectId: "p1", prisLe: 0, ...(cible ? { cible } : {}) });

/** Faux serveur : réponses par adresse, appels gardés. */
function serveur(reponses: Record<string, (() => Response) | Response[]>) {
  const appels: { url: string; init: RequestInit }[] = [];
  const f = async (url: string, init: RequestInit) => {
    appels.push({ url, init });
    const r = reponses[url];
    if (!r) throw new TypeError("Failed to fetch");
    return Array.isArray(r) ? r.shift() ?? json(500, {}) : r();
  };
  return { f, appels };
}

describe("exécuteur des photos", () => {
  it("téléverse avec idClient, projet et section Photos ; sans parent = envoyée", async () => {
    const s = serveur({ "/api/upload": () => json(200, { ok: true, id: "d1" }) });
    const r = await executeurPhoto(s.f)(element(photo()));
    expect(r).toBe("ok");
    expect(s.appels).toHaveLength(1);
    const fd = s.appels[0].init.body as FormData;
    expect(fd.get("idClient")).toBe("0f8e4c2a-1b2c-4d5e-8f90-a1b2c3d4e5f6");
    expect(fd.get("projectId")).toBe("p1");
    expect(fd.get("categorie")).toBe("PHOTO");
    expect(fd.get("file")).toBeInstanceOf(Blob);
  });

  it("photo refusée par le serveur = abandon signalé (gardé dans la liste des abandons, jamais perdu en silence)", async () => {
    const s = serveur({ "/api/upload": () => json(403, { error: "Accès refusé" }) });
    let f: FileAttente<unknown> = ajouter<unknown>(fileVide<unknown>(), { cle: "photo-0001", genre: "photo", charge: photo() }, 0).file;
    const depot: Depot<unknown> = { maj: async (fn) => (f = fn(f)) };
    const rapport = await vider(depot, executeurDuRegistre({ photo: executeurPhoto(s.f) }), () => 0);
    expect(rapport.abandons).toEqual(["photo-0001"]);
    expect(f.elements).toHaveLength(0);
    expect(f.abandonnes.map((a) => [a.cle, a.derniereErreur])).toEqual([["photo-0001", "Accès refusé"]]);
  });

  it("pas de réseau = hors ligne (rien de compté) ; serveur en redémarrage = réessai", async () => {
    expect(await executeurPhoto(serveur({}).f)(element(photo()))).toBe("hors_ligne");
    expect(await executeurPhoto(serveur({ "/api/upload": () => json(502, {}) }).f)(element(photo()))).toEqual({ erreur: "Erreur du serveur (502)" });
  });

  it("parent (rapport) pas encore enregistré : « attendre », sans renvoyer les octets au 2e essai", async () => {
    const cible = { type: "rapport" as const, projectId: "p1", jour: "2026-12-16" };
    const s = serveur({ "/api/upload": () => json(200, { ok: true, id: "d1" }), "/api/terrain/rattacher-photo": [json(202, { attendre: true }), json(200, { ok: true })] });
    const x = executeurPhoto(s.f, () => 1_000);
    expect(await x(element(photo(cible)))).toBe("attendre");
    expect(await x(element(photo(cible)))).toBe("ok");
    expect(s.appels.map((a) => a.url)).toEqual(["/api/upload", "/api/terrain/rattacher-photo", "/api/terrain/rattacher-photo"]);
    expect(JSON.parse(String(s.appels[1].init.body))).toEqual({ photoIdClient: "0f8e4c2a-1b2c-4d5e-8f90-a1b2c3d4e5f6", cible });
  });

  it("parent jamais arrivé après 3 jours : abandon signalé (la photo reste dans les photos du projet)", async () => {
    const s = serveur({ "/api/upload": () => json(200, { ok: true, id: "d1" }), "/api/terrain/rattacher-photo": () => json(202, { attendre: true }) });
    const r = await executeurPhoto(s.f, () => DELAI_MAX_PARENT_MS + 10)(element(photo({ type: "deficience", idClient: "abcdef12" }), 0));
    expect(r).toEqual({ erreur: ERREUR_PARENT_ABSENT, definitif: true });
  });

  it("charge illisible (Blob perdu) : abandon signalé", async () => {
    const r = await executeurPhoto(serveur({}).f)(element({ projectId: "p1" }));
    expect(r).toMatchObject({ definitif: true });
  });
});

describe("clé du rapport", () => {
  it("une par projet et par jour, au format idClient", () => {
    expect(cleRapport("cmabc123", "2026-12-16")).toBe("rapport-cmabc123-2026-12-16");
    expect(/^[0-9a-zA-Z-]{8,64}$/.test(cleRapport("c".repeat(60), "2026-12-16"))).toBe(true);
  });
});
