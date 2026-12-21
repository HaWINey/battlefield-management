import { describe, expect, it } from "vitest";
import type { SoumissionDraft } from "@/lib/soumission-ai";
import { IDENTITE_OPERATRICE } from "@/lib/organisation/identites.test.data";
import { appliquerOption, appliquerSoumission, validerOption, validerSoumission, type ContenuOption, type ContenuPdf } from "./contenu-pdf";
import { EXEMPLE_CONTENU_DETAILLE, BLOC_ARMOIRES_COMPTOIRS } from "./exemple-detaille";
import { cleImage, modeleDetaille, repartir } from "./modele-detaille";
import { calculerMontants } from "./montants";
import { lignesDevis } from "@/lib/soumission-choix";
import { rolesDepuisContenu } from "./contenu-pdf";

const PRIX: Record<number, number> = { 1: 41610, 2: 10725, 3: 23335, 4: 5185, 5: 2300, 6: 1000, 7: 500, 8: 625, 9: 385, 10: 2050, 11: 505, 12: 700, 13: 1700, 14: 775, 15: 375, 16: 3490 };

function contenu(bloc = "bloc-1"): ContenuPdf {
  const options: Record<string, ContenuOption> = {};
  for (const o of EXEMPLE_CONTENU_DETAILLE.options) {
    const { numero, ...reste } = o as { numero: number } & Record<string, unknown>;
    const v = validerOption({ ...reste, ...(reste.materiauxId ? { materiauxId: bloc } : {}) }, `o${numero}`);
    if (!v.ok) throw new Error(v.erreur);
    options[String(numero)] = appliquerOption(null, v.valeur);
  }
  const s = validerSoumission({ ...EXEMPLE_CONTENU_DETAILLE.soumission, titre: "Cuisine et salles de bain", rabaisNote: "Une seule mobilisation, moins de jours de chantier" });
  if (!s.ok) throw new Error(s.erreur);
  return { soumission: appliquerSoumission(null, s.valeur), options };
}

const draft = (c: ContenuPdf | null = contenu()): SoumissionDraft => ({
  client: { nom: "Julie Essai", adresse: "12 rue des Érables, Québec, G1B 2C3", telephone: null, courriel: null },
  projet: "Rénovation", validite: "30 jours", structure: "A_LA_CARTE", reglesCombinaison: null, garantie2ans: false,
  garantie: { active: true, dureeMois: 24, texte: null }, signatureOperatrice: false, acomptePct: 25, versements: [25, 25, 25, 25],
  options: Object.entries(PRIX).map(([n, ht]) => ({ numero: Number(n), titre: Number(n) > 4 ? `Ajout : option ${n}` : `Partie ${n} : travaux`, description: "Desc", etapes: ["Démolition", "Pose"], ht, tps: 0, tvq: 0, ttc: 0 })),
  inclusions: [], exclusions: [], notes: [], avertissements: [], totaux: { ht: 0, tps: 0, tvq: 0, ttc: 0, acompte: 0, solde: 0 },
  contenu: c,
});

const tout = (d: SoumissionDraft) => { const c = d.contenu!; return new Set([c.soumission?.imageCouverture, ...Object.values(c.options ?? {}).flatMap((o) => o.images ?? [])].filter(Boolean).map((im) => cleImage(im!))); };
/** Montants imprimés avec des espaces insécables (jamais coupés en fin de ligne) : normalisés pour les comparer. */
const sp = <T,>(x: T): T => JSON.parse(JSON.stringify(x).replace(/\u00a0/g, " "));
const m = (d = draft(), dispo?: Set<string>) => sp(modeleDetaille({ d, identite: IDENTITE_OPERATRICE, emission: new Date("2026-12-07T12:00:00"), blocs: { "bloc-1": BLOC_ARMOIRES_COMPTOIRS }, disponibles: dispo ?? tout(d) }));

