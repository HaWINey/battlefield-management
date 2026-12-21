/**
 * Fuites de Exemple vers une autre organisation (textes, signatures, consignes d'IA, grille de prix).
 * Exemple : textes d'origine ; autre organisation : rien de Exemple, d'Jean ni de l'admin.
 */
import { describe, expect, it, vi } from "vitest";

// Modules importés en chaîne (session) : sans objet ici, fonctions pures seulement.
vi.mock("@/auth", () => ({ auth: async () => null, authBrut: async () => null }));
import { BRANDKIT_FICTIF, CHAINES_OPERATRICE, IDENTITE_FICTIVE, IDENTITE_OPERATRICE, PARAMETRES_FICTIFS } from "./identites.test.data";
import { identiteDepuis } from "./identite";
import { PRENOM_OPERATRICE, libelleMessageIa, nomAssistant, presentation, signataireSoumission } from "./voix";
import { signataireEntreprise } from "@/lib/soumission-identite";
import { courrielPremierContact } from "@/lib/lead-first-email";
import { introAssistant, premierMessage } from "@/lib/premier-message";
import { relanceLead } from "@/lib/actions/lead-followup";
import { reglesCourriel } from "@/lib/campagne-ai";
import { rolePrompts } from "@/lib/marketing-ai";
import { systeme as systemeAnalyste } from "@/lib/analyst";
import { systemeSoumission } from "@/lib/soumission-ai";
import { systeme as systemeEstimation, tauxPourOption, totalFraisFixesPolitique } from "@/lib/soumission-estimate";
import { consigne as consigneChat } from "@/lib/estimate/chat";
import { reperesPourIa } from "@/lib/prevu-reel";
import { LOCATION, MATERIAUX_CONNUS, fraisFixesPour } from "@/lib/soumission-pricing";

/** Autre organisation, ailleurs qu'à Lévis (pour vérifier qu'aucune région de Exemple ne reste). */
const SHERBROOKE = identiteDepuis({ ...PARAMETRES_FICTIFS, ville: "Sherbrooke" }, BRANDKIT_FICTIF, false);
/** Autre organisation sans représentant. */
const SANS_REP = identiteDepuis({ ...PARAMETRES_FICTIFS, ville: "Sherbrooke", representant: null }, BRANDKIT_FICTIF, false);

/** Mots qui ne doivent jamais sortir chez une autre organisation (en plus de CHAINES_OPERATRICE). */
const INTERDITS = [...CHAINES_OPERATRICE, "Jean", "Alex", "L'admin", "Exemple", "Lévis", "pavage", "Techniseal", "aménagement paysager"];
const sansOperatrice = (t: string) => {
  for (const c of INTERDITS) expect(t, `« ${c} » trouvé`).not.toMatch(new RegExp(`\\b${c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`));
};

describe("1. signataire des soumissions signées d'avance", () => {
  it("opératrice : SIGNATAIRE_SOUMISSIONS, sinon son représentant", () => {
    expect(signataireEntreprise(IDENTITE_OPERATRICE)).toBe(process.env.SIGNATAIRE_SOUMISSIONS?.trim() ? `${process.env.SIGNATAIRE_SOUMISSIONS.trim()}, pour Exemple` : "Alex Admin, pour Exemple");
  });
  it("autre organisation : son représentant, sinon aucune ligne nominative", () => {
    expect(signataireEntreprise(IDENTITE_FICTIVE)).toBe("Paule Essai, pour Toitures Test");
    expect(signataireSoumission(SANS_REP)).toBeNull();
  });
});

describe("2. messages aux leads", () => {
  it("Exemple : « Jean » et texte d'origine", () => {
    expect(introAssistant(IDENTITE_OPERATRICE, "Julie")).toBe("Bonjour Julie! 😊 C'est Alex de Exemple Construction.");
    const c = courrielPremierContact(IDENTITE_OPERATRICE, "Bonjour\nJulie");
    expect(c.subject).toBe("Votre projet — Exemple Construction");
    expect(c.html).toBe("<p>Bonjour<br/>Julie</p><p>— Alex<br/>Exemple Construction</p>");
    expect(c.text).toBe("Bonjour\nJulie\n\n— Alex\nExemple Construction");
  });
  it("autre organisation : prénom du représentant, sinon l'équipe de l'entreprise", () => {
    expect(presentation(IDENTITE_FICTIVE)).toBe("C'est Paule de Toitures Test.");
    expect(presentation(SANS_REP)).toBe("Ici l'équipe de Toitures Test.");
    const c = courrielPremierContact(SANS_REP, "Bonjour");
    expect(c.html).toBe("<p>Bonjour</p><p>— Toitures Test</p>");
    sansOperatrice(c.subject + c.html + c.text);
    const r = relanceLead(SANS_REP, "2j", "Julie", "votre toiture")!;
    expect(r.html).toContain("Au plaisir,<br/>Toitures Test</p>");
    sansOperatrice(r.texto + r.html);
    sansOperatrice(premierMessage(SANS_REP, "Julie", null, null));
  });
  it("interface : « Jean » chez Exemple seulement", () => {
    expect(nomAssistant(true)).toBe(PRENOM_OPERATRICE);
    expect(libelleMessageIa(true)).toBe(`${PRENOM_OPERATRICE} (IA)`);
    expect(nomAssistant(false)).toBe("l'assistant IA");
    expect(libelleMessageIa(false)).toBe("Assistant IA");
  });
});

