import { describe, it, expect } from "vitest";
import { ASSEMBLAGES, CONSTANTES, MATERIAUX, TACHES, EQUIPEMENTS, FACTEURS, POLITIQUES } from "./seed-donnees";
import { verifierFormule } from "./formule";
import { articleParCle } from "@/lib/sous-traitants/articles-prix";
import { estimer } from "./engine";
import type { Catalogue, TypeSoumission } from "./types";

const constantes = Object.fromEntries(CONSTANTES.map((c) => [c.cle, c.valeur]));
const taches = new Set(TACHES.map((t) => t.code));
const materiaux = new Set(MATERIAUX.map((m) => m.code));
const equipements = new Set(EQUIPEMENTS.map((e) => e.code));

describe("Catalogue de départ (T12.1)", () => {
  it("codes uniques", () => {
    for (const l of [TACHES.map((t) => t.code), MATERIAUX.map((m) => m.code), ASSEMBLAGES.map((a) => a.code), EQUIPEMENTS.map((e) => e.code)]) expect(new Set(l).size).toBe(l.length);
  });
  it("R2 — toutes les formules des assemblages s'évaluent avec les valeurs par défaut (R5 : ≥ 15 assemblages)", () => {
    expect(ASSEMBLAGES.length).toBeGreaterThanOrEqual(15);
    for (const a of ASSEMBLAGES) {
      const vars: Record<string, number | string | boolean> = { ...constantes };
      for (const p of a.parametres) vars[p.cle] = p.defaut ?? (p.type === "nombre" ? 100 : p.type === "booleen" ? true : "x");
      for (const l of a.lignes) {
        for (const f of [l.quantiteFormule, l.perteFormule, l.condition]) if (f) expect(verifierFormule(f, vars), `${a.code} : ${f}`).toBeNull();
      }
    }
  });
  it("références valides : tâches, matériaux, équipements, articles de sous-traitance", () => {
    for (const t of TACHES) {
      for (const p of t.prerequis ?? []) expect(taches.has(p), `${t.code} → ${p}`).toBe(true);
      for (const [e] of t.equip ?? []) expect(equipements.has(e), `${t.code} → ${e}`).toBe(true);
    }
    for (const a of ASSEMBLAGES) for (const l of a.lignes) {
      if (l.type === "TACHE") expect(taches.has(l.ref), `${a.code} → ${l.ref}`).toBe(true);
      if (l.type === "MATERIAU") {
        const ref = l.ref.startsWith("$") ? String(a.parametres.find((p) => p.cle === l.ref.slice(1))?.defaut) : l.ref;
        expect(materiaux.has(ref), `${a.code} → ${ref}`).toBe(true);
      }
      if (l.type === "SOUS_TRAITANCE") expect(articleParCle(l.ref), `${a.code} → ${l.ref}`).not.toBeNull();
    }
  });
  it("aucun prix inventé pour les nouveaux matériaux du comptoir de béton", () => {
    for (const code of ["SCELLANT_PU_MAT", "COULIS_BETON_CIMENT", "DISQUES_DIAMANT"]) expect(MATERIAUX.find((m) => m.code === code)?.prix, code).toBeUndefined();
    for (const code of ["MEULEUSE_BETON", "ASPIRATEUR_HEPA"]) expect(EQUIPEMENTS.find((e) => e.code === code)?.jour, code).toBeUndefined();
  });
  it("R41 — politiques de départ = grille actuelle (65 $/h, 30 $ repas, 702 $/j extérieur, 350 $/j rénovation) et markup 1,30 (L'admin)", () => {
    const ext = POLITIQUES.find((p) => p.typeSoumission === "EXTERIEUR")!;
    const reno = POLITIQUES.find((p) => p.typeSoumission === "RENOVATION_INTERIEURE")!;
    expect(ext.fraisFixesParJour.reduce((s, f) => s + f.parJour, 0)).toBe(702);
    expect(reno.fraisFixesParJour.reduce((s, f) => s + f.parJour, 0)).toBe(350);
    expect([ext.tauxHoraireCout, ext.repasParPersonneJour, ext.markupMateriaux]).toEqual([65, 30, 1.3]);
  });
  it("tout le catalogue passe dans le moteur sans bloquant autre que les prix de sous-traitance absents", () => {
    const cat: Catalogue = {
      taches: Object.fromEntries(TACHES.map((t) => [t.code, { code: t.code, nom: t.nom, categorie: t.categorie, unite: t.unite, tauxProduction: t.taux, tauxSource: "DEPART_A_CALIBRER" as const, equipeMin: 1, equipeOptimale: t.equipeOpt ?? 2, heuresMinimum: t.min ?? 0, prerequisCodes: t.prerequis ?? [], ordre: t.ordre, tempsSechageH: t.sechage ?? null, equipements: (t.equip ?? []).map(([id, pct]) => ({ equipmentTypeId: id, quantite: 1, pourcentageDuree: pct })) }])),
      equipements: Object.fromEntries(EQUIPEMENTS.map((e) => [e.code, { id: e.code, nom: e.nom, possede: false, locationJour: e.jour, locationSemaine: e.semaine, locationMois: e.mois, transportableParOperatrice: true, petitOutil: !!e.petitOutil }])),
      materiaux: Object.fromEntries(MATERIAUX.map((m) => [m.code, { id: m.code, nom: m.nom, categorie: m.categorie, unite: m.unite, uniteAchat: m.uniteAchat ?? m.unite, incrementAchat: m.increment ?? 1, poidsKgParUnite: m.poids ?? null, prix: m.prix === undefined ? [] : [{ vendorId: "GRILLE", vendorNom: "Grille Exemple", prixUnitaire: m.prix, date: "2026-11-08", rangSource: 5, source: "MANUEL" }] }])),
      livraisons: {}, sousTraitance: {},
      assemblages: Object.fromEntries(ASSEMBLAGES.map((a) => [a.code, { ...a, version: 1 }])),
      facteurs: Object.fromEntries(FACTEURS.map((f) => [f.code, f])),
      constantes, politique: { ...POLITIQUES[0], typeSoumission: POLITIQUES[0].typeSoumission as TypeSoumission, id: "p", tps: 0.05, tvq: 0.09975 },
    };
    for (const a of ASSEMBLAGES) {
      const mesures = Object.fromEntries(a.parametres.filter((p) => p.type === "nombre" && p.defaut === undefined).map((p) => [p.cle, 120]));
      const r = estimer(cat, { options: [{ numero: 1, titre: a.nom, inclusDansForfait: false, lignes: [{ assemblyCode: a.code, mesures }] }], facteurs: {}, maintenant: "2026-11-08T12:00:00Z" });
      // Matériaux / équipements volontairement SANS prix (comptoir de béton) : bloquants attendus, jamais de prix inventé.
      const autres = r.options[0].bloquants.filter((b) => !/Sous-traitance .* aucun prix validé|: aucun prix \(matériau sans prix|: aucun tarif \(location ni taux interne\)/.test(b));
      expect(autres, a.code).toEqual([]);
      // Un assemblage fait uniquement de sous-traitance vaut 0 $ tant qu'aucun prix n'est validé (bloquant affiché).
      if (a.lignes.some((l) => l.type !== "SOUS_TRAITANCE")) expect(r.options[0].prix.avantTaxes, a.code).toBeGreaterThan(0);
      else expect(r.options[0].bloquants.join(), a.code).toMatch(/aucun prix validé/);
    }
  });
});
