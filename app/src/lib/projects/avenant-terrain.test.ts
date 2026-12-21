import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { etatAvenantTerrain, trierAvenantsTerrain } from "./avenant-terrain";

describe("L6-06 — avenants vus du téléphone", () => {
  it("le terrain (montant null) voit l'état sans montant ; signé = travaux permis ; refusé = ne pas faire", () => {
    expect(etatAvenantTerrain({ statut: "BROUILLON", montant: null, envoyeLe: null })).toEqual({ cle: "a_chiffrer", libelle: "Pas encore signé : le bureau s'en occupe", actions: true });
    expect(etatAvenantTerrain({ statut: "ACCEPTE", montant: null, envoyeLe: null })).toMatchObject({ cle: "signe", libelle: "Signé : travaux permis", actions: false });
    expect(etatAvenantTerrain({ statut: "REFUSE", montant: null, envoyeLe: null })).toMatchObject({ cle: "refuse", actions: false });
    for (const statut of ["BROUILLON", "ENVOYE", "ACCEPTE", "REFUSE"] as const) expect(etatAvenantTerrain({ statut, montant: null, envoyeLe: null }).libelle).not.toMatch(/\$|\d/);
  });
  it("le bureau : à chiffrer (0 $), chiffré à faire signer, envoyé en attente", () => {
    expect(etatAvenantTerrain({ statut: "BROUILLON", montant: 0, envoyeLe: null })).toMatchObject({ cle: "a_chiffrer", libelle: "À chiffrer", actions: true });
    expect(etatAvenantTerrain({ statut: "BROUILLON", montant: 500, envoyeLe: null })).toMatchObject({ cle: "a_signer", actions: true });
    expect(etatAvenantTerrain({ statut: "ENVOYE", montant: 500, envoyeLe: "2026-12-20T15:00:00.000Z" })).toMatchObject({ cle: "envoye", actions: true });
  });
  it("tri : ce qui attend une action d'abord, puis signés, puis refusés ; ordre reçu gardé à égalité", () => {
    const l = [
      { id: "r", statut: "REFUSE" as const, montant: null, envoyeLe: null },
      { id: "s", statut: "ACCEPTE" as const, montant: null, envoyeLe: null },
      { id: "e", statut: "ENVOYE" as const, montant: null, envoyeLe: "x" },
      { id: "b1", statut: "BROUILLON" as const, montant: null, envoyeLe: null },
      { id: "b2", statut: "BROUILLON" as const, montant: null, envoyeLe: null },
    ];
    expect(trierAvenantsTerrain(l).map((a) => a.id)).toEqual(["b1", "b2", "e", "s", "r"]);
  });
  it("module neutre (composant client) et composant sans fenêtre native", () => {
    const SRC = path.resolve(__dirname, "../..");
    expect(readFileSync(path.join(SRC, "lib/projects/avenant-terrain.ts"), "utf8")).not.toMatch(/^import /m);
    const comp = readFileSync(path.join(SRC, "components/terrain/avenants-terrain.tsx"), "utf8");
    expect(comp).not.toMatch(/window\.(confirm|prompt|alert)|\b(confirm|prompt|alert)\(/);
    // Montant affiché seulement quand il est fourni (rôles des finances).
    expect(comp).toMatch(/const finance = a\.montant != null/);
  });
});