describe("5. consignes d'IA", () => {
  it("Exemple : description d'origine", () => {
    expect(reglesCourriel(IDENTITE_OPERATRICE)).toContain("Tu écris des courriels pour Exemple Construction, compagnie\nd'aménagement paysager, d'excavation et de pavage de la région de Lévis/Québec.");
    expect(rolePrompts(IDENTITE_OPERATRICE).marque).toContain("déclinaisons du logo BM/\n  Exemple, gabarits de publications) en restant fidèle aux couleurs rose/magenta.");
    expect(systemeAnalyste(IDENTITE_OPERATRICE)).toContain("Tu es l'analyste d'affaires interne de Exemple Construction, une compagnie\nd'aménagement paysager");
    expect(systemeSoumission(IDENTITE_OPERATRICE)).toContain("détaillées avec la terminologie Exemple : excavation (profondeur)");
    expect(systemeSoumission(IDENTITE_OPERATRICE)).toContain("structure toujours ce que l'admin\nfournit.");
    expect(systemeEstimation(IDENTITE_OPERATRICE)).toContain("Tu es l'estimateur de Exemple Construction (entrepreneur RBQ, région Québec/Lévis)");
    expect(consigneChat(IDENTITE_OPERATRICE, "EXTERIEUR")).toContain("Tu es l'estimateur de Exemple Construction (rénovation et terrassement, région de Québec). Tu bâtis la soumission AVEC l'admin");
    expect(reperesPourIa([cmp()])).toContain("CHANTIERS RÉELS COMPARABLES DE OPERATRICE");
  });
  it("autre organisation : nom et ville, rien de Exemple", () => {
    const textes = [
      reglesCourriel(SHERBROOKE),
      ...Object.values(rolePrompts(SHERBROOKE)),
      systemeAnalyste(SHERBROOKE),
      systemeSoumission(SHERBROOKE),
      systemeEstimation(SHERBROOKE),
      consigneChat(SHERBROOKE, "EXTERIEUR"),
    ];
    for (const t of textes) {
      expect(t).toContain("Toitures Test");
      sansOperatrice(t);
    }
    expect(reglesCourriel(SHERBROOKE)).toContain("Toitures Test, une entreprise de la région de Sherbrooke");
    const reperes = reperesPourIa([cmp()], SHERBROOKE.nom);
    expect(reperes).toContain("CHANTIERS RÉELS COMPARABLES DE TOITURES TEST");
    sansOperatrice(reperes);
  });
});

describe("6. grille de prix de Exemple hors opératrice (brouillon IA)", () => {
  it("la consigne neutre ne donne ni matériaux, ni location, ni prix de Exemple", () => {
    const t = systemeEstimation(SHERBROOKE);
    for (const m of MATERIAUX_CONNUS) expect(t).not.toContain(m.nom);
    for (const nom of Object.keys(LOCATION)) expect(t).not.toContain(nom);
    expect(t).not.toMatch(/20\.7|21\.79|\$\//);
    const orgOp = systemeEstimation(IDENTITE_OPERATRICE);
    expect(orgOp).toContain(`  · ${MATERIAUX_CONNUS[0].nom} — ${MATERIAUX_CONNUS[0].prixUnitaire} $/${MATERIAUX_CONNUS[0].unite}`);
  });
  it("frais fixes d'une option nouvelle : politique de l'organisation (Exemple : taux du type, inchangé)", () => {
    expect(tauxPourOption("EXTERIEUR", 1)).toBe(fraisFixesPour("EXTERIEUR").total);
    expect(tauxPourOption("EXTERIEUR", 1, undefined, 0)).toBe(0);
    expect(tauxPourOption("EXTERIEUR", 1, new Map([[1, 702]]), 0)).toBe(702);
    expect(totalFraisFixesPolitique([{ nom: "Camion", parJour: 120 }, { nom: "Admin", parJour: "30" }, null])).toBe(150);
    expect(totalFraisFixesPolitique(null)).toBe(0);
  });
});

function cmp() {
  return {
    nom: "Chantier A", categories: [], prevu: { heures: 32, joursChantier: 2, materiaux: 0, location: 0, sousTraitance: 0 },
    reel: { heures: 48, joursChantier: 3, materiaux: 0, location: 0, sousTraitance: 0, autres: 0 }, ratioHeures: 1.5, ratioAchats: null,
  } as unknown as Parameters<typeof reperesPourIa>[0][number];
}
