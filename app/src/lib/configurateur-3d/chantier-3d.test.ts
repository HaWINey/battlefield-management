import { describe, expect, it } from "vitest";
import demoCuisine from "./fixtures/demo-cuisine.json";
import { calculerMetre } from "./metre";
import { devisParSpecialite } from "./devis-specialites";
import { CATALOGUE_PILOTE, FAMILLE_DU_ROLE } from "./materials/catalogue";
import { configSceneSchema, type ConfigScene } from "./scene/schema";
import { achatsPrevus3d, ecartsAchats3d, placerTaches3d, tachesPrevues3d, ORIGINE_3D, TAUX_DEPART, type AchatExistant, type LienAchat } from "./chantier-3d";
import { computeEndDate, nextBusinessDay, shiftBusinessDays } from "@/lib/planning";
import { csvCaissons, debutAGauche, listeCaissons, pouces } from "./caissons-ebeniste";

const DEMO = configSceneSchema.parse(demoCuisine);
const famille = (role: string) => DEMO.finis[role as keyof typeof DEMO.finis]?.catalogue ?? FAMILLE_DU_ROLE[role as keyof typeof FAMILLE_DU_ROLE] ?? null;
const CAL = { fin: computeEndDate, decaler: shiftBusinessDays, prochain: nextBusinessDay };

/** Pièce simple : deux bas de 30 po et un haut de 30 po sur le mur A (face y+), dosseret, plancher. */
function simple(extra: Record<string, unknown> = {}): ConfigScene {
  return configSceneSchema.parse({
    version: 1, unite: "po", plafond: 96,
    pieces: [{ id: "p", nom: "Cuisine", polygone: [[0, 0], [120, 0], [120, 100], [0, 100]] }],
    murs: [
      { id: "A", de: [0, 0], a: [120, 0] }, { id: "B", de: [120, 0], a: [120, 100] },
      { id: "C", de: [120, 100], a: [0, 100] }, { id: "D", de: [0, 100], a: [0, 0] },
    ],
    elementsFixes: [
      { type: "armoireBas", id: "b1", mur: "A", de: 0, a: 30 },
      { type: "armoireBas", id: "b2", mur: "A", de: 30, a: 60 },
      { type: "dosseret", id: "dos", mur: "A", de: 0, a: 60 },
      { type: "armoireHaut", id: "h1", mur: "A", de: 0, a: 30 },
    ],
    zones: [],
    finis: {
      dosseret: { catalogue: "dosserets", defaut: "zellige-blanc-casse" },
      plancher: { catalogue: "planchers", defaut: "chene-pale" },
      comptoir: { catalogue: "comptoirs", defaut: "quartz-blanc-pur" },
      murs: { catalogue: "peinture", defaut: "blanc" },
      armoiresBas: { catalogue: "armoires", defaut: "noir" },
      armoiresHaut: { catalogue: "armoires", defaut: "grege" },
      poignees: { catalogue: "quincaillerie", defaut: "noir-mat" },
    },
    vues: [], client: { titre: "Essai" },
    ...extra,
  });
}