describe("PDF détaillé : modèle du cas détaillé", () => {
  it("couverture sans aucun prix, un encadré par partie", () => {
    const x = m();
    expect(x.couverture.titre).toBe("Cuisine et salles de bain");
    expect(x.couverture.client).toBe("Julie Essai");
    expect(x.couverture.intro).toMatch(/^12 rue des Érables, Québec\. Une cuisine neuve/);
    expect(x.couverture.encadres).toEqual([
      { libelle: "Option 1", nom: "Cuisine", duree: "Environ 6 jours de travaux" },
      { libelle: "Option 2", nom: "Céramique du rez-de-chaussée", duree: "Environ 5 jours de travaux" },
      { libelle: "Option 3", nom: "Salle de bain de l'étage", duree: "Environ 7,5 jours de travaux" },
      { libelle: "Option 4", nom: "Salle de lavage", duree: "Environ 3,5 jours de travaux" },
    ]);
    expect(JSON.stringify(x.couverture)).not.toMatch(/\$/);
    expect(x.enteteDroite).toBe("Cuisine et salles de bain Essai");
  });

  it("ordre des pages : cuisine, matériaux, céramique + lavage (petites, même page), salle de bain", () => {
    const pages = m().pages.map((p) => (p.type === "materiaux" ? "materiaux" : p.options.map((o) => o.numero).join("+")));
    expect(pages).toEqual(["1", "materiaux", "2+4", "3"]);
  });

  it("page d'option : 2 images, sections en 2 colonnes, fait par vous, bandeau de prix", () => {
    const o = (m().pages[0] as { options: import("./modele-detaille").OptionModele[] }).options[0];
    expect(o.titre).toBe("La cuisine");
    expect(o.images).toHaveLength(2);
    expect(o.colonnes[0].map((s) => s.titre)).toEqual(["Armoires sur mesure, installées"]);
    expect(o.colonnes[1].map((s) => s.titre)).toEqual(["Comptoirs et dosseret", "Plomberie et électricité", "Murs et finition"]);
    expect(o.faitParClient).toEqual(["Démolition de la cuisine actuelle avant notre arrivée"]);
    expect(o.bandeau).toEqual({ libelle: "Option 1 · Cuisine", duree: "Environ 6 jours de travaux", prix: "41 610 $", detail: "avant taxes · 47 841,10 $ taxes incluses" });
  });

  it("une image absente n'est jamais imprimée (pas de cadre vide)", () => {
    const x = m(draft(), new Set());
    expect(x.couverture.image).toBeNull();
    expect((x.pages[0] as { options: { images: unknown[] }[] }).options[0].images).toEqual([]);
  });

  it("tableau des prix : parties, séparément, rabais, ensemble (au cent près comme détaillé)", () => {
    const r = m().prix.rangees.map((x) => [x.libelle, x.ht, x.tps, x.tvq, x.ttc]);
    expect(r).toEqual([
      ["Cuisine", "41 610,00 $", "2 080,50 $", "4 150,60 $", "47 841,10 $"],
      ["Céramique du rez-de-chaussée", "10 725,00 $", "536,25 $", "1 069,82 $", "12 331,07 $"],
      ["Salle de bain de l'étage", "23 335,00 $", "1 166,75 $", "2 327,67 $", "26 829,42 $"],
      ["Salle de lavage", "5 185,00 $", "259,25 $", "517,20 $", "5 961,45 $"],
      ["Les quatre parties prises séparément", "80 855,00 $", "4 042,75 $", "8 065,29 $", "92 963,04 $"],
      ["Rabais si on fait tout dans le même chantier", "−1 595,00 $", "", "", ""],
      ["Les quatre ensemble", "79 260,00 $", "3 963,00 $", "7 906,19 $", "91 129,19 $"],
    ]);
    expect(m().prix.rangees[1].desc).toBe("Cuisine, salle à manger, entrée, corridor, garde-robe et passage, environ 375 pi² · environ 5 jours");
    expect(m().prix.titre).toBe("Les quatre parties du projet");
  });

  it("conditions générées (validité, finis, mesures, versements, garantie)", () => {
    expect(m().prix.conditions).toEqual([
      "Prix valides 30 jours",
      "Choix final des finis avec les échantillons avant la commande",
      "Mesures à confirmer sur place après la signature, avant la commande des matériaux",
      "Paiement en quatre versements de 25 % : à la signature, au début des travaux, à mi-chantier et à la fin des travaux",
      "Garantie de 2 ans sur nos travaux",
    ]);
  });

  it("ajouts groupés par partie (5 cuisine, 7 salle de bain)", () => {
    const a = m().ajouts!;
    expect(a.groupes.map((g) => [g.titre, g.lignes.length])).toEqual([["CUISINE", 5], ["SALLE DE BAIN DE L'ÉTAGE", 7]]);
    expect(a.groupes[0].lignes[0]).toMatchObject({ nom: "Comptoirs de quartz", ht: "2 300,00 $", ttc: "2 644,43 $" });
  });

  it("versements par partie et ensemble ; le dernier absorbe l'arrondi", () => {
    const e = m().etapes;
    expect(e.colonnes).toEqual(["25 % signature", "25 % début", "25 % mi-chantier", "25 % fin"]);
    expect(e.lignes[0].montants).toEqual(["11 960,28 $", "11 960,28 $", "11 960,28 $", "11 960,26 $"]);
    expect(e.lignes[4]).toEqual({ libelle: "Les quatre ensemble", montants: ["22 782,30 $", "22 782,30 $", "22 782,30 $", "22 782,29 $"], accent: true });
    expect(e.contact).toBe("Des questions ? Alex Admin · 418 555-0142");
    expect(e.garantie).toBe("Garantie de 2 ans sur nos travaux.");
  });
});

