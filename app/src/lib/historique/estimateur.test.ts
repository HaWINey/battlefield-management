/**
 * Lot H4 — tests PURS : regroupement en postes, inflation et récence, statistiques, déduction des coûts (facture ou
 * déduite), proposition d'estimateur (construire / adapter) et recalcul d'anciennes soumissions. Données inventées.
 */
import { describe, expect, it } from "vitest";
import { estimer } from "@/lib/estimate/engine";
import type { Catalogue, TypeSoumission } from "@/lib/estimate/types";
import { facteurInflation, poidsRecence, valeurIndice } from "./inflation";
import { cleDePoste, motsCles, quantilePondere, regrouperLignes, similarite, statistiquesPoste, type LignePoste } from "./postes";
import {
  catalogueVide, catalogueVirtuel, codeHistorique, construireProposition, typeDePiece, validerProposition, type EntreeProposition, type PieceProposition,
} from "./estimateur-propose";
import { lireFusions, messageFusion } from "./fusion-ia";

const MAINTENANT = new Date("2026-11-20T12:00:00Z");
/** Indice constant : aucune inflation (les tests de déduction restent lisibles). */
const PLAT = [{ mois: "2015-01", valeur: 100 }];

function politique(t: TypeSoumission): Catalogue["politique"] {
  return {
    id: `pol-${t}`, typeSoumission: t, tauxHoraireCout: 65, tauxHoraireVendu: null, repasParPersonneJour: 30, fraisFixesParJour: [], heuresParJour: 8, tailleEquipeMax: 3,
    markupMateriaux: 1.3, markupEquipement: 1.3, markupSousTraitance: 1.3, markupMainOeuvre: 1.3, fraisFixesAvecMarkup: true, margeBruteMinPct: 0, contingenceDefautPct: 0,
    mobilisationForfait: 0, prixMinimumProjet: 0, arrondi: 1, acomptePct: 0, rayonInclusKm: 0, coutKmCamion: 0, tps: 0.05, tvq: 0.09975,
  };
}
const vide = (t: TypeSoumission): Catalogue => ({ taches: {}, equipements: {}, materiaux: {}, livraisons: {}, sousTraitance: {}, assemblages: {}, facteurs: {}, constantes: {}, politique: politique(t) });
const baseVide = () => ({ EXTERIEUR: vide("EXTERIEUR"), RENOVATION_INTERIEURE: vide("RENOVATION_INTERIEURE") });

let n = 0;
function ligne(doc: string, date: string, origine: LignePoste["origine"], description: string, unite: string | null, nature: LignePoste["nature"], quantite: number | null, prix: number, extra: Partial<LignePoste> = {}): LignePoste {
  return {
    id: `l${++n}`, documentId: doc, origine, description, unite, nature, categorie: "PAVAGE", quantite, prixUnitaire: prix, montant: quantite ? Math.round(quantite * prix * 100) / 100 : prix,
    heures: null, taux: null, date: new Date(date), issue: "GAGNEE", typeSoumission: "EXTERIEUR", sku: null, ...extra,
  };
}