describe("liste d'achat depuis la 3D (I3)", () => {
  const metre = calculerMetre(DEMO, null, CATALOGUE_PILOTE);
  const prevus = achatsPrevus3d(metre, new Map(), famille, 3);

  it("une ligne par ligne du métré reprise dans l'estimation, clé 3d:, à préciser sans produit relié", () => {
    expect(prevus.length).toBe(metre.lignes.filter((l) => l.pourEstimation && l.quantiteCommande > 0).length);
    expect(prevus.every((p) => p.sourceRef.startsWith("3d:") && p.aPreciser && p.description.endsWith("à préciser"))).toBe(true);
    expect(new Set(prevus.map((p) => p.sourceRef)).size).toBe(prevus.length);
    const dos = prevus.find((p) => p.sourceRef === "3d:dosseret")!;
    expect(dos.quantite).toBe(metre.lignes.find((l) => l.cle === "dosseret")!.quantiteCommande);
    expect(dos.note).toContain("version 3 signée");
    expect(prevus.filter((p) => p.mode === "SOUS_TRAITANT").map((p) => p.sourceRef).every((r) => /armoires|comptoir/.test(r))).toBe(true);
  });

  it("produit relié : matériau, fournisseur, prix et conversion de la peinture en gallons", () => {
    const liens = new Map<string, LienAchat | null>();
    const pei = metre.lignes.find((l) => l.cle.startsWith("peinture:"))!;
    liens.set(`${famille(pei.role!)}/${pei.fini!.cle}`, { materialId: "m1", nom: "Peinture latex", unite: "gallon", vendorId: "v1", vendorNom: "BMR", prix: 50 });
    const p = achatsPrevus3d(metre, liens, famille, 1).find((x) => x.sourceRef === `3d:${pei.cle}`)!;
    expect(p).toMatchObject({ materialId: "m1", vendorId: "v1", unite: "gallon", prixUnitaireEstime: 50, aPreciser: false });
    expect(p.quantite).toBe(Math.ceil((pei.quantiteCommande * 2) / 350));
    expect(p.note).toContain("converti");
  });

  const existant = (p: (typeof prevus)[number], e: Partial<AchatExistant> = {}): AchatExistant => ({
    id: `e-${p.sourceRef}`, origine: ORIGINE_3D, sourceRef: p.sourceRef, description: p.description, quantite: p.quantite, unite: p.unite, materialId: p.materialId, vendorId: p.vendorId,
    statut: "A_ACHETER", modifieManuellement: false, purchaseOrderId: null, ...e,
  });

  it("relancer sans changement : aucun ajout (pas de doublon)", () => {
    const e = ecartsAchats3d(prevus, prevus.map((p) => existant(p)));
    expect(e.every((x) => x.genre === "inchange")).toBe(true);
  });

  it("mise à jour des lignes encore à acheter ; commandées, sur un bon, modifiées ou annulées gardées", () => {
    const [a, b, c, d, f] = prevus;
    const ex = [existant(a, { quantite: a.quantite + 5 }), existant(b, { statut: "COMMANDE" }), existant(c, { purchaseOrderId: "po" }), existant(d, { modifieManuellement: true, quantite: 1 }), existant(f, { statut: "ANNULE", modifieManuellement: true })];
    const e = ecartsAchats3d(prevus.slice(0, 5), ex);
    expect(e.map((x) => x.genre)).toEqual(["maj", "garde", "garde", "garde", "garde"]);
  });

  it("ligne 3D disparue : annulée si encore modifiable ; autres origines jamais touchées ; produit changé = remplacer", () => {
    const [a, b] = prevus;
    const e = ecartsAchats3d([b], [
      existant(a), { ...existant(a), id: "manuel", origine: "MANUEL", sourceRef: null },
      existant(b, { materialId: "autre" }),
    ]);
    expect(e.find((x) => x.id === `e-${a.sourceRef}`)?.genre).toBe("annuler");
    expect(e.some((x) => x.id === "manuel")).toBe(false);
    expect(e.find((x) => x.sourceRef === b.sourceRef)?.genre).toBe("remplacer");
  });
});

describe("tâches du Gantt depuis la 3D (I4)", () => {
  const metre = calculerMetre(DEMO, null, CATALOGUE_PILOTE);
  const sections = devisParSpecialite(DEMO, null, CATALOGUE_PILOTE, metre);
  const plan = tachesPrevues3d(metre, sections, {});
  const par = (k: string) => plan.taches.find((t) => t.sourceRef === `3d:${k}`);

  it("tâches de la cuisine Démo : démolition, armoires par caisson, gabarit puis pose du comptoir, peinture, plancher, nettoyage", () => {
    for (const k of ["demolition", "peinture", "armoires", "comptoir-gabarit", "comptoir-pose", "plancher", "nettoyage"]) expect(par(k), k).toBeTruthy();
    const caissons = metre.caissons.reduce((s, c) => s + c.nombre, 0);
    expect(par("armoires")!.quantite).toBe(caissons);
    expect(par("armoires")!.dureeJours).toBe(Math.max(1, Math.ceil(caissons / 0.6 / 16)));
    expect(plan.dependances).toContainEqual({ de: "3d:comptoir-gabarit", vers: "3d:comptoir-pose", lagJours: 10 });
    expect(plan.dependances.some((d) => d.de === "3d:armoires" && d.vers === "3d:comptoir-gabarit")).toBe(true);
    expect(plan.taches.every((t) => t.dureeJours >= 1 && t.sourceRef.startsWith("3d:"))).toBe(true);
  });

  it("taux de l'entreprise utilisés (durée recalculée) ; délai de comptoir réglable ; sans démolition", () => {
    const lent = tachesPrevues3d(metre, sections, { INSTALL_ARMOIRE: { ...TAUX_DEPART.INSTALL_ARMOIRE, tauxProduction: 0.1 } }, { demolition: false, delaiComptoirJours: 5 });
    expect(lent.taches.find((t) => t.sourceRef === "3d:armoires")!.dureeJours).toBeGreaterThan(par("armoires")!.dureeJours);
    expect(lent.taches.some((t) => t.sourceRef === "3d:demolition")).toBe(false);
    expect(lent.dependances).toContainEqual({ de: "3d:comptoir-gabarit", vers: "3d:comptoir-pose", lagJours: 5 });
  });

  it("dates au plus tôt : chaque tâche commence après ses prédécesseurs (+ décalage), jours ouvrables", () => {
    const places = placerTaches3d(plan, new Date("2027-03-01T00:00:00Z"), CAL);
    const de = new Map(places.map((t) => [t.sourceRef, t]));
    for (const d of plan.dependances) expect(de.get(d.vers)!.debut > de.get(d.de)!.fin, `${d.de} → ${d.vers}`).toBe(true);
    const gab = de.get("3d:comptoir-gabarit")!, pose = de.get("3d:comptoir-pose")!;
    expect(new Date(pose.debut).getTime()).toBeGreaterThanOrEqual(shiftBusinessDays(new Date(gab.fin), 11).getTime());
    expect(places.every((t) => ![0, 6].includes(new Date(t.debut).getUTCDay()))).toBe(true);
  });

  it("scène simple sans évier ni îlot : pas de plomberie, céramique du dosseret avec séchage", () => {
    const s = simple();
    const m = calculerMetre(s, null, CATALOGUE_PILOTE);
    const p = tachesPrevues3d(m, devisParSpecialite(s, null, CATALOGUE_PILOTE, m), {});
    expect(p.taches.some((t) => t.sourceRef.startsWith("3d:plomberie"))).toBe(false);
    const dos = p.taches.find((t) => t.sourceRef === "3d:dosseret")!;
    expect(dos.workTaskCode).toBe("CERAMIQUE_POSE");
    expect(p.dependances.filter((d) => d.de === "3d:dosseret").every((d) => d.lagJours >= 1)).toBe(true);
  });
});

