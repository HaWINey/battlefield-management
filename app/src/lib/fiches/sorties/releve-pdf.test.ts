import { describe, expect, it } from "vitest";
import { CUISINE } from "../exemples";
import type { FicheSaisie, Mesure } from "../types";
import { IDENTITE_OPERATRICE } from "@/lib/organisation/identites.test.data";
import { ficheSansClient, fuitesClient } from "../aval/plan-sans-client";
import { calculerQuantites } from "../aval/quantites";
import { constatsDuReleve, preparerRelevePdf } from "./releve-donnees";
import { rendreRelevePdf } from "./releve-pdf";
// eslint-disable-next-line @typescript-eslint/no-require-imports -- pdf-parse : entrée CJS sans types
const pdfParse = require("pdf-parse/lib/pdf-parse.js") as (b: Buffer) => Promise<{ numpages: number; text: string }>;

const C = (mm: number): Mesure => ({ mm, etat: "CONFIRMEE" });
const CLIENT = { nom: "Johanne Bergeron-Lapointe", adresse: "1234, rue des Érables, Québec" };

describe("preparerRelevePdf", () => {
  it("murs avec l'état de chaque mesure, ouvertures, éléments, note de confiance", () => {
    const d = preparerRelevePdf(CUISINE, { unite: "cm", date: "14 décembre 2026", client: CLIENT });
    expect(d.murs).toHaveLength(6);
    expect(d.murs[0].slice(0, 4)).toEqual(["1", "Alcôve — fond", "136 cm", "confirmée"]);
    expect(d.murs[3].slice(2, 4)).toEqual(["~299 cm", "estimée"]);
    expect(d.ouvertures[0].slice(0, 4)).toEqual(["Fenêtre", "6", "186 cm", "113 cm"]);
    // Évier centré sur la fenêtre : position déduite (« ~ »).
    expect(d.elements.find((e) => e[0] === "Évier")![2]).toMatch(/^~/);
    expect(d.confiance).not.toBeNull();
    expect(d.constats.join(" ")).toContain("Hauteur du plafond non mesurée");
  });

  it("constats : mesure suspecte et diagonale conseillée", () => {
    const piece: FicheSaisie = {
      type: "CHAMBRE", nom: "Chambre", hauteurPlafond: C(2438), elements: [],
      murs: [
        { ref: "a", direction: "E", longueur: C(4000) }, { ref: "b", direction: "S", longueur: C(3000) },
        { ref: "c", direction: "O", longueur: C(4000) }, { ref: "d", direction: "N", longueur: C(3000) },
      ],
    };
    expect(constatsDuReleve(piece, "cm").join(" ")).toContain("diagonale du coin");
    const fausse = { ...piece, murs: piece.murs.map((m, i) => (i === 1 ? { ...m, longueur: C(3060) } : m)), controles: [{ ref: "x", deMurRef: "a", aMurRef: "c", longueur: C(5000) }, { ref: "y", deMurRef: "b", aMurRef: "d", longueur: C(5000) }] };
    expect(constatsDuReleve(fausse, "cm").join(" ")).toMatch(/suspecte|ne concordent pas/);
  });

  it("rend un PDF lisible ; la version sans client ne contient ni nom, ni adresse, ni journal", async () => {
    const q = calculerQuantites(CUISINE);
    const journal = [{ cible: "mur:m1", mm: 1360, source: "RUBAN", suite: "RETENUE", prisLe: "2026-12-14T15:30:00Z", prisPar: "Jean" }];
    const complet = await rendreRelevePdf(preparerRelevePdf(CUISINE, { unite: "cm", date: "14 décembre 2026", client: CLIENT, journal, quantites: Object.values(q.totaux) }), IDENTITE_OPERATRICE);
    const t = await pdfParse(complet);
    expect(t.text).toContain("Journal des mesures");
    expect(t.text).toContain("Bergeron-Lapointe");
    expect(t.text).toContain("Quantités tirées du relevé");
    expect(t.numpages).toBeGreaterThanOrEqual(3);

    const neutre = ficheSansClient({ ...CUISINE, notes: "Client : Johanne Bergeron-Lapointe" });
    const sans = await rendreRelevePdf(preparerRelevePdf(neutre, { unite: "cm", date: "14 décembre 2026", client: null, avecPersonnes: false }), IDENTITE_OPERATRICE);
    const t2 = await pdfParse(sans);
    expect(t2.text).toContain("Version sans renseignements du client");
    expect(fuitesClient(t2.text, { noms: [CLIENT.nom], telephones: [], courriels: [], adresses: [CLIENT.adresse] })).toEqual([]);
    expect(t2.text).not.toContain("Journal des mesures");
  });
});
