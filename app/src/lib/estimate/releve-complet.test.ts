import { describe, expect, it } from "vitest";
import type { FicheSaisie, MurSaisie } from "@/lib/fiches/types";
import { mesuresPourAssemblage, PARAMETRES_DEPUIS_RELEVE, quantitesDepuisReleve } from "./releve";
import { PARAMETRES_DU_RELEVE } from "./releve-carte";
import { releveComplet } from "./releve-complet";

const mur = (ref: string, direction: MurSaisie["direction"], mm: number, extra: Partial<MurSaisie> = {}): MurSaisie =>
  ({ ref, direction, longueur: { mm, etat: "CONFIRMEE" }, ...extra }) as MurSaisie;
/** Pièce de 12 pi × 10 pi, plafond de 8 pi. */
const piece = (extra: Partial<FicheSaisie> = {}, murs?: MurSaisie[]): FicheSaisie => ({
  type: "CUISINE", nom: "Cuisine", hauteurPlafond: { mm: 2438, etat: "CONFIRMEE" },
  murs: murs ?? [mur("a", "E", 3658), mur("b", "S", 3048), mur("c", "O", 3658), mur("d", "N", 3048)],
  elements: [], ...extra,
}) as FicheSaisie;

describe("relevé complet pour l'estimateur", () => {
  it("les travaux déjà reliés gardent exactement la même quantité qu'avant", () => {
    const f = piece();
    const avant = quantitesDepuisReleve(f), apres = releveComplet(f);
    for (const code of Object.keys(PARAMETRES_DEPUIS_RELEVE)) {
      expect(PARAMETRES_DU_RELEVE[code], code).toEqual(PARAMETRES_DEPUIS_RELEVE[code]);
      expect(mesuresPourAssemblage(code, apres, PARAMETRES_DU_RELEVE), code).toEqual(mesuresPourAssemblage(code, avant));
    }
    for (const [cle, q] of Object.entries(avant.quantites)) expect(apres.quantites[cle], cle).toEqual(q);
  });

  it("plafond de gypse : la surface du plafond", () => {
    const m = mesuresPourAssemblage("PLAFOND_GYPSE", releveComplet(piece()), PARAMETRES_DU_RELEVE);
    expect(m?.mesures.surface).toBeCloseTo(120, 0);
    expect(m?.estimees).toEqual([]);
  });

  it("démolition intérieure : gypse des deux faces d'un mur à démolir", () => {
    const f = piece({}, [mur("a", "E", 3658, { statut: "A_DEMOLIR" }), mur("b", "S", 3048), mur("c", "O", 3658), mur("d", "N", 3048)]);
    const m = mesuresPourAssemblage("DEMOLITION_INTERIEURE", releveComplet(f), PARAMETRES_DU_RELEVE);
    // 12 pi × 8 pi × 2 faces = 192 pi²
    expect(m?.mesures.surfaceMurs).toBeGreaterThan(185);
    expect(m?.mesures.surfaceMurs).toBeLessThan(200);
  });

  it("sans mur à démolir, la démolition intérieure n'invente rien pour les murs", () => {
    const m = mesuresPourAssemblage("DEMOLITION_INTERIEURE", releveComplet(piece()), PARAMETRES_DU_RELEVE);
    expect(m?.mesures.surfaceMurs).toBeUndefined();
  });

  it("un travail non relié reste non relié, et la note de confiance est entre 0 et 100", () => {
    const r = releveComplet(piece());
    expect(mesuresPourAssemblage("TEMPS_HEURE", r, PARAMETRES_DU_RELEVE)).toBeNull();
    expect(r.noteReleve).toBeGreaterThanOrEqual(0);
    expect(r.noteReleve).toBeLessThanOrEqual(100);
  });
});
