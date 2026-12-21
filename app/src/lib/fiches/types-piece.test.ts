/**
 * Nouveaux types de pièce (sous-sol, chambre…) : se comportent proprement partout — libellés, validation,
 * résumé du dossier de plans, scène 3D, quantités d'estimation — sans planter et sans armoires inventées.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { calculerRampant as rampant, CATALOGUE_ELEMENTS, elementPermis, LIBELLE_TYPE_PIECE, libelleTypePiece, TYPES_PIECE, type FicheSaisie, type TypeElementPiece } from "./types";
import { ficheSaisieSchema, validerFiche } from "./validation";
import { CUISINE as EXEMPLE } from "./exemples";
import { resumePiece } from "./dossier-resume";
import { construireScene3d } from "./scene-3d";
import { calculerPlan } from "./geometrie";
import { quantitesDepuisReleve } from "@/lib/estimate/releve";
import { rendrePlanSvg } from "./plan-svg";
import { CUISINE } from "./exemples";
import { TYPES_CUISINE } from "./analyse-photos/consigne";
import { changerGenre, nouvelElement, positionDepuisDroite, segmentSurMur } from "./croquis-elements";

const schema = readFileSync(path.resolve(__dirname, "../../../prisma/schema.prisma"), "utf8");
const enumPrisma = schema.match(/enum TypePiece \{([^}]*)\}/)![1].split(/\s+/).filter(Boolean);
const piece = (type: FicheSaisie["type"]): FicheSaisie => ({
  type, nom: libelleTypePiece(type), hauteurPlafond: { mm: 2438, etat: "CONFIRMEE" }, elements: [],
  murs: [
    { ref: "a", direction: "E", longueur: { mm: 4000, etat: "CONFIRMEE" } }, { ref: "b", direction: "S", longueur: { mm: 3000, etat: "CONFIRMEE" } },
    { ref: "c", direction: "O", longueur: { mm: 4000, etat: "CONFIRMEE" } }, { ref: "d", direction: "N", longueur: { mm: 3000, etat: "CONFIRMEE" } },
  ],
});

describe("types de pièce", () => {
  it("la liste du code = l'énumération Prisma, chaque type a son libellé", () => {
    expect([...TYPES_PIECE]).toEqual(enumPrisma);
    for (const t of TYPES_PIECE) expect(LIBELLE_TYPE_PIECE[t]).toBeTruthy();
    expect(libelleTypePiece("INCONNU")).toBe("Pièce");
  });
  it.each(TYPES_PIECE)("%s : validé, résumé, plan 2D, 3D et quantités sans planter ; aucune armoire inventée", (t) => {
    const f = piece(t);
    expect(ficheSaisieSchema.safeParse(f).success).toBe(true);
    expect(validerFiche(f).erreurs).toEqual([]);
    expect(resumePiece(f, "po").titre).toContain(libelleTypePiece(t));
    expect(rendrePlanSvg(f, { unite: "cm" })).toContain("<svg");
    expect(construireScene3d(f, calculerPlan(f)).boites ?? []).toBeDefined();
    const q = quantitesDepuisReleve(f);
    expect(q.quantites.surfacePlancher?.valeur).toBeCloseTo(129.2, 0);
    expect(q.quantites).not.toHaveProperty("nbArmoires");
    expect(q.quantites.surfaceComptoir).toBeUndefined();
  });
  it("cuisine et salle de bain gardent exactement leurs éléments d'avant ; l'analyse de photos (cuisine) ne change pas", () => {
    const cuisine = (Object.keys(CATALOGUE_ELEMENTS) as TypeElementPiece[]).filter((e) => elementPermis(e, "CUISINE"));
    expect(cuisine).not.toContain("VANITE");
    expect(cuisine).toContain("ARMOIRE_BASSE");
    const sdb = (Object.keys(CATALOGUE_ELEMENTS) as TypeElementPiece[]).filter((e) => elementPermis(e, "SALLE_DE_BAIN"));
    expect(sdb).not.toContain("ARMOIRE_BASSE");
    expect(sdb).toContain("VANITE");
    expect(TYPES_CUISINE).not.toContain("VANITE");
    expect(validerFiche(CUISINE).erreurs).toEqual([]);
  });
  it("chambre, corridor : pas d'évier, de bain ni d'appareils ; armoires existantes possibles (choisies par la personne)", () => {
    for (const t of ["CHAMBRE", "CORRIDOR_ENTREE"] as const) {
      for (const e of ["EVIER", "BAIN", "TOILETTE", "CUISINIERE", "VANITE"] as const) expect(elementPermis(e, t)).toBe(false);
      expect(elementPermis("ARMOIRE_BASSE", t)).toBe(true);
    }
  });
});

describe("ouvertures et armoires existantes du croquis", () => {
  it("une armoire est toujours nommée « existante », dimensions courantes ESTIMÉES (jamais confirmées)", () => {
    const a = nouvelElement("e1", "ARMOIRE_BASSE", "m1");
    expect(a.nom).toBe("Armoire du bas existante");
    expect(a.profondeur).toEqual({ mm: 610, etat: "ESTIMEE" });
    expect(a.largeur.etat).toBe("ESTIMEE");
    const bloc = nouvelElement("e2", "ARMOIRE_HAUTE", "m1", true);
    expect(bloc.nom).toBe("Armoires du haut existantes — bloc continu");
    expect(bloc.largeur.mm).toBeNull(); // un bloc : la longueur se mesure
  });
  it("changer de genre garde ce qui est confirmé et retire ce qui ne concerne plus l'élément", () => {
    const a = { ...nouvelElement("e1", "ARMOIRE_BASSE", "m1"), largeur: { mm: 914, etat: "CONFIRMEE" as const } };
    const p = changerGenre(a, "FENETRE");
    expect(p.nom).toBeNull();
    expect(p.largeur.mm).toBe(914);
    expect(p.profondeur.mm).toBeNull();
    const g = changerGenre(a, "GARDE_MANGER");
    expect(g.hauteur).toEqual({ mm: 2134, etat: "ESTIMEE" });
    expect(g.largeur.mm).toBe(914);
  });
  it("distance depuis le coin de droite → position depuis le début ; sans longueur du mur : rien deviné", () => {
    expect(positionDepuisDroite(600, 900, 4000)).toBe(2500);
    expect(positionDepuisDroite(600, 900, null)).toBeNull();
    expect(positionDepuisDroite(3500, 900, 4000)).toBeNull();
  });
  it("place sur le mur à l'échelle, ou schématique (centrée) si la position manque", () => {
    expect(segmentSurMur({ type: "PORTE", position: { mm: 1000, etat: "CONFIRMEE" }, largeur: { mm: 800, etat: "CONFIRMEE" } }, 4000, 810)).toEqual({ t0: 0.25, t1: 0.45, aLEchelle: true });
    expect(segmentSurMur({ type: "PORTE", position: { mm: null, etat: "NON_MESUREE" }, largeur: { mm: 800, etat: "CONFIRMEE" } }, 4000, 810).aLEchelle).toBe(false);
  });
  it("une fenêtre posée par le croquis est une fiche valide pour l'éditeur (plan, validation)", () => {
    const f = piece("CHAMBRE");
    f.elements = [{ ...nouvelElement("e1", "FENETRE", "a"), position: { mm: 1200, etat: "CONFIRMEE" }, largeur: { mm: 900, etat: "CONFIRMEE" }, hauteur: { mm: 1200, etat: "CONFIRMEE" }, hauteurSol: { mm: 900, etat: "CONFIRMEE" } }];
    expect(ficheSaisieSchema.safeParse(f).success).toBe(true);
    expect(validerFiche(f).erreurs).toEqual([]);
    expect(calculerPlan(f).elements).toHaveLength(1);
  });
});


describe("mur nain + rampant", () => {
  it("pente calculée à partir du mur nain, du plafond et du rampant", () => {
    expect(rampant(1219, 2438, 1724)).toEqual({ monteeMm: 1219, avanceeMm: 1219, angleDeg: 45, pentePour12: 12 });
    expect(rampant(1219, 2438, 1000)).toBeNull(); // rampant plus court que la montée
    expect(rampant(null, 2438, 1724)).toBeNull();
    expect(rampant(2438, 2438, 1724)).toBeNull();
  });
  it("la fiche est acceptée et la validation avertit quand il manque une mesure ou qu'elles se contredisent", () => {
    const f = structuredClone(EXEMPLE);
    f.murs[0] = { ...f.murs[0], genre: "NAIN" };
    f.hauteurPlafond = { mm: 2438, etat: "CONFIRMEE" };
    expect(ficheSaisieSchema.safeParse(f).success).toBe(true);
    const msgs = () => validerFiche(f).avertissements.map((a) => a.message).join(" | ");
    expect(msgs()).toMatch(/mur nain : sa hauteur/);
    expect(msgs()).toMatch(/rampant non mesuré/);
    f.murs[0] = { ...f.murs[0], hauteur: { mm: 1219, etat: "CONFIRMEE" }, rampantMm: 500 };
    expect(msgs()).toMatch(/plus court que la montée/);
    f.murs[0] = { ...f.murs[0], rampantMm: 1800 };
    expect(msgs()).not.toMatch(/nain|rampant/);
  });
});
