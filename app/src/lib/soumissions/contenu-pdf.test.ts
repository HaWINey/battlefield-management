import { describe, expect, it } from "vitest";
import {
  appliquerOption, appliquerSoumission, argentFr, contenuApresRegeneration, contenuDeLEstimation, contenuPourCopie, erreurContenu, lireContenu,
  numerosParties, rabaisDuContenu, rolesDepuisContenu, validerOption, validerSoumission, type ContenuOption, type ContenuPdf,
} from "./contenu-pdf";
import { calculerMontants, plageDuBrouillon, type LigneOption } from "./montants";
import { contexteOptions, montantsSelection } from "./selection-publique";
import { EXEMPLE_CONTENU_DETAILLE } from "./exemple-detaille";
import { lignesDevis } from "@/lib/soumission-choix";

// Cas de référence (plan 25) : 4 parties + 12 ajouts, prix avant taxes de SOU-2026-0121.
const PRIX: Record<number, number> = { 1: 41610, 2: 10725, 3: 23335, 4: 5185, 5: 2300, 6: 1000, 7: 500, 8: 625, 9: 385, 10: 2050, 11: 505, 12: 700, 13: 1700, 14: 775, 15: 375, 16: 3490 };

/** Contenu de l'exemple, au format du brouillon (par numéro), comme l'écrit soumission.contenuModifier. */
function contenuDetaille(): ContenuPdf {
  const options: Record<string, ContenuOption> = {};
  for (const o of EXEMPLE_CONTENU_DETAILLE.options) {
    const { numero, ...reste } = o as { numero: number } & Record<string, unknown>;
    const v = validerOption(reste, `option ${numero}`);
    if (!v.ok) throw new Error(v.erreur);
    options[String(numero)] = appliquerOption(null, v.valeur);
  }
  const s = validerSoumission(EXEMPLE_CONTENU_DETAILLE.soumission);
  if (!s.ok) throw new Error(s.erreur);
  return { soumission: appliquerSoumission(null, s.valeur), options };
}

const brouillon = (contenu: ContenuPdf | null = contenuDetaille()) => ({
  options: Object.entries(PRIX).map(([n, ht]) => ({ numero: Number(n), titre: `Option ${n}`, ht })),
  acomptePct: 25,
  versements: [25, 25, 25, 25],
  structure: "A_LA_CARTE",
  contenu,
});

/** Lignes du devis telles qu'écrites à la génération (rôles tirés du contenu). */
function lignesDetaille(): LigneOption[] {
  const d = brouillon();
  return lignesDevis({ ...d, options: rolesDepuisContenu(d.options, d.contenu) } as never).map((l, i) => ({ id: `l${i + 1}`, ...l }));
}

