import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { etapeClient, etatsDeroulement, jalonsPourClient, textesAPreparer } from "./suivi-client";
import { GABARIT_DEFAUT } from "./courriel-confirmation";
import type { Jalon } from "./jalons";

const J = (cle: Jalon["cle"], etat: Jalon["etat"], detail: string | null = null, date: string | null = null): Jalon => ({ cle, libelle: cle, etat, date, detail });

describe("jalons montrés au client", () => {
  it("ni « matériel » ni « facturé » ; le prochain jalon est recalculé", () => {
    const r = jalonsPourClient([J("signature", "fait"), J("depot", "fait", "reçu"), J("materiel", "en_cours", "2 / 5 reçus"), J("debut", "a_venir", "prévu"), J("fin", "a_venir"), J("facture", "a_venir"), J("paye", "a_venir")]);
    expect(r.map((j) => j.cle)).toEqual(["signature", "depot", "debut", "fin", "paye"]);
    expect(r.map((j) => j.etat)).toEqual(["fait", "fait", "en_cours", "a_venir", "a_venir"]);
    expect(JSON.stringify(r)).not.toMatch(/reçus|materiel|facture/);
  });
  it("« prévue, dépassée » (repère interne) devient « prévue »", () => {
    expect(jalonsPourClient([J("fin", "en_cours", "prévue, dépassée")])[0].detail).toBe("prévue");
  });
});

describe("étape en mots simples", () => {
  const b = { statut: "PLANIFIE", paye: false, depotAttendu: false, debut: null, fin: null, debutAConfirmer: false };
  it("selon le statut et les dates", () => {
    expect(etapeClient({ ...b, depotAttendu: true, debut: "2026-12-07" }, "2026-11-30").titre).toBe("En attente de votre dépôt");
    expect(etapeClient({ ...b, debut: "2026-12-07", debutAConfirmer: true }, "2026-11-30").titre).toBe("Date de début à confirmer");
    expect(etapeClient({ ...b, debut: "2026-12-07" }, "2026-11-30")).toEqual({ titre: "Travaux planifiés", detail: "Début prévu le lundi 7 décembre 2026." });
    expect(etapeClient({ ...b, debut: "2026-11-30", fin: "2026-12-01" }, "2026-11-30").titre).toBe("Travaux en cours");
    expect(etapeClient({ ...b, statut: "EN_COURS" }, "2026-11-30").titre).toBe("Travaux en cours");
    expect(etapeClient({ ...b, statut: "TERMINE", paye: true }, "2026-11-30")).toEqual({ titre: "Travaux terminés", detail: "Merci de votre confiance !" });
    expect(etapeClient({ ...b, statut: "ANNULE" }, "2026-11-30").titre).toBe("Projet annulé");
    expect(etapeClient(b, "2026-11-30").titre).toBe("Préparation de votre projet");
  });
  it("PLANIFIÉ, date de début passée, dépôt attendu → en attente du dépôt (pas « en cours »)", () => {
    expect(etapeClient({ ...b, depotAttendu: true, debut: "2026-11-20" }, "2026-11-30").titre).toBe("En attente de votre dépôt");
    expect(etapeClient({ ...b, statut: "EN_COURS", depotAttendu: true, debut: "2026-11-20" }, "2026-11-30").titre).toBe("Travaux en cours");
  });
});

describe("déroulement vu du client", () => {
  it("fait / en cours / à venir", () => {
    const r = etatsDeroulement([
      { libelle: "Excavation", debut: "2026-11-25", fin: "2026-11-26", terminee: true },
      { libelle: "Pose", debut: "2026-11-27", fin: "2026-12-02", terminee: false },
      { libelle: "Finition", debut: "2026-12-03", fin: "2026-12-03", terminee: false },
    ], "2026-11-30");
    expect(r.map((e) => e.etat)).toEqual(["fait", "en_cours", "a_venir"]);
    expect(Object.keys(r[0]).sort()).toEqual(["debut", "etat", "fin", "libelle"]);
  });
});

describe("ce que vous devez préparer", () => {
  it("mêmes textes que le courriel de confirmation (défaut), gabarit de l'organisation sinon", () => {
    expect(textesAPreparer(null, "RENOVATION_INTERIEURE")).toEqual(GABARIT_DEFAUT.preparer.RENOVATION_INTERIEURE);
    expect(textesAPreparer(null, null)).toEqual(GABARIT_DEFAUT.preparer.EXTERIEUR);
    expect(textesAPreparer({ preparer: { EXTERIEUR: ["Ranger le cabanon"] } }, "EXTERIEUR")).toEqual(["Ranger le cabanon"]);
    expect(textesAPreparer({}, "TYPE_INCONNU")).toEqual([]);
  });
});

describe("page publique : garde-fous de source", () => {
  const SRC = path.resolve(__dirname, "../..");
  const page = readFileSync(path.join(SRC, "app/suivi/[id]/[sig]/page.tsx"), "utf8");
  const route = readFileSync(path.join(SRC, "app/api/public/suivi/[id]/[sig]/photo/[docId]/route.ts"), "utf8");
  const lib = readFileSync(path.join(SRC, "lib/projects/suivi-client.ts"), "utf8");
  it("noindex, aucun référent, rendu dynamique sans cache, aucune action d'écriture, pas de composants poste/", () => {
    expect(page).toMatch(/robots: \{ index: false/);
    expect(page).toMatch(/referrer: "no-referrer"/);
    expect(page).toMatch(/force-dynamic/);
    expect(page).toMatch(/noStore\(\)/);
    expect(page).not.toMatch(/"use server"|<form|components\/poste/);
  });
  it("jeton vérifié avant l'organisation de la ligne ; photo : no-store, réencodée (jamais l'original)", () => {
    expect(page.indexOf("verifyProjectToken")).toBeLessThan(page.indexOf("return dansOrgDeLigne"));
    expect(route).toMatch(/verifyProjectToken\(a1\.params\.id, a1\.params\.sig\)/);
    expect(route).toMatch(/"Cache-Control", "no-store"/);
    expect(route).toMatch(/miniature\(/);
  });
  it("les lectures ne prennent jamais coûts, heures, fournisseurs ni sous-traitants", () => {
    const lecture = lib.slice(lib.indexOf("export async function lireSuiviClient"), lib.indexOf("export async function ouvrirSuiviPublic"));
    expect(lecture).not.toMatch(/budget|heures|cout|vendor|fournisseur|sousTraitant|aiDraft|montantEstime|prixUnitaire/i);
  });
});
