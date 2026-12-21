import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import demoCuisine from "./fixtures/demo-cuisine.json";
import { CATALOGUE_PILOTE, FAMILLE_DU_ROLE } from "./materials/catalogue";
import { calculerMetre } from "./metre";
import { configSceneSchema, type ConfigScene, type RoleFini } from "./scene/schema";
import { decouperDetails, garantieDuPoste, lireFiche, lotDeNote, modifierPoste, posteDuRole, postesInstalles, texteposte, type FicheInstalle, type GarantiePoste } from "./installe";
import { libelleElement, libelleOuvrant, SignalementInvalide, titreSignalement, verifierElement, verifierTexte } from "./signalement";
import { choisirPhotosPortfolio, lirePortfolio, nomFichierPortfolio, type PhotoProjet } from "./portfolio";
import { choisirGarantie, type ContratGaranties } from "@/lib/service/garantie";

const scene: ConfigScene = configSceneSchema.parse(demoCuisine);
const familleDuRole = (role: string) => scene.finis[role as RoleFini]?.catalogue ?? FAMILLE_DU_ROLE[role as RoleFini] ?? null;
const GARANTIES: GarantiePoste[] = [
  { travaux: "Rénovation de cuisine", dureeMois: 12, expiration: "2027-12-04", etat: "EN_VIGUEUR" },
  { travaux: "Armoires (ébénisterie)", dureeMois: 60, expiration: "2031-12-04", etat: "EN_VIGUEUR" },
];

describe("J1 fiche « installé »", () => {
  it("détails du fini : format, pose, joint, autres", () => {
    expect(decouperDetails(["3 × 12 po", "pose verticale", "joint gris 1/16 po", "hauteur standard de 18 po"]))
      .toEqual({ format: "3 × 12 po", pose: "verticale", joint: "gris 1/16 po", autres: ["hauteur standard de 18 po"] });
    expect(decouperDetails(["portes shaker"])).toEqual({ format: null, pose: null, joint: null, autres: ["portes shaker"] });
  });

  it("lot lu dans la note d'une ligne d'achat", () => {
    expect(lotDeNote("Reçu au comptoir, lot 2219A, boîte 3")).toBe("2219A");
    expect(lotDeNote("Lot # B-77")).toBe("B-77");
    expect(lotDeNote("aucun")).toBeNull();
  });

  it("garantie du poste : ligne qui nomme le poste, sinon celle de la pièce", () => {
    expect(garantieDuPoste("armoires:bas", GARANTIES, "Cuisine Démo")?.travaux).toBe("Armoires (ébénisterie)");
    expect(garantieDuPoste("comptoir", GARANTIES, "Cuisine Démo")?.travaux).toBe("Rénovation de cuisine");
    expect(garantieDuPoste("dosseret", [], "Cuisine")).toBeNull();
  });

  it("postes de la scène Démo : fournisseur et lot de la liste d'achat reçue, saisies gardées au refigeage", () => {
    const metre = calculerMetre(scene, null, CATALOGUE_PILOTE, null);
    const ligne = metre.lignes.find((l) => l.pourEstimation && l.quantiteCommande > 0 && l.fini)!;
    const famille = familleDuRole(ligne.role!)!;
    const liens = new Map([[`${famille}/${ligne.fini!.cle}`, { materialId: "m1", nom: "Produit X", unite: ligne.unite, vendorId: "v1", vendorNom: "Catalogue", prix: 10 }]]);
    const achats = [
      { sourceRef: `3d:${ligne.cle}`, statut: "ANNULE", vendorNom: "Annulé inc.", note: "lot 000", recuLe: null },
      { sourceRef: `3d:${ligne.cle}`, statut: "RECU", vendorNom: "Céramique Québec", note: "lot 22A", recuLe: new Date("2026-11-20T15:00:00Z") },
    ];
    const postes = postesInstalles(metre, { liens, familleDuRole, achats, garanties: GARANTIES, typePiece: "Cuisine" });
    const p = postes.find((x) => x.cle === ligne.cle)!;
    expect(p.produit).toBe("Produit X");
    expect(p.fournisseur).toBe("Céramique Québec");
    expect(p.lot).toBe("22A");
    expect(p.achat).toEqual({ statut: "RECU", recuLe: "2026-11-20" });
    expect(p.garantie).not.toBeNull();
    const fiche: FicheInstalle = { figeeLe: "2026-12-04T00:00:00Z", par: "L'admin", pieces: [{ configurateurId: "c1", titre: "Cuisine", version: 3, source: null, postes }] };
    modifierPoste(fiche, "c1", ligne.cle, { lot: "LOT-9", code: "SKU-1", note: "  surplus au sous-sol " });
    const refige = postesInstalles(metre, { liens, familleDuRole, achats, garanties: GARANTIES, anciens: fiche.pieces[0].postes });
    const r = refige.find((x) => x.cle === ligne.cle)!;
    expect([r.lot, r.code, r.note]).toEqual(["LOT-9", "SKU-1", "surplus au sous-sol"]);
    expect(texteposte(r)).toContain("lot LOT-9");
    expect(lireFiche(fiche)).toBe(fiche);
    expect(lireFiche({ rien: 1 })).toBeNull();
    expect(() => modifierPoste(fiche, "c1", "inexistant", { lot: "x" })).toThrow();
  });

  it("poste d'un rôle touché (armoires du bas → poste armoires:bas)", () => {
    const fiche: FicheInstalle = { figeeLe: "x", par: "y", pieces: [{ configurateurId: "c1", titre: "Cuisine", version: 1, source: null, postes: [
      { cle: "armoires:bas", poste: "Armoires du bas", role: null, fini: "Blanc", format: null, pose: null, joint: null, autres: [], produit: null, fournisseur: null, lot: null, code: null, quantite: 8, unite: "un.", achat: null, garantie: null, note: null },
      { cle: "comptoir", poste: "Comptoirs", role: "comptoir", fini: "Quartz", format: null, pose: null, joint: null, autres: [], produit: null, fournisseur: null, lot: null, code: null, quantite: 40, unite: "pi²", achat: null, garantie: null, note: null },
    ] }] };
    expect(posteDuRole(fiche, "armoiresBas")?.poste.cle).toBe("armoires:bas");
    expect(posteDuRole(fiche, "comptoir")?.poste.cle).toBe("comptoir");
    expect(posteDuRole(fiche, "plancher")).toBeNull();
    expect(posteDuRole(null, "comptoir")).toBeNull();
  });
});

