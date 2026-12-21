import { describe, expect, it } from "vitest";
import { MODELES, choisirModele, consigneAmenagement, consigneRemodelage, consigneVider } from "./modeles-rendu";

// Les 4 types proposés par la page Rendus IA (rendu-form.tsx, TACHES).
const TACHES = ["renovation", "remodelage", "vider", "amenagement"] as const;

describe("catalogue des rendus", () => {
  it("les 4 types de la page passent par OpenRouter (Replicate : compte sans paiement)", () => {
    for (const t of TACHES) expect(choisirModele({ tache: t }).modele.fournisseur).toBe("openrouter");
    expect(choisirModele({ tache: "renovation", qualite: "haute" }).modele.fournisseur).toBe("openrouter");
  });

  it("remodelage, vider et aménagement utilisent le même modèle que la rénovation", () => {
    const id = MODELES.renovation.id;
    for (const t of ["remodelage", "vider", "amenagement"]) expect(MODELES[t].id).toBe(id);
  });

  it("aucun type n'annonce plus de 0,04 $ US sans le dire (estimation affichée)", () => {
    for (const t of TACHES) expect(MODELES[t].prixParImage).toBeLessThanOrEqual(0.04);
  });

  it("la rénovation n'a pas de consigne : ses souhaits partent tels quels (comportement inchangé)", () => {
    expect(MODELES.renovation.consigne).toBeUndefined();
    expect(MODELES.renovation_pro.consigne).toBeUndefined();
  });
});

describe("consignes", () => {
  it("remodelage : souhaits repris, structure imposée", () => {
    const c = consigneRemodelage("sous-sol, style moderne");
    expect(c).toContain("sous-sol, style moderne");
    expect(c).toMatch(/N'ajoute ni ne retire aucune fenêtre, porte ou ouverture/);
    expect(MODELES.remodelage.consigne?.("x")).toBe(consigneRemodelage("x"));
  });

  it("aménagement : souhaits repris, finis et architecture gardés", () => {
    const c = consigneAmenagement("coin salon");
    expect(c).toContain("coin salon");
    expect(c).toMatch(/n'en modifie pas l'architecture/);
  });

  it("vider : fonctionne sans souhaits ; précisions ajoutées seulement si fournies", () => {
    expect(consigneVider("")).not.toContain("Précisions");
    expect(consigneVider("  garder le divan ")).toContain("Précisions : garder le divan.");
    expect(MODELES.vider.besoinInstruction).toBe(false);
  });

  it("une consigne vide n'est jamais envoyée", () => {
    expect(consigneRemodelage("   ")).toMatch(/selon ces souhaits : remodelage moderne/);
    expect(consigneAmenagement("")).toMatch(/selon ces souhaits : aménagement/);
  });
});
