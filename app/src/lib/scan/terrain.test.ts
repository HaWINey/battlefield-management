import { describe, expect, it } from "vitest";
import { LIMITE_RECUS_PAR_JOUR, depotsVisibles, etatDepotTerrain, fichierRecuPermis, noteTerrainPropre, typeRecu, verifierLimiteJour, type LigneDepotTerrain } from "./terrain";

describe("limite de reçus par jour (terrain)", () => {
  it("20 par jour et par personne", () => expect(LIMITE_RECUS_PAR_JOUR).toBe(20));
  it("permis sous la limite, refusé au-delà, avec le nombre restant", () => {
    expect(verifierLimiteJour(0, 1)).toEqual({ ok: true, restants: 19 });
    expect(verifierLimiteJour(19, 1)).toEqual({ ok: true, restants: 0 });
    const r = verifierLimiteJour(18, 3);
    expect(r.ok).toBe(false);
    expect(r.restants).toBe(2);
    if (!r.ok) expect(r.message).toContain("encore envoyer 2 reçus");
    const plein = verifierLimiteJour(20, 1);
    expect(plein.ok).toBe(false);
    if (!plein.ok) expect(plein.message).toContain("déjà envoyé 20");
  });
  it("un compte au-delà de la limite ou négatif ne casse rien", () => {
    expect(verifierLimiteJour(25, 1).restants).toBe(0);
    expect(verifierLimiteJour(-3, 20)).toEqual({ ok: true, restants: 0 });
  });
});

describe("fichiers permis", () => {
  it("images et PDF seulement", () => {
    expect(fichierRecuPermis("image/jpeg", "a.jpg")).toBe(true);
    expect(fichierRecuPermis("image/heic", "a.heic")).toBe(true);
    expect(fichierRecuPermis("application/pdf", "f.pdf")).toBe(true);
    expect(fichierRecuPermis("text/html", "a.html")).toBe(false);
    expect(fichierRecuPermis("application/zip", "a.pdf")).toBe(false);
  });
  it("sans type : décidé par l'extension", () => {
    expect(fichierRecuPermis("", "IMG_1.HEIC")).toBe(true);
    expect(fichierRecuPermis("application/octet-stream", "recu.pdf")).toBe(true);
    expect(fichierRecuPermis(null, "virus.exe")).toBe(false);
    expect(typeRecu("", "recu.pdf")).toBe("application/pdf");
    expect(typeRecu("image/png", "x")).toBe("image/png");
  });
});

describe("ce que l'employé voit de ses dépôts", () => {
  const ligne = (o: Partial<LigneDepotTerrain> & Record<string, unknown>): LigneDepotTerrain => ({
    id: "r1", creeLe: new Date("2026-12-17T15:00:00Z"), statut: "A_LIRE", soumisParId: "moi", projetIndiqueId: null, noteTerrain: null, nomFichier: "a.jpg", ...o,
  });
  it("états : reçu, traité, refusé (les erreurs de lecture restent « Reçu »)", () => {
    expect(["A_LIRE", "LU", "ERREUR"].map(etatDepotTerrain)).toEqual(["Reçu", "Reçu", "Reçu"]);
    expect(etatDepotTerrain("ENREGISTRE")).toBe("Traité");
    expect(etatDepotTerrain("REJETE")).toBe("Refusé");
  });
  it("seulement les siens, plus récents d'abord, chantier nommé", () => {
    const v = depotsVisibles(
      [
        ligne({ id: "a", creeLe: new Date("2026-12-16T15:00:00Z"), projetIndiqueId: "p1" }),
        ligne({ id: "b", soumisParId: "autre" }),
        ligne({ id: "c", statut: "ENREGISTRE" }),
      ],
      "moi",
      new Map([["p1", "Cuisine Tremblay"]]),
    );
    expect(v.map((d) => d.id)).toEqual(["c", "a"]);
    expect(v[1].chantier).toBe("Cuisine Tremblay");
    expect(v[0].etat).toBe("Traité");
  });
  it("jamais de montant, de fournisseur lu ni de lecture, même si la ligne en contient", () => {
    const [d] = depotsVisibles([ligne({ lecture: { total: 123.45, fournisseur: "Canac" }, expenseId: "e1", numeroCree: "DEP-1", erreur: "x" })], "moi", new Map());
    expect(Object.keys(d).sort()).toEqual(["chantier", "creeLe", "etat", "id", "nomFichier", "note"]);
    expect(JSON.stringify(d)).not.toMatch(/123|Canac|DEP-1/);
  });
  it("utilisateur vide : rien", () => expect(depotsVisibles([ligne({ soumisParId: "" })], "", new Map())).toEqual([]));
});

describe("note du terrain", () => {
  it("nettoyée et bornée", () => {
    expect(noteTerrainPropre("  ")).toBeNull();
    expect(noteTerrainPropre(3)).toBeNull();
    expect(noteTerrainPropre(" essence camion ")).toBe("essence camion");
    expect(noteTerrainPropre("x".repeat(900))).toHaveLength(500);
  });
});