describe("J2 signalement depuis la 3D", () => {
  it("texte et endroit vérifiés ; rien de ce qui est inattendu n'est gardé", () => {
    expect(() => verifierTexte("  ")).toThrow(SignalementInvalide);
    expect(() => verifierTexte("x".repeat(1001))).toThrow(SignalementInvalide);
    expect(verifierTexte("  Le tiroir frotte ")).toBe("Le tiroir frotte");
    expect(verifierElement(null)).toBeNull();
    expect(verifierElement({ module: "<script>", role: "pirate", point: [1, 2] })).toBeNull();
    expect(verifierElement({ module: "b3", zone: "ilot", role: "armoiresBas", ouvrant: "b3:t0", point: [10.04, 20, 30], extra: "x" }))
      .toEqual({ module: "b3", zone: "ilot", role: "armoiresBas", ouvrant: "b3:t0", point: [10, 20, 30] });
  });

  it("libellé recalculé sur la scène : façade, module, zone, rôle", () => {
    expect(libelleOuvrant("b3:t0")).toBe("Tiroir");
    expect(libelleOuvrant("b3:p1")).toBe("Porte");
    expect(libelleOuvrant("lv1:lv")).toBe("Porte du lave-vaisselle");
    const m = scene.elementsFixes.find((x) => x.type === "armoireBas") ?? scene.zones.flatMap((z) => [...(z.base ?? []), ...(z.variantes ?? []).flatMap((v) => v.modules)]).find((x) => x.type === "armoireBas")!;
    const l = libelleElement(scene, { module: m.id ?? null, zone: null, role: "armoiresBas", ouvrant: `${m.id}:t0`, point: null });
    expect(l).toMatch(/^Tiroir — Armoire du bas/);
    expect(libelleElement(null, { module: null, zone: null, role: "comptoir", ouvrant: null, point: [1, 2, 3] })).toBe("Comptoirs");
    expect(titreSignalement("ce tiroir   frotte", "Tiroir — Armoire du bas")).toBe("Tiroir — Armoire du bas : ce tiroir frotte");
  });

  it("garantie : la ligne du poste touché passe en premier si elle est en vigueur", () => {
    const contrats: ContratGaranties[] = [{ quoteId: "q", numero: "SOU-1", projectId: "p", projet: "Cuisine", signeLe: "2026-01-01", finDesTravaux: "2026-02-01", garanties: [
      { travaux: "Rénovation de cuisine", dureeMois: 12, expiration: "2027-02-01", visitesMax: 2, etat: "EN_VIGUEUR" },
      { travaux: "Armoires", dureeMois: 60, expiration: "2031-02-01", visitesMax: 2, etat: "EN_VIGUEUR" },
    ] }];
    expect(choisirGarantie(contrats, "p").ligne).toBe("Armoires");
    expect(choisirGarantie(contrats, "p", "Rénovation de cuisine").ligne).toBe("Rénovation de cuisine");
  });

  it("route publique : jeton vérifié avant l'organisation, limites par IP et par projet, aucun cache ; page sans <form>", () => {
    const SRC = path.resolve(__dirname, "../..");
    for (const r of ["signalement", "portfolio"]) {
      const route = readFileSync(path.join(SRC, `app/api/public/suivi/[id]/[sig]/${r}/route.ts`), "utf8");
      expect(route.indexOf("verifyProjectToken(a1.params.id, a1.params.sig)")).toBeGreaterThan(0);
      expect(route.indexOf("verifyProjectToken(a1.params.id, a1.params.sig)")).toBeLessThan(route.indexOf("return dansOrgDeLigne"));
      expect(route).toMatch(/"Cache-Control": "no-store"/);
      expect(route).toMatch(/limiteParFenetre\(`[a-z]+:ip:/);
    }
    const sig = readFileSync(path.join(SRC, "app/api/public/suivi/[id]/[sig]/signalement/route.ts"), "utf8");
    expect(sig).toMatch(/limiteParFenetre\(`signalement:projet:/);
    const page = readFileSync(path.join(SRC, "app/suivi/[id]/[sig]/page.tsx"), "utf8");
    expect(page).not.toMatch(/<form|"use server"/);
  });

  it("aucun prix ni coût ne part vers la page client (G4 réservé à l'éditeur)", () => {
    const SRC = path.resolve(__dirname, "../..");
    const pageClient = readFileSync(path.join(SRC, "components/configurateur/page-client.tsx"), "utf8");
    expect(pageClient).not.toMatch(/couts=|liensPrix|coutsOptions/);
    for (const f of ["components/configurateur/conception-suivi.tsx", "components/configurateur/signaler-probleme.tsx", "app/suivi/[id]/[sig]/page.tsx"]) {
      expect(readFileSync(path.join(SRC, f), "utf8")).not.toMatch(/couts|liensPrix|prixUnitaire|installe/);
    }
  });
});

describe("J3 portfolio", () => {
  const photo = (id: string, jour: string, photoAvis: string | null = null): PhotoProjet => ({ id, nom: id, date: new Date(`${jour}T12:00:00Z`), photoAvis });
  it("photos choisies pour l'avis d'abord", () => {
    const r = choisirPhotosPortfolio([photo("a", "2026-10-01", "AVANT"), photo("b", "2026-10-05"), photo("c", "2026-11-30", "APRES")], {});
    expect(r.avant.map((x) => x.id)).toEqual(["a"]);
    expect(r.apres.map((x) => x.id)).toEqual(["c"]);
  });
  it("sinon par date : avant le début, après la fin ; jamais des deux côtés", () => {
    const ph = [photo("p1", "2026-10-01"), photo("p2", "2026-10-02"), photo("p3", "2026-10-20"), photo("p4", "2026-11-30"), photo("p5", "2026-12-01")];
    const r = choisirPhotosPortfolio(ph, { debut: new Date("2026-10-10T00:00:00Z"), fin: new Date("2026-11-30T00:00:00Z") });
    expect(r.avant.map((x) => x.id)).toEqual(["p1", "p2"]);
    expect(r.apres.map((x) => x.id)).toEqual(["p4", "p5"]);
    const seule = choisirPhotosPortfolio([photo("x", "2026-10-01")], {});
    expect(seule.apres.map((x) => x.id)).toEqual(["x"]);
    expect(seule.avant).toEqual([]);
  });
  it("lecture sûre et noms sans donnée du client", () => {
    expect(lirePortfolio(null)).toEqual({ permission: null, lot: null });
    expect(lirePortfolio({ permission: { permis: true, le: "2026-12-04", par: "CLIENT" } }).permission?.permis).toBe(true);
    expect(nomFichierPortfolio(2, "3D", "png")).toBe("Portfolio 2 - 3D.png");
    expect(nomFichierPortfolio(3, "apres", ".jpg")).toBe("Portfolio 3 - après.jpg");
  });
});