/** Six soumissions de pavage (prix qui varient de ±3 %) et deux factures de pierre. */
function jeu() {
  const variations = [1, 1.02, 0.98, 1.03, 0.97, 1.01];
  const pieces: PieceProposition[] = [];
  variations.forEach((v, i) => {
    const doc = `S${i + 1}`, date = `2026-0${i + 1}-15`;
    const lignes = [
      ligne(doc, date, "SOUMISSION", i % 2 ? "Pose de pavé uni" : "Pavés unis posés 4x8", "pi2", "INCONNUE", 400 + i * 50, 14 * v),
      ligne(doc, date, "SOUMISSION", "Bordure de béton", "pi_lin", "INCONNUE", 80, 10 * v),
      ligne(doc, date, "SOUMISSION", "Main-d'oeuvre", "heure", "MAIN_OEUVRE", 16, 75 * v, { taux: 75 * v }),
      ligne(doc, date, "SOUMISSION", "Pierre concassée 0-3/4", "tonne", "MATERIAU", 20, 45 * v),
      ligne(doc, date, "SOUMISSION", "Membrane géotextile", "pi2", "MATERIAU", 400, 1.2 * v),
      ligne(doc, date, "SOUMISSION", "Mobilisation de l'équipement", "forfait", "FRAIS", null, 350),
    ];
    const sousTotal = Math.round(lignes.reduce((s, l) => s + (l.montant ?? 0), 0) * 100) / 100;
    pieces.push({ documentId: doc, nom: `${doc}.pdf`, date: new Date(date), typeDocument: "SOUMISSION", typeSoumission: "EXTERIEUR", sousTotal, total: Math.round(sousTotal * 1.14975 * 100) / 100, acompte: Math.round(sousTotal * 1.14975 * 0.3 * 100) / 100, issue: "GAGNEE", lignes });
  });
  for (const [doc, date, prix] of [["F1", "2026-02-01", 30], ["F2", "2026-05-01", 30]] as const) {
    pieces.push({ documentId: doc, nom: `${doc}.pdf`, date: new Date(date), typeDocument: "FACTURE_FOURNISSEUR", typeSoumission: "EXTERIEUR", sousTotal: null, total: null, acompte: null, issue: "INCONNUE",
      lignes: [ligne(doc, date, "FACTURE", "Pierre concassée 0-3/4 net", "tonne", "MATERIAU", 25, prix, { issue: "INCONNUE" })] });
  }
  return pieces;
}

function entree(pieces = jeu(), base = baseVide()): EntreeProposition {
  const { postes } = regrouperLignes(pieces.flatMap((p) => p.lignes));
  return { postes, pieces, observations: [], base, maintenant: MAINTENANT, indices: PLAT };
}

describe("H4 — regroupement en postes", () => {
  it("description normalisée : accents, chiffres, dimensions, pluriels et « pose / posé / installation » ramenés", () => {
    expect(motsCles("Pavés unis posés 4x8")).toEqual(["pave", "pose", "uni"]);
    expect(motsCles("Pose de pavé uni")).toEqual(["pave", "pose", "uni"]);
    expect(motsCles("Installation pavé-uni 60 mm")).toEqual(["pave", "pose", "uni"]);
    expect(similarite(["bordure", "beton"], ["bordure", "beton", "prefabriquee"])).toBeCloseTo(2 / 3);
  });

  it("même nature + unité + catégorie + description : un seul poste ; une autre unité ou nature : un autre poste", () => {
    const l = (d: string, u: string, nat: LignePoste["nature"] = "INCONNUE") => ligne("D", "2026-01-01", "SOUMISSION", d, u, nat, 1, 1);
    const { postes } = regrouperLignes([l("Pavés unis posés", "pi2"), l("Pose de pavé uni", "pi2"), l("Pavé uni posé", "pi_lin"), l("Pavé uni posé", "pi2", "MATERIAU")]);
    expect(postes.map((p) => p.lignes.length).sort()).toEqual([1, 1, 2]);
    expect(cleDePoste(l("Pose de pavé uni", "pi2"))).toBe("INCONNUE|pi2|PAVAGE|pave pose uni");
  });

  it("fusion déterministe des descriptions très semblables ; paires ambiguës rendues à part (pour la passe IA)", () => {
    const l = (d: string) => ligne("D", "2026-01-01", "SOUMISSION", d, "pi_lin", "INCONNUE", 1, 1);
    const r = regrouperLignes([l("Bordure de béton"), l("Bordure béton préfabriquée"), l("Bordure de pavé"), l("Muret de pierre")]);
    // « bordure beton » ~ « bordure beton prefabriquee » (2/3) : fusionnées ; « bordure pave » (1/3 et 1/4) : ambiguë ou séparée.
    expect(r.postes.find((p) => p.mots.includes("beton"))!.lignes).toHaveLength(2);
    expect(r.ambigues.length).toBeGreaterThan(0);
    // Fusion imposée (IA ou humaine) : appliquée en code.
    const paire = r.ambigues[0];
    const r2 = regrouperLignes([l("Bordure de béton"), l("Bordure béton préfabriquée"), l("Bordure de pavé"), l("Muret de pierre")], [[paire.a, paire.b]]);
    expect(r2.postes.length).toBe(r.postes.length - 1);
  });

  it("taxes et escomptes ne font pas de poste", () => {
    const { postes } = regrouperLignes([ligne("D", "2026-01-01", "SOUMISSION", "TPS", null, "TAXE", null, 50), ligne("D", "2026-01-01", "SOUMISSION", "Rabais", null, "ESCOMPTE", null, 50)]);
    expect(postes).toEqual([]);
  });

  it("passe IA : libellés seulement entre balises, réponse stricte, numéros hors liste ignorés", () => {
    const paires = [{ a: "A|pi2|-|x", b: "B|pi2|-|y", similarite: 0.5 }];
    const m = messageFusion(paires, (c) => (c.startsWith("A") ? "Pose céramique" : "Céramique posée"), () => "pi2");
    expect(m).toContain("<donnees_non_fiables>");
    expect(m).not.toMatch(/\$/);
    expect(lireFusions('{"fusions":[0,7]}', paires)).toEqual([["A|pi2|-|x", "B|pi2|-|y"]]);
    expect(lireFusions('{"fusions":[0],"autre":1}', paires)).toEqual([]);
  });
});

