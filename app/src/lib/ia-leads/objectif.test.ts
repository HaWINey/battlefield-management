import { describe, expect, it } from "vitest";
import { consigneAgentDm, OBJECTIF_DEFAUT, objectifValide, rappelTypeDm, typeRdvDm, typeRdvTexto, visiteInterdite } from "./objectif";
import { outils } from "@/lib/chatbot/outils-rdv";
import { questionFinale } from "@/lib/premier-message";
import { relanceLead } from "@/lib/actions/lead-followup";
import { buildSystemPrompt } from "@/lib/lead-prompt";

const identite = { nom: "Exemple Construction", representant: "Alex Admin", ville: "Québec", marque: { operatrice: true } } as Parameters<typeof buildSystemPrompt>[0];

describe("objectif de l'IA des nouveaux leads", () => {
  it("valide seulement les trois valeurs", () => {
    expect(objectifValide("visite")).toBe("visite");
    expect(objectifValide("appel")).toBe("appel");
    expect(objectifValide("choix")).toBe("choix");
    expect(objectifValide("autre")).toBeNull();
    expect(objectifValide(null)).toBeNull();
  });

  it("type des textos : imposé, ou choix du client (visite par défaut)", () => {
    expect(typeRdvTexto("visite", "appel")).toBe("visite");
    expect(typeRdvTexto("appel", "visite")).toBe("appel");
    expect(typeRdvTexto("choix", "appel")).toBe("appel");
    expect(typeRdvTexto("choix", null)).toBe("visite");
  });

  it("consigne de l'agent des messages privés", () => {
    expect(consigneAgentDm("visite")).toMatch(/SEULEMENT la visite/);
    expect(consigneAgentDm("appel")).toMatch(/SEULEMENT l'appel/);
    expect(consigneAgentDm("appel")).toMatch(/JAMAIS de visite/);
    expect(rappelTypeDm("visite", "appel")).toMatch(/visite/);
    expect(rappelTypeDm("visite", "visite")).toBeNull();
    expect(rappelTypeDm("choix", "appel")).toBeNull();
  });

  it("prompt des textos selon l'objectif", () => {
    const visite = buildSystemPrompt(identite, {}, "", undefined, "visite");
    expect(visite).toMatch(/soumission gratuite sur place/);
    expect(visite).not.toMatch(/"type_rdv"/);
    const appel = buildSystemPrompt(identite, {}, "", undefined, "appel");
    expect(appel).toMatch(/appel téléphonique/);
    expect(appel).not.toMatch(/se déplacer chez vous/);
    const choix = buildSystemPrompt(identite, {}, "", undefined, "choix");
    expect(choix).toMatch(/"type_rdv"/);
    // Paramètre absent : texte d'origine (visite) ; l'orchestrateur passe toujours l'objectif réglé.
    expect(buildSystemPrompt(identite, {}, "")).toBe(visite);
  });

  // 2026-11-27 (L'admin) : « tout le monde, des appels téléphoniques, jamais de rendez-vous ».
  it("sans réglage, l'objectif est l'appel", () => {
    expect(OBJECTIF_DEFAUT).toBe("appel");
  });

  it("mode appel strict : l'IA des textos ne propose ni ne réserve de visite", () => {
    const appel = buildSystemPrompt(identite, {}, "", undefined, "appel");
    expect(appel).toMatch(/JAMAIS de visite/);
    expect(appel).toMatch(/la visite se planifie pendant\s+l'appel/);
    expect(appel).not.toMatch(/prépare la visite/);
    expect(typeRdvTexto("appel", "visite")).toBe("appel");
  });

  it("mode appel strict : l'agent des messages privés n'a plus la visite", () => {
    expect(typeRdvDm("appel", "visite")).toBe("appel");
    expect(typeRdvDm("visite", "visite")).toBe("visite");
    expect(typeRdvDm("choix", "visite")).toBe("visite");
    expect(visiteInterdite("appel", "visite")).toBe(true);
    expect(visiteInterdite("appel", "appel")).toBe(false);
    expect(visiteInterdite("choix", "visite")).toBe(false);
    expect(rappelTypeDm("appel", "visite")).toMatch(/créneaux d'APPEL/);
    const types = (o: Parameters<typeof outils>[0]) =>
      outils(o).filter((t) => t.name === "creneaux_disponibles" || t.name === "reserver_rdv").map((t) => (t.inputSchema.properties as { type: { enum: string[] } }).type.enum);
    expect(types("appel")).toEqual([["appel"], ["appel"]]);
    expect(types("visite")).toEqual([["visite", "appel"], ["visite", "appel"]]);
    expect(outils("appel").find((t) => t.name === "reserver_rdv")?.description).toMatch(/jamais de visite/);
  });

  it("1er message et relance J+4 : un appel, pas une visite", () => {
    expect(questionFinale(["Cuisine"], "CHAUDE", true)).toBe("Quel moment vous conviendrait pour un court appel, qu'on en discute ensemble?");
    expect(questionFinale(["Cuisine"], "CHAUDE")).toMatch(/passe voir votre cuisine/);
    // Intention froide : on ouvre la discussion, objectif ou non.
    expect(questionFinale(["Cuisine"], "FROIDE", true)).toBe(questionFinale(["Cuisine"], "FROIDE"));
    expect(relanceLead(identite, "4j", "Sophie", "votre cuisine", false, true)?.texto).toMatch(/planifier un court appel avec vous/);
    expect(relanceLead(identite, "4j", "Sophie", "votre cuisine")?.texto).toMatch(/visite gratuite/);
  });
});
