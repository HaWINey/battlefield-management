import { describe, expect, it } from "vitest";
import { filtrerLignes, sommeColonne, totalColonne, versCsv, type LigneTableau } from "@/components/ui/tableau-donnees-logique";
import { COLONNES_POINTAGE, heureQuebec, valeursPointage } from "./pointage-colonnes";
import type { ManagedEntry } from "./entries-manager";

function entree(p: Partial<ManagedEntry> & { id: string; employeeNom: string }): ManagedEntry {
  return {
    employeeId: p.employeeNom, projectId: null, projectName: null, clockIn: "2026-12-15T12:00:00Z", clockOut: "2026-12-15T20:30:00Z",
    heures: 8, approved: false, withinGeofence: true, clockInPhoto: null, clockOutPhoto: null, note: null, ...p,
  };
}

const ENTREES = [
  entree({ id: "1", employeeNom: "Alex Fictif", projectName: "Cuisine Côté", heures: 8 }),
  entree({ id: "2", employeeNom: "Alex Fictif", projectName: "Pavage Roy", heures: 7.5, approved: true }),
  entree({ id: "3", employeeNom: "Sam Gagnon", projectName: "Cuisine Côté", heures: 9.25 }),
  // Pointage du soir : 22 h à Québec = 03 h UTC le lendemain.
  entree({ id: "4", employeeNom: "Sam Gagnon", clockIn: "2026-12-17T03:00:00Z", clockOut: "2026-12-17T04:15:00Z", heures: null }),
];
const COLONNES = COLONNES_POINTAGE;
const lignes: LigneTableau[] = ENTREES.map((e) => ({ id: e.id, cellules: valeursPointage(e) }));

describe("L11-05 : pointage sur le tableau commun", () => {
  it("mêmes colonnes qu'avant ; Heures en nombre avec « h » et total", () => {
    expect(COLONNES.map((c) => c.titre)).toEqual(["Employé", "Chantier", "Date", "Entrée → Sortie", "Heures", "Statut", "Actions"]);
    const h = COLONNES.find((c) => c.cle === "heures")!;
    expect([h.type, h.suffixe, h.total]).toEqual(["nombre", "h", "somme"]);
  });
  it("totaux d'heures par employé (recherche sur le nom) et de la période", () => {
    const h = COLONNES.find((c) => c.cle === "heures")!;
    expect(sommeColonne(h, filtrerLignes(lignes, COLONNES, "alex"))).toBe(15.5);
    expect(sommeColonne(h, filtrerLignes(lignes, COLONNES, "gagnon"))).toBe(9.25);
    expect(sommeColonne(h, lignes)).toBe(24.75);
    expect(totalColonne(h, lignes)).toMatch(/^24,75\sh$/);
  });
  it("date et heures en heure de Québec (un pointage de 22 h reste sur son jour)", () => {
    const v = valeursPointage(ENTREES[3]);
    expect(v.date).toBe("2026-12-16");
    expect(v.plage).toBe("22:00 → 23:15");
    expect(heureQuebec("2026-07-15T11:05:00Z")).toBe("07:05");
    expect(valeursPointage(entree({ id: "x", employeeNom: "x", clockOut: null })).plage).toBe("07:00 → —");
  });
  it("CSV sans la colonne Actions ; statut lisible", () => {
    const csv = versCsv(COLONNES, lignes);
    expect(csv.split("\r\n")[0]).toBe("Employé;Chantier;Date;Entrée → Sortie;Heures;Statut");
    expect(csv).toContain("Alex Fictif;Pavage Roy;2026-12-15;07:00 → 15:30;7,5;Approuvé");
  });
});