describe("PDF détaillé : autres cas", () => {
  it("option sans contenu : titre, description, travaux de l'estimation, prix", () => {
    const d = draft({ options: { "2": { parent: 1 } } });
    const o = (sp(modeleDetaille({ d: { ...d, options: d.options.slice(0, 2) }, identite: IDENTITE_OPERATRICE, emission: new Date() })).pages[0] as { options: import("./modele-detaille").OptionModele[] }).options[0];
    expect(o.titre).toBe("Partie 1 : travaux");
    expect(o.intro).toBe("Desc");
    expect(o.colonnes.flat().flatMap((s) => s.puces)).toEqual(["Démolition", "Pose"]);
    expect(o.bandeau.prix).toBe("41 610 $");
  });

  it("dispositions au choix (Essaib) : « choisissez », ni ensemble ni rabais", () => {
    const c: ContenuPdf = { options: { "1": { role: "CHOIX", groupe: "disposition" }, "2": { role: "CHOIX", groupe: "disposition" }, "3": { parent: 1 }, "4": { parent: 2 } } };
    const d = { ...draft(c), options: draft(c).options.slice(0, 4) };
    const x = modeleDetaille({ d, identite: IDENTITE_OPERATRICE, emission: new Date() });
    expect(x.prix.rangees).toHaveLength(2);
    expect(x.prix.rangees.some((r) => /ensemble|séparément|Rabais/.test(r.libelle))).toBe(false);
    expect(x.prix.noteChoix).toMatch(/^Choisissez une des options/);
    expect(x.etapes.lignes.some((l) => /ensemble/.test(l.libelle))).toBe(false);
  });

  it("colonnes : celles imposées d'abord, le reste équilibre", () => {
    const [g, d] = repartir([{ titre: "A", puces: ["x", "y", "z"] }, { titre: "B", puces: ["x"], colonne: 1 }, { titre: "C", puces: ["x", "y"] }]);
    expect(g.map((s) => s.titre)).toEqual(["A", "B"]);
    expect(d.map((s) => s.titre)).toEqual(["C"]);
  });

  it("plage : max = toutes les parties et tous les ajouts, min = la partie la moins chère seule", () => {
    const d = draft();
    const lignes = lignesDevis({ ...d, options: rolesDepuisContenu(d.options, d.contenu) } as never).map((l, i) => ({ id: `l${i + 1}`, ...l }));
    const p = calculerMontants(lignes, { versements: [25, 25, 25, 25] });
    expect(p.min.ht).toBe(5185);
    expect(p.max.ids).toHaveLength(16);
  });
});