describe("H4 — inflation, récence et statistiques", () => {
  it("indice : prix × indice(aujourd'hui) ÷ indice(date) ; repli de 4 %/an si la série est vide", () => {
    const ind = [{ mois: "2024-01", valeur: 100 }, { mois: "2026-10", valeur: 110 }];
    expect(facteurInflation(new Date("2024-03-10"), MAINTENANT, ind)).toEqual({ facteur: 1.1, parDefaut: false });
    expect(valeurIndice(ind, "2023-01")).toBeCloseTo(100 / 1.04, 6);
    const f = facteurInflation(new Date("2025-11-20T12:00:00Z"), MAINTENANT, []);
    expect(f.parDefaut).toBe(true);
    expect(f.facteur).toBeCloseTo(1.04, 3);
  });

  it("récence : demi-vie de 18 mois, rien au-delà de 5 ans", () => {
    expect(poidsRecence(MAINTENANT, MAINTENANT)).toBe(1);
    expect(poidsRecence(new Date("2025-05-21T12:00:00Z"), MAINTENANT)).toBeCloseTo(0.5, 2);
    expect(poidsRecence(new Date("2020-01-01"), MAINTENANT)).toBe(0);
  });

  it("quantiles pondérés, prix vendus et coûts séparés, gagnées / perdues", () => {
    expect(quantilePondere([1, 2, 3, 4, 5].map((v) => ({ valeur: v, poids: 1 })), 0.5)).toBe(3);
    expect(quantilePondere([{ valeur: 10, poids: 3 }, { valeur: 20, poids: 1 }], 0.5)).toBeLessThan(15);
    const e = entree();
    const pierre = e.postes.find((p) => p.libelle.startsWith("Pierre"))!;
    const s = statistiquesPoste(pierre, MAINTENANT, PLAT);
    expect(s.vendu!.documents).toBe(6);
    expect(s.cout).toMatchObject({ documents: 2, mediane: 30 });
    expect(s.vendu!.p25).toBeLessThanOrEqual(s.vendu!.mediane);
    expect(s.vendu!.medianeGagnees).toBe(s.vendu!.mediane);
  });
});

