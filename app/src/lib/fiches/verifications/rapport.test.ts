import { describe, expect, it } from "vitest";
import { CUISINE, SALLE_DE_BAIN } from "../exemples";
import { NON_MESUREE, type ElementSaisie, type FicheSaisie, type Mesure, type MurSaisie } from "../types";
import { enPiPo, enPo, fusionnerLignes, graviteDegagement, graviteParSeuils, RANG_GRAVITE } from "./commun";
import { PENALITES, rapportVerifications } from "./rapport";

const c = (mm: number): Mesure => ({ mm, etat: "CONFIRMEE" });
const mur = (ref: string, direction: MurSaisie["direction"], mm: number): MurSaisie => ({ ref, direction, longueur: c(mm) });
const el = (p: Partial<ElementSaisie> & Pick<ElementSaisie, "ref" | "type">): ElementSaisie => ({
  murRef: null, position: NON_MESUREE, largeur: NON_MESUREE, profondeur: NON_MESUREE, hauteur: NON_MESUREE, hauteurSol: NON_MESUREE, ...p,
});
const cuisine = (o: Partial<FicheSaisie> = {}): FicheSaisie => ({
  type: "CUISINE", nom: "Cuisine", hauteurPlafond: c(2440),
  murs: [mur("m1", "E", 4000), mur("m2", "S", 3600), mur("m3", "O", 4000), mur("m4", "N", 3600)],
  elements: [
    el({ ref: "a1", type: "ARMOIRE_BASSE", murRef: "m1", position: c(0), largeur: c(2400), profondeur: c(610) }),
    el({ ref: "p1", type: "PORTE", murRef: "m3", position: c(500), largeur: c(711), hauteur: c(2032) }),
  ],
  ...o,
});

describe("outils communs", () => {
  it("textes en pouces et en pieds-pouces", () => {
    expect(enPo(25)).toBe("1 po");
    expect(enPo(-13)).toBe("1/2 po");
    expect(enPiPo(1000)).toBe("3 pi 3 3/8 po");
    expect(enPiPo(305)).toBe("12 po");
  });
  it("gravités par seuils et par dégagement", () => {
    expect(graviteParSeuils(-3, 3, 6)).toBe("ok");
    expect(graviteParSeuils(5, 3, 6)).toBe("surveiller");
    expect(graviteParSeuils(7, 3, 6)).toBe("corriger");
    expect(graviteDegagement(1100, 1067, 914)).toBe("ok");
    expect(graviteDegagement(950, 1067, 914)).toBe("surveiller");
    expect(graviteDegagement(800, 1067, 914)).toBe("corriger");
  });
  it("fusionne les lignes de même code et même unité", () => {
    const l = fusionnerLignes([
      { code: "CALES", libelle: "Cales", quantite: 4, unite: "unité", raison: "mur 1" },
      { code: "CALES", libelle: "Cales", quantite: 8, unite: "unité", raison: "plancher" },
      { code: "CALES", libelle: "Cales", quantite: 1, unite: "paquet", raison: "autre" },
    ]);
    expect(l).toHaveLength(2);
    expect(l[0]).toMatchObject({ quantite: 12, raison: "mur 1 ; plancher" });
  });
});

describe("rapport", () => {
  it("trie par gravité, compte, donne une note et regroupe les lignes", () => {
    const r = rapportVerifications(cuisine({ plancherEcartMm: 15, controles: [{ ref: "d", deMurRef: "m1", aMurRef: "m3", longueur: c(5390) }] }));
    const rangs = r.constats.map((x) => RANG_GRAVITE[x.gravite]);
    expect(rangs).toEqual([...rangs].sort((a, b) => a - b));
    expect(r.compte.corriger + r.compte.surveiller + r.compte.ok).toBe(r.constats.length);
    expect(r.note).toBe(Math.max(0, 100 - r.compte.corriger * PENALITES.corriger - r.compte.surveiller * PENALITES.surveiller - r.manquantes.length * PENALITES.manquante));
    expect(r.ton).toBe("corriger");
    expect(r.lignes.find((l) => l.code === "AUTONIVELANT_SAC")).toBeTruthy();
    // Les cales du plancher et celles des coins éventuels sont regroupées en une seule ligne.
    expect(r.lignes.filter((l) => l.code === "CALES" && l.unite === "unité")).toHaveLength(1);
    expect(JSON.stringify(r)).not.toMatch(/prix|\$/i);
  });

  it("passage automatique : le frigo de 36 po par la porte de 28 po de la cuisine ne passe pas", () => {
    const r = rapportVerifications(cuisine());
    const k = r.constats.find((x) => x.id === "passage:frigo-36:p1")!;
    expect(k.gravite).toBe("corriger");
    expect(k.domaine).toBe("passage");
    expect(k.cible).toBe("element:p1");
    expect(rapportVerifications(cuisine(), { passages: false }).constats.some((x) => x.domaine === "passage")).toBe(false);
  });

  it("passage automatique qui exige de retirer la porte : à surveiller", () => {
    const f = cuisine();
    f.elements[1] = { ...f.elements[1], largeur: c(762) };
    const k = rapportVerifications(f).constats.find((x) => x.id === "passage:frigo-36:p1")!;
    expect(k.gravite).toBe("surveiller");
    expect(k.phrase).toMatch(/Il faut retirer la porte/);
  });

  it("liste les mesures manquantes sans doublon", () => {
    const r = rapportVerifications(cuisine());
    const ids = r.manquantes.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain("niveau:plancher");
    expect(ids).toContain("equerre:diagonale");
  });

  it("les exemples réels se calculent sans erreur", () => {
    for (const f of [CUISINE, SALLE_DE_BAIN]) {
      const r = rapportVerifications(f);
      expect(r.note).toBeGreaterThanOrEqual(0);
      expect(r.note).toBeLessThanOrEqual(100);
      expect(r.resume.length).toBeGreaterThan(0);
      for (const k of r.constats) expect(k.cible === null || /^(mur|element):|^piece$/.test(k.cible)).toBe(true);
    }
    // La salle de bain d'exemple n'a aucune mesure : il manque des choses, rien n'est « à corriger ».
    const sdb = rapportVerifications(SALLE_DE_BAIN);
    expect(sdb.manquantes.length).toBeGreaterThan(0);
    expect(sdb.compte.corriger).toBe(0);
  });

  it("pièce extérieure : rien n'est vérifié (extérieur reporté)", () => {
    const r = rapportVerifications({ ...cuisine(), type: "TERRASSE" });
    expect(r.constats).toEqual([]);
    expect(r.resume).toMatch(/extérieure/);
  });

  it("pièce vide : résumé qui invite à relever", () => {
    const r = rapportVerifications({ type: "CHAMBRE", nom: "Chambre", hauteurPlafond: NON_MESUREE, murs: [], elements: [] });
    expect(r.resume).toMatch(/Rien à vérifier/);
    expect(r.note).toBe(100);
  });
});