describe("PDF détaillé : rendu", () => {
  it("le document se rend sans erreur (couverture, pages, prix, ajouts, étapes)", async () => {
    const { renderToBuffer } = await import("@react-pdf/renderer");
    const { createElement } = await import("react");
    const { SoumissionDetailleePdf } = await import("@/lib/pdf/soumission-detaillee-pdf");
    const x = modeleDetaille({ d: draft(), identite: IDENTITE_OPERATRICE, emission: new Date(), blocs: { "bloc-1": BLOC_ARMOIRES_COMPTOIRS } });
    const pdf = Buffer.from(await renderToBuffer(createElement(SoumissionDetailleePdf, { identite: IDENTITE_OPERATRICE, m: x, images: {} }) as never));
    expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
    const pages = (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    expect(pages).toBeGreaterThanOrEqual(7);
    if (process.env.SORTIE_PDF) (await import("node:fs")).writeFileSync(process.env.SORTIE_PDF, pdf);
  }, 30_000);
});

describe("Phase 3 : format, cas limites rendus", () => {
  const rendre = async (d: SoumissionDraft) => {
    const { renderToBuffer } = await import("@react-pdf/renderer");
    const { createElement } = await import("react");
    const { SoumissionDetailleePdf } = await import("@/lib/pdf/soumission-detaillee-pdf");
    const x = modeleDetaille({ d, identite: IDENTITE_OPERATRICE, emission: new Date() });
    const pdf = Buffer.from(await renderToBuffer(createElement(SoumissionDetailleePdf, { identite: IDENTITE_OPERATRICE, m: x, images: {} }) as never));
    // Module interne (l'index de pdf-parse lit un fichier de test au chargement) — comme lib/pdf-extract.ts.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const pdfParse = require("pdf-parse/lib/pdf-parse.js") as (b: Buffer) => Promise<{ numpages: number; text: string }>;
    return pdfParse(pdf);
  };

  it("format : demandé, sinon le précédent, sinon intérieur = détaillé ; un brouillon d'avant reste simple", async () => {
    const { formatRetenu } = await import("@/lib/estimate/generer-soumission");
    expect(formatRetenu({ type: "RENOVATION_INTERIEURE" })).toBe("detaille");
    expect(formatRetenu({ type: "EXTERIEUR" })).toBe("simple");
    expect(formatRetenu({ demande: "simple", type: "RENOVATION_INTERIEURE" })).toBe("simple");
    expect(formatRetenu({ precedent: "detaille", type: "EXTERIEUR", regeneration: true })).toBe("detaille");
    expect(formatRetenu({ type: "RENOVATION_INTERIEURE", regeneration: true })).toBe("simple");
    expect(formatRetenu({ type: "RENOVATION_INTERIEURE", regeneration: true, contenuDetaille: true })).toBe("detaille");
  });

  it("test 2 — Essaib (2 dispositions au choix + 2 ajouts) : « choisissez », ni ensemble ni rabais", async () => {
    const c: ContenuPdf = { options: { "1": { role: "CHOIX", groupe: "disposition", nomCourt: "Disposition en L" }, "2": { role: "CHOIX", groupe: "disposition", nomCourt: "Disposition avec îlot" }, "3": { parent: 1 }, "4": { parent: 2 } } };
    const d = { ...draft(c), options: draft(c).options.slice(0, 4) };
    const r = await rendre(d);
    expect(r.text).toMatch(/Choisissez une des options/);
    expect(r.text).not.toMatch(/ensemble|séparément|Rabais si on fait tout/);
    expect(r.text).toMatch(/Pour aller plus loin/);
  }, 30_000);

  it("test 3 — options sans contenu : titre, travaux, prix ; aucune page vide", async () => {
    const d = { ...draft(null), contenu: null, options: draft(null).options.slice(0, 2) };
    const r = await rendre(d);
    expect(r.text).toMatch(/Partie 1 : travaux/);
    expect(r.text).toMatch(/41\s610\s\$/);
    expect(r.numpages).toBe(5); // couverture, 2 options, prix, étapes
  }, 30_000);

  it("test 4 — option très longue : elle continue sur les pages suivantes, pied de page sur chaque page", async () => {
    const longue: ContenuPdf = { options: { "1": { titrePdf: "Très longue", sections: Array.from({ length: 12 }, (_, i) => ({ titre: `Section ${i + 1}`, puces: Array.from({ length: 12 }, (_, k) => `Puce ${k + 1} de la section ${i + 1}, assez longue pour occuper une ligne entière du document`) })) } } };
    const d = { ...draft(longue), options: draft(longue).options.slice(0, 1) };
    const r = await rendre(d);
    expect(r.numpages).toBeGreaterThan(4);
    expect((r.text.match(/RBQ 1234-5678-9-01 · exemple-construction\.ca/g) ?? []).length).toBe(r.numpages);
    expect(r.text).toMatch(/Section 12/);
  }, 30_000);
});