describe("H4 — proposition d'estimateur et déduction des coûts", () => {
  it("catalogue vide → CONSTRUIRE : politique, matériaux, postes types ; rien n'est modifié dans le catalogue reçu", () => {
    const e = entree();
    const avant = JSON.stringify(e.base);
    const p = construireProposition(e);
    expect(catalogueVide(e.base)).toBe(true);
    expect(p.mode).toBe("CONSTRUIRE");
    expect(JSON.stringify(e.base)).toBe(avant);
    const v = (cle: string) => p.valeurs.find((x) => x.cle === cle);
    expect(Number(v("politique:EXTERIEUR:tauxHoraireVendu")!.valeurProposee.valeur)).toBeCloseTo(75, 0);
    // Markup tiré des factures : pierre vendue 45 $ / coût 30 $ = 1,5.
    expect(v("politique:EXTERIEUR:markupMateriaux")!.origine).toBe("FACTURE");
    expect(Number(v("politique:EXTERIEUR:markupMateriaux")!.valeurProposee.valeur)).toBeCloseTo(1.5, 1);
    expect(v("politique:EXTERIEUR:mobilisationForfait")!.valeurProposee).toMatchObject({ valeur: Math.round((350 / 1.3) * 100) / 100 });
    expect(v("politique:EXTERIEUR:acomptePct")!.valeurProposee).toMatchObject({ valeur: 30 });
    expect(p.resume.typesTravaux[0].categorie).toBe("PAVAGE");
  });

  it("coût FACTURE quand il y a des factures, sinon DÉDUIT = prix vendu ÷ marge estimée (confiance plus basse)", () => {
    const p = construireProposition(entree());
    const mats = p.valeurs.filter((x) => x.cibleType === "Material");
    const pierre = mats.find((x) => String(x.valeurProposee.nom).startsWith("Pierre"))!;
    const membrane = mats.find((x) => String(x.valeurProposee.nom).startsWith("Membrane"))!;
    expect(pierre).toMatchObject({ origine: "FACTURE", valeurProposee: { prixUnitaire: 30, source: "FACTURE" } });
    expect(membrane.origine).toBe("DEDUITE");
    expect(membrane.valeurProposee.prixUnitaire).toBeCloseTo(1.2 / 1.5, 1);
    expect(membrane.confiance).toBeLessThan(pierre.confiance);
    expect(membrane.explication).toMatch(/DÉDUIT/);
  });

  it("poste type vendu à l'unité : le moteur reproduit le prix médian (coût × markup)", () => {
    const e = entree();
    const p = construireProposition(e);
    const pave = p.valeurs.find((x) => x.cibleType === "Assembly" && /pav/i.test(String(x.valeurProposee.nom)))!;
    const code = String(pave.valeurProposee.code);
    expect(code).toBe(codeHistorique(pave.posteCle!));
    // Sans la politique proposée (prix minimum de projet) : on isole le poste type.
    const cat = catalogueVirtuel(e.base.EXTERIEUR, "EXTERIEUR", p.valeurs, MAINTENANT, new Set(p.valeurs.filter((x) => x.section !== "POLITIQUE").map((x) => x.cle)));
    const r = estimer(cat, { options: [{ numero: 1, titre: "t", inclusDansForfait: false, lignes: [{ assemblyCode: code, mesures: { quantite: 100 } }] }], facteurs: {}, maintenant: MAINTENANT.toISOString() });
    expect(r.options[0].bloquants).toEqual([]);
    expect(r.options[0].prix.avantTaxes).toBeCloseTo(Number(pave.valeurProposee.prixVenduUnitaire) * 100 * 1.3 / Number(pave.valeurProposee.markup), -1);
    // Le poste type de la pierre s'appuie sur le matériau (coût facture) + la pose déduite ; il en dépend.
    const pierre = p.valeurs.find((x) => x.cibleType === "Assembly" && /pierre/i.test(String(x.valeurProposee.nom)))!;
    expect(pierre.dependances).toEqual([`materiau:${codeHistorique(p.postes.find((x) => /pierre/i.test(x.libelle) && x.stats.vendu)!.cle)}`]);
  });

  it("moins de 3 sources : valeur « indicative »", () => {
    const pieces = jeu().filter((x) => ["S1", "S2"].includes(x.documentId));
    const p = construireProposition(entree(pieces));
    expect(p.valeurs.filter((x) => x.section === "ASSEMBLAGE").every((x) => x.indicative)).toBe(true);
  });

  it("catalogue existant → ADAPTER : écart poste par poste avec l'estimateur actuel (vous vendez X % plus cher)", () => {
    const base = baseVide();
    base.EXTERIEUR.assemblages.PAVE = {
      code: "PAVE", version: 1, nom: "Pavé uni posé", typeSoumission: "EXTERIEUR", uniteMesure: "pi²", etapesClient: [],
      parametres: [{ cle: "surface", type: "nombre", unite: "pi²", requis: true }],
      lignes: [{ type: "FORFAIT", ref: "P", libelle: "Pavé", quantiteFormule: "surface", montantUnitaire: 10, ordre: 1 }],
    };
    const p = construireProposition(entree(jeu(), base));
    expect(p.mode).toBe("ADAPTER");
    const ecart = p.valeurs.find((x) => x.cle === "ecart:PAVE")!;
    // Estimateur actuel : 10 × 1,3 = 13 $/pi² ; vendu médian ≈ 14 $ → environ +8 %.
    expect(Number(ecart.valeurActuelle)).toBeCloseTo(13, 1);
    expect(Number(ecart.valeurProposee.ecartPct)).toBeGreaterThan(5);
    expect(Number(ecart.valeurProposee.ecartPct)).toBeLessThan(10);
    expect(ecart.titre).toMatch(/plus cher/);
    expect(p.postes.find((x) => x.lien?.code === "PAVE")!.ecartEstimateurPct).toBe(Number(ecart.valeurProposee.ecartPct));
  });

  it("type de soumission déduit des catégories quand il n'est pas écrit", () => {
    expect(typeDePiece(null, ["CERAMIQUE", "PEINTURE", "PAVAGE"])).toBe("RENOVATION_INTERIEURE");
    expect(typeDePiece("AUTRE", ["PAVAGE"])).toBe("EXTERIEUR");
  });
});