describe("export pour l'ébéniste (H4)", () => {
  it("pouces en fractions", () => {
    expect(pouces(30)).toBe("30");
    expect(pouces(30.5)).toBe("30 1/2");
    expect(pouces(23.9375)).toBe("23 15/16");
    expect(pouces(0.25)).toBe("1/4");
  });

  it("côté gauche vu de face selon l'orientation", () => {
    expect([debutAGauche("y+"), debutAGauche("x-"), debutAGauche("y-"), debutAGauche("x+")]).toEqual([true, true, false, false]);
  });

  it("scène simple : 3 caissons, dimensions, portes, charnières, couleur par zone, poignée", () => {
    const l = listeCaissons(simple(), null, CATALOGUE_PILOTE);
    const cs = l.caissons.filter((c) => c.genre === "caisson");
    expect(cs.length).toBe(3);
    expect(cs[0]).toMatchObject({ no: "C1", zone: "haut", largeur: 30 });
    expect(cs.filter((c) => c.zone === "bas").every((c) => c.largeur === 30 && c.tiroirs === c.portes && c.portes >= 1)).toBe(true);
    for (const c of cs) expect(c.charnieres.length).toBe(c.portes);
    const noir = CATALOGUE_PILOTE.find((f) => f.cle === "noir" && f.famille === "armoires")!.nom;
    expect(cs.find((c) => c.zone === "bas")!.couleur).toBe(noir);
    expect(cs[0].poignee).toMatch(/^Barre/);
    expect(l.totaux.caissons).toBe(3);
  });

  it("poignée encastrée : aucune quincaillerie", () => {
    const s = simple({ styles: { formePoignees: { defaut: "encastree" } } });
    const l = listeCaissons(s, null, CATALOGUE_PILOTE);
    expect(l.totaux.poignees).toBe(0);
    expect(l.caissons[0].poignee).toMatch(/Aucune/);
  });

  it("Démo : même nombre de caissons que le métré, portes et tiroirs identiques, CSV lisible sans nom du client", () => {
    const m = calculerMetre(DEMO, null, CATALOGUE_PILOTE);
    const l = listeCaissons(DEMO, null, CATALOGUE_PILOTE);
    expect(l.totaux.caissons).toBe(m.caissons.reduce((s, c) => s + c.nombre, 0));
    expect(l.totaux.portes + l.totaux.panneauxLaveVaisselle).toBe(m.facades.portes);
    expect(l.totaux.tiroirs).toBe(m.facades.tiroirs);
    expect(l.totaux.remplissages).toBe(m.facades.remplissages);
    expect(l.totaux.poignees).toBe(m.facades.poignees);
    const csv = csvCaissons(l, ["Cuisine, secteur Québec"]);
    expect(csv.startsWith("﻿Cuisine, secteur Québec")).toBe(true);
    expect(csv).toContain("No;Zone;Type;Largeur (po)");
    expect(csv.split("\r\n").filter((x) => /^C\d+;/.test(x)).length).toBe(l.totaux.caissons);
    expect(csv).not.toMatch(/Démo|Annie/i);
  });
});