describe("rabais « si on fait tout dans le même chantier » (cas détaillé)", () => {
  const c = contenuDetaille();
  const rabais = rabaisDuContenu(brouillon().options, c)!;

  it("parties = options sans parent ; ajouts rattachés à leur partie (5 cuisine, 7 salle de bain)", () => {
    expect(numerosParties(brouillon().options, c)).toEqual([1, 2, 3, 4]);
    const roles = rolesDepuisContenu(brouillon().options as never[], c) as { numero: number; role: string; requiert: number[]; parDefaut: boolean }[];
    expect(roles.filter((o) => o.requiert?.[0] === 1).map((o) => o.numero)).toEqual([5, 6, 7, 8, 9]);
    expect(roles.filter((o) => o.requiert?.[0] === 3).map((o) => o.numero)).toEqual([10, 11, 12, 13, 14, 15, 16]);
    expect(roles.every((o) => o.role === "AJOUT")).toBe(true);
    expect(roles.filter((o) => o.parDefaut).map((o) => o.numero)).toEqual([1, 2, 3, 4]);
    expect(rabais).toEqual({ ht: 1595, parties: [1, 2, 3, 4] });
  });

  it("configuration pré-cochée = les 4 parties : 80 855 − 1 595 = 79 260 $ → 91 129,19 $ taxes incluses", () => {
    const p = calculerMontants(lignesDetaille(), { versements: [25, 25, 25, 25], rabais });
    expect(p.recommande.ids).toEqual(["l1", "l2", "l3", "l4"]);
    expect(p.recommande.rabais).toBe(1595);
    expect(p.recommande.ht).toBe(79260);
    expect(p.recommande.tps).toBe(3963);
    expect(p.recommande.tvq).toBe(7906.19);
    expect(p.recommande.ttc).toBe(91129.19);
    expect(p.recommande.versements).toEqual([22782.3, 22782.3, 22782.3, 22782.29]);
  });

  it("le rabais ne dépend pas des ajouts ; il disparaît dès qu'une partie manque", () => {
    const l = lignesDetaille();
    const avecAjouts = calculerMontants(l, { versements: [25, 25, 25, 25], rabais, selection: ["l1", "l2", "l3", "l4", "l5", "l11"] });
    expect(avecAjouts.ok && avecAjouts.rabais).toBe(1595);
    expect(avecAjouts.ok && avecAjouts.ht).toBe(79260 + 2300 + 505);
    const sansLavage = calculerMontants(l, { versements: [25, 25, 25, 25], rabais, selection: ["l1", "l2", "l3"] });
    expect(sansLavage.ok && sansLavage.rabais).toBe(0);
    expect(sansLavage.ok && sansLavage.ht).toBe(41610 + 10725 + 23335);
    // Un ajout sans sa partie est refusé (il la requiert).
    expect(calculerMontants(l, { rabais, selection: ["l2", "l5"] }).ok).toBe(false);
  });

  it("une partie seule : prix et versements de détaillé (47 841,10 = 11 960,28 × 3 + 11 960,26)", () => {
    const m = calculerMontants(lignesDetaille(), { versements: [25, 25, 25, 25], rabais, selection: ["l1"] });
    expect(m.ok && m.ttc).toBe(47841.1);
    expect(m.ok && m.versements).toEqual([11960.28, 11960.28, 11960.28, 11960.26]);
  });

  it("même total par le brouillon (PDF) que par les lignes (page de signature, contrat)", () => {
    expect(plageDuBrouillon(brouillon() as never).recommande.ttc).toBe(91129.19);
    const ctx = contexteOptions(lignesDetaille().map((l) => ({ ...l, montant: String(l.montant) })), { draft: brouillon() });
    expect(ctx.rabais).toEqual({ ht: 1595, parties: [1, 2, 3, 4] });
    const m = montantsSelection(ctx, ["l1", "l2", "l3", "l4"]);
    expect(m.ok && m.ttc).toBe(91129.19);
  });

  it("aucun rabais sans contenu, ni avec une seule partie", () => {
    expect(rabaisDuContenu(brouillon().options, null)).toBeNull();
    const une = { soumission: { rabaisEnsemble: 500 }, options: Object.fromEntries([2, 3, 4].map((n) => [String(n), { parent: 1 }])) };
    expect(rabaisDuContenu([{ numero: 1 }, { numero: 2 }, { numero: 3 }, { numero: 4 }], une)).toBeNull();
  });

  it("montant imprimé : « −1 595,00 $ »", () => expect(argentFr(-1595)).toBe("−1 595,00 $"));
});