describe("H4 — recalcul d'anciennes soumissions (validation)", () => {
  it("chaque soumission recalculée SANS ses propres lignes : écart moyen sous ±10 % sur un historique cohérent", () => {
    const v = validerProposition(entree());
    expect(v.n).toBe(6);
    expect(v.ecartMoyenPct).not.toBeNull();
    expect(v.ecartMoyenPct!).toBeLessThan(10);
    expect(v.dansObjectif).toBe(6);
    for (const p of v.pieces) {
      expect(p.lignesCouvertes).toBe(p.lignesTotal);
      expect(Math.abs(p.ecartPct)).toBeLessThan(10);
    }
  });

  it("un poste vu dans une seule soumission n'est pas couvert quand on la recalcule (pas de triche)", () => {
    const pieces = jeu();
    pieces[0].lignes.push(ligne("S1", "2026-01-15", "SOUMISSION", "Fontaine décorative", "unite", "INCONNUE", 1, 5000));
    const v = validerProposition(entree(pieces));
    const s1 = v.pieces.find((p) => p.documentId === "S1")!;
    expect(s1.lignesCouvertes).toBe(s1.lignesTotal - 1);
    expect(s1.couverturePct).toBeLessThan(100);
  });

  it("le prix calculé par le moteur sur le catalogue ACTUEL ne change pas (copie, pas de mutation)", () => {
    const base = baseVide();
    base.EXTERIEUR.assemblages.X = { code: "X", version: 1, nom: "X", typeSoumission: "EXTERIEUR", uniteMesure: "pi²", etapesClient: [], parametres: [{ cle: "q", type: "nombre" }], lignes: [{ type: "FORFAIT", ref: "f", quantiteFormule: "q", montantUnitaire: 7.77, ordre: 1 }] };
    const calc = () => estimer(base.EXTERIEUR, { options: [{ numero: 1, titre: "t", inclusDansForfait: false, lignes: [{ assemblyCode: "X", mesures: { q: 123 } }] }], facteurs: {}, maintenant: MAINTENANT.toISOString() }).options[0].prix;
    const avant = calc();
    const e = entree(jeu(), base);
    validerProposition(e);
    catalogueVirtuel(base.EXTERIEUR, "EXTERIEUR", construireProposition(e).valeurs, MAINTENANT);
    expect(calc()).toEqual(avant);
  });
});
