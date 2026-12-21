/**
 * T0.3 : les gabarits principaux rendus avec une identité fictive (« Toitures Test ») ne contiennent AUCUNE valeur
 * propre à Exemple, et prennent bien les valeurs de l'identité fournie.
 */
import { describe, expect, it, vi } from "vitest";
import JSZip from "jszip";
import type { SoumissionDraft } from "@/lib/soumission-ai";
import { CHAINES_OPERATRICE, IDENTITE_FICTIVE as T, IDENTITE_OPERATRICE } from "./identites.test.data";
import { lienTelephone, telephoneFormate } from "./identite";

vi.mock("@/lib/organisation/parametres", () => ({ getIdentite: async () => T, ORG_OPERATEUR_ID: "org_test" }));

const sansOperatrice = (texte: string) => {
  for (const c of CHAINES_OPERATRICE) expect(texte, `« ${c} » trouvé`).not.toContain(c);
};

const draft = (): SoumissionDraft => ({
  client: { nom: "Julie Exemple", adresse: "2, rue Test", telephone: null, courriel: "julie@exemple.test" },
  projet: "Réfection de toiture",
  validite: "30 jours",
  structure: "A_LA_CARTE",
  reglesCombinaison: null,
  garantie2ans: true,
  signatureOperatrice: true,
  acomptePct: 20,
  options: [
    { numero: 1, titre: "Bardeaux", description: "Remplacement.", etapes: ["Arrachage.", "Pose."], ht: 9000, tps: 0, tvq: 0, ttc: 0 },
    { numero: 2, titre: "Gouttières", description: "Neuves.", etapes: ["Pose."], ht: 1500, tps: 0, tvq: 0, ttc: 0 },
  ],
  forfait: null,
  inclusions: ["Nettoyage."],
  exclusions: ["Permis."],
  hypotheses: [],
  notes: [],
  avertissements: [],
  totaux: { ht: 0, tps: 0, tvq: 0, ttc: 0, acompte: 0, solde: 0 },
});

describe("téléphones", () => {
  it("format espace / tiret / lien, autre format rendu tel quel", () => {
    expect(telephoneFormate("418-555-0100", " ")).toBe("418 555-0100");
    expect(telephoneFormate("418 555-0142", "-")).toBe("418-555-0142");
    expect(telephoneFormate("+1 (581) 555-0101")).toBe("581 555-0101");
    expect(telephoneFormate("poste 22")).toBe("poste 22");
    expect(telephoneFormate(null)).toBe("");
    expect(lienTelephone("418-555-0100")).toBe("tel:+14185550100");
  });
  it("identité de Exemple dérivée des paramètres de la migration", () => {
    expect(IDENTITE_OPERATRICE.nomEtRaison).toBe("Exemple Construction (1234-5678 Québec inc.)");
    expect(IDENTITE_OPERATRICE.siteUrl).toBe("https://exemple-construction.ca");
    expect(T.site).toBe("toitures-test.ca");
  });
});

