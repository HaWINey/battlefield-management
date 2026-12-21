import { afterEach, describe, expect, it, vi } from "vitest";
import { getOrgId } from "@/lib/organisation/contexte";
import { cleOrganisation, enCacheParOrganisation, invaliderCacheOrganisation, moteurCachePourTests, tagOrganisation } from "./organisation";
import { moteurMemoire } from "./moteur-memoire.test.data";

afterEach(() => moteurCachePourTests(null));

describe("cache serveur par organisation (vitesse 2026-11-20) — aucune fuite entre entreprises", () => {
  it("la clé et les étiquettes contiennent toujours l'organisation", () => {
    expect(cleOrganisation("org_a", "reseaux", [30])).toEqual(["org", "org_a", "reseaux", "[30]"]);
    expect(cleOrganisation("org_a", "reseaux", [30])).not.toEqual(cleOrganisation("org_b", "reseaux", [30]));
    expect(tagOrganisation("org_b", "meta-systeme")).toBe("org:org_b:meta-systeme");
  });

  it("deux organisations, mêmes arguments : chacune reçoit SA donnée, jamais celle de l'autre", async () => {
    const m = moteurMemoire();
    moteurCachePourTests(m);
    const donnee = vi.fn(async (org: string, jours: number) => ({ org, jours, secret: `chiffres de ${org}` }));
    const lire = enCacheParOrganisation("test", donnee, { revalidate: 60 });
    expect(await lire("org_a", 30)).toEqual({ org: "org_a", jours: 30, secret: "chiffres de org_a" });
    // B demande la même chose juste après A : pas de réutilisation de l'entrée de A.
    expect(await lire("org_b", 30)).toEqual({ org: "org_b", jours: 30, secret: "chiffres de org_b" });
    // Relectures : servies du cache, chacune la sienne.
    expect((await lire("org_a", 30)).secret).toBe("chiffres de org_a");
    expect((await lire("org_b", 30)).secret).toBe("chiffres de org_b");
    expect(donnee).toHaveBeenCalledTimes(2);
  });

  it("la fonction cachée s'exécute dans l'organisation demandée (getOrgId), pas celle de l'appelant", async () => {
    moteurCachePourTests(moteurMemoire());
    const lire = enCacheParOrganisation("contexte", async () => ({ vu: await getOrgId() }), { revalidate: 60 });
    expect(await lire("org_b")).toEqual({ vu: "org_b" });
    expect(await lire("org_a")).toEqual({ vu: "org_a" });
  });

  it("une modification invalide le cache de SA organisation seulement", async () => {
    const m = moteurMemoire();
    moteurCachePourTests(m);
    let version = 1;
    const lire = enCacheParOrganisation("etat", async (org: string) => `${org} v${version}`, { revalidate: 600 });
    expect(await lire("org_a")).toBe("org_a v1");
    expect(await lire("org_b")).toBe("org_b v1");
    version = 2;
    invaliderCacheOrganisation("org_a", "etat");
    expect(await lire("org_a")).toBe("org_a v2"); // relu
    expect(await lire("org_b")).toBe("org_b v1"); // intact : l'invalidation de A ne touche pas B
    invaliderCacheOrganisation("org_b", "*"); // tout le cache de B
    expect(await lire("org_b")).toBe("org_b v2");
  });

  it("un résultat en erreur n'est pas gardé (réessayé au prochain affichage)", async () => {
    const m = moteurMemoire();
    moteurCachePourTests(m);
    let panne = true;
    const lire = enCacheParOrganisation("externe", async () => ({ erreur: panne ? "Meta ne répond pas" : undefined, n: 1 }), {
      revalidate: 600,
      neRienGarderSi: (r) => !!r.erreur,
    });
    expect((await lire("org_a")).erreur).toBe("Meta ne répond pas");
    expect(m.entrees.size).toBe(0);
    panne = false;
    expect((await lire("org_a")).erreur).toBeUndefined();
    expect(m.entrees.size).toBe(1);
  });

  it("sans organisation : refus (jamais d'entrée « toutes entreprises »)", async () => {
    moteurCachePourTests(moteurMemoire());
    const lire = enCacheParOrganisation("x", async () => 1, { revalidate: 60 });
    await expect(lire("")).rejects.toThrow();
  });

  it("hors requête Next (job, script) : appel direct, sans cache ni erreur", async () => {
    // Moteur de Next réel, sans incrementalCache : unstable_cache lève l'invariant → repli sur l'appel direct.
    const fn = vi.fn(async (org: string) => org);
    const lire = enCacheParOrganisation("hors-next", fn, { revalidate: 60 });
    expect(await lire("org_a")).toBe("org_a");
    expect(await lire("org_a")).toBe("org_a");
    expect(fn).toHaveBeenCalledTimes(2);
    expect(() => invaliderCacheOrganisation("org_a", "hors-next")).not.toThrow();
  });
});