describe("règles du contenu", () => {
  const opts = [{ numero: 1, ht: 1000 }, { numero: 2, ht: 800 }, { numero: 3, ht: 100 }];
  it("jamais un forfait ET un rabais", () => {
    expect(erreurContenu({ options: opts, forfait: { titre: "x", options: [1, 2], ht: 1700 }, contenu: { soumission: { rabaisEnsemble: 100 } } })).toMatch(/forfait/);
  });
  it("rabais : plus petit que la somme des parties, pas de partie au choix exclusif", () => {
    expect(erreurContenu({ options: opts, contenu: { soumission: { rabaisEnsemble: 1900 } } })).toMatch(/plus petit/);
    expect(erreurContenu({ options: opts, contenu: { soumission: { rabaisEnsemble: 100 }, options: { "1": { role: "CHOIX", groupe: "d" }, "2": { role: "CHOIX", groupe: "d" } } } })).toMatch(/choix exclusif/);
    expect(erreurContenu({ options: opts, contenu: { soumission: { rabaisEnsemble: 100 }, options: { "3": { parent: 1 } } } })).toBeNull();
  });
  it("parents : option existante, pas elle-même, pas un ajout", () => {
    expect(erreurContenu({ options: opts, contenu: { options: { "3": { parent: 9 } } } })).toMatch(/n'existe pas/);
    expect(erreurContenu({ options: opts, contenu: { options: { "3": { parent: 3 } } } })).toMatch(/propre parent/);
    expect(erreurContenu({ options: opts, contenu: { options: { "2": { parent: 1 }, "3": { parent: 2 } } } })).toMatch(/lui-même un ajout/);
    expect(erreurContenu({ options: opts, contenu: { options: { "7": { intro: "x" } } } })).toMatch(/n'existe pas/);
  });
  it("saisie : champ inconnu refusé, 2 images au plus, null efface", () => {
    expect(validerOption({ prix: 3 }, "o").ok).toBe(false);
    expect(validerOption({ images: [1, 2, 3].map(() => ({ source: "rendu", ref: "x" })) }, "o").ok).toBe(false);
    expect(validerOption({ images: [{ source: "photo", ref: "x" }] }, "o").ok).toBe(false);
    expect(validerSoumission({ rabaisEnsemble: -5 }).ok).toBe(false);
    const v = validerOption({ intro: null, titrePdf: "  La cuisine " }, "o");
    expect(v.ok && appliquerOption({ intro: "avant", nomCourt: "Cuisine" }, v.valeur)).toEqual({ nomCourt: "Cuisine", titrePdf: "La cuisine" });
  });
});

describe("le contenu suit partout (régénération, nouvelle version)", () => {
  const c = contenuDetaille();
  const nouveau = () => ({ options: Object.entries(PRIX).map(([n, ht]) => ({ numero: Number(n), ht, role: null as never })) });

  it("régénération depuis l'estimation : textes et images de l'estimation, rôles tirés des parents", () => {
    const r = contenuApresRegeneration(nouveau(), c, null);
    expect(r.contenu?.soumission?.introCouverture).toBe(EXEMPLE_CONTENU_DETAILLE.soumission.introCouverture);
    expect(r.contenu?.soumission?.imageCouverture).toEqual({ source: "configurateur", configurateurId: "<configurateur de la cuisine>", ref: "cuisson", legende: "Maquette 3D de la cuisine." });
    expect(r.contenu?.options?.["1"]?.images).toHaveLength(2);
    expect(r.contenu?.options?.["1"]?.sections?.[0]?.puces).toHaveLength(7);
    expect(r.contenu?.options?.["2"]?.surfaces?.reduce((t, s) => t + s.pi2, 0)).toBe(375);
    expect((r.options.find((o) => o.numero === 12) as { requiert?: number[] }).requiert).toEqual([3]);
  });

  it("régénération : une estimation SANS contenu garde celui du brouillon précédent (rien de perdu)", () => {
    const ancien = { ...brouillon(), options: brouillon().options.map((o) => ({ ...o, role: "AJOUT" as const, requiert: [], parDefaut: o.numero <= 4 })) };
    const r = contenuApresRegeneration(nouveau(), null, ancien);
    expect(r.contenu).toEqual(c);
    // Rôles posés avant (devis.optionsConfigurer) gardés quand le brouillon refait n'en a pas.
    expect(r.options.filter((o) => (o as { parDefaut?: boolean }).parDefaut).map((o) => o.numero)).toEqual([1, 2, 3, 4]);
  });

  it("régénération : une option retirée de l'estimation emporte son contenu", () => {
    const sans16 = { options: nouveau().options.filter((o) => o.numero !== 16) };
    expect(contenuApresRegeneration(sans16, c, null).contenu?.options?.["16"]).toBeUndefined();
  });

  it("aller-retour par l'estimation (Estimate.contenuPdf + EstimateOption.contenuPdf) et copie de nouvelle version", () => {
    const enBase = { contenuPdf: contenuPourCopie(c.soumission), options: Object.keys(PRIX).map((n) => ({ numero: Number(n), contenuPdf: contenuPourCopie(c.options?.[n]) })) };
    expect(contenuDeLEstimation(enBase)).toEqual(c);
    const copie = contenuPourCopie(c.soumission) as object;
    expect(copie).toEqual(c.soumission);
    expect(copie).not.toBe(c.soumission);
    expect(lireContenu({})).toBeNull();
  });
});