describe("gabarits avec une identité fictive", () => {
  it("soumission : modèle commun PDF/DOCX", async () => {
    const { modeleSoumission } = await import("@/lib/soumission-document");
    const m = modeleSoumission(draft(), { identite: T, type: "EXTERIEUR", emission: new Date(2026, 10, 15) });
    const texte = JSON.stringify(m);
    sansOperatrice(texte);
    expect(m.bandeau).toBe("toitures-test.ca · 581 555-0102 · RBQ 1111-2222-33");
    expect(m.pourquoi.titre).toBe("Pourquoi choisir TOTO");
    expect(m.mentionLegale).toContain("Toitures Test — 1111-2222 Québec inc.");
  });

  it("soumission : texte du DOCX", async () => {
    const { generateSoumissionDocx } = await import("@/lib/soumission-docx");
    const buf = await generateSoumissionDocx(T, draft(), "", "EXTERIEUR", [], new Date(2026, 10, 15), "SOU-2026-0001");
    const zip = await JSZip.loadAsync(buf);
    const fichiers = Object.keys(zip.files).filter((n) => /^(word|docProps)\/[^/]+\.xml$/.test(n));
    const xml = (await Promise.all(fichiers.map((n) => zip.file(n)!.async("string")))).join("\n");
    sansOperatrice(xml);
    expect(xml).toContain("Toitures Test");
    expect(xml).toContain("581 555-0102");
  });

  it("courriel et texto de la soumission", async () => {
    const { courrielSoumission, textoSoumission } = await import("@/lib/soumission-courriel");
    const c = courrielSoumission(T, { numero: "SOU-1", destNom: "Julie", lien: "https://x.test/s" });
    sansOperatrice(c.sujet + c.html);
    expect(c.sujet).toBe("Votre soumission SOU-1 — Toitures Test");
    expect(c.html).toContain("<br/>Toto<br/>");
    expect(c.html).toContain("581 555-0102");
    const t = textoSoumission(T, { prenom: "Julie", numero: "SOU-1", lien: "https://x.test/s" });
    sansOperatrice(t);
    expect(t).toContain("de Toitures Test est prête");
  });

  it("courriel d'accompagnement de l'IA et consigne de l'IA", async () => {
    const { buildCourriel, systemeSoumission } = await import("@/lib/soumission-ai");
    const c = buildCourriel(T, draft(), "https://x.test/s");
    sansOperatrice(c);
    expect(c).toContain("Soumission Toitures Test – Réfection de toiture");
    expect(c).toContain("Toto\n581 555-0102");
    const s = systemeSoumission(T);
    sansOperatrice(s);
    expect(s).toContain("pour Toitures Test (1111-2222 Québec inc., RBQ 1111-2222-33)");
  });

  it("infolettre : 3 éditions × 4 mises en page", async () => {
    const { EDITIONS, MISES_EN_PAGE, rendreEdition } = await import("@/lib/infolettre/gabarit");
    const c = {
      numero: 3, envoiAt: "2026-11-17T14:00:00.000Z", dateTexte: "17 novembre 2026",
      clients: { sujet: "s", preheader: "p", intro: "i" },
      partenaires: { sujet: "s", preheader: "p", introReferencement: "r", introSousTraitants: "t" },
      projet: { cle: "k", titre: "Un toit", texte: "Neuf.", avant: null, apres: "https://x.test/a.jpg", lien: "https://x.test" },
      conseil: { sujet: "s", titre: "Avant l'hiver", points: [{ titre: "A.", texte: "B." }] },
      recette: { slug: "r", titre: "Soupe", texte: "Bonne.", url: "https://x.test/r", image: "https://x.test/r.jpg" },
      referencement: { titre: "t", texte: "x", avantage: "y" },
      sousTraitants: { titre: "t", texte: "x" },
      nouvelle: { titre: "t", texte: "x" },
    };
    for (const mise of MISES_EN_PAGE) {
      for (const e of EDITIONS) {
        const html = rendreEdition(T, c, e, "C.P. 1", mise);
        sansOperatrice(html);
        expect(html).toContain("Toto");
        expect(html).toContain("Toitures Test (1111-2222 Québec inc.)");
        if (e === "soustraitants") expect(html).toContain("mailto:bonjour@toitures-test.ca");
      }
    }
  });

  it("confirmation de rendez-vous", async () => {
    const { courrielConfirmationRdv, sujetConfirmationRdv } = await import("@/lib/rdv-email");
    const html = courrielConfirmationRdv(T, "Julie", new Date("2026-11-20T15:00:00Z"), "Visite", "2, rue Test");
    sansOperatrice(html + sujetConfirmationRdv(T, new Date("2026-11-20T15:00:00Z")));
    expect(html).toContain("581-555-0102 | toitures-test.ca");
  });

  it("consigne de l'infolettre", async () => {
    const { promptSysteme } = await import("@/lib/infolettre/preparer");
    const p = promptSysteme(T);
    sansOperatrice(p);
    expect(p).toContain("de TOTO (Toitures Test)");
  });
});
