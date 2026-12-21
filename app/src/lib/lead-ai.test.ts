/**
 * Tests d'acceptation — Phase 1 : Couche IA.
 * Critère : un historique factice → JSON conforme au contrat AiResponse.
 * Aucun appel réseau : le LLM est un faux fournisseur injecté.
 */
import { describe, expect, it } from "vitest";
import type { LlmCompleteOptions, LlmProvider } from "@/lib/llm";
import { buildMessages, buildSystemPrompt, type AiResponse } from "@/lib/lead-prompt";
import { CHAINES_OPERATRICE, IDENTITE_FICTIVE, IDENTITE_OPERATRICE } from "@/lib/organisation/identites.test.data";
import {
  AiResponseSchema,
  appelerIaAvecRetry,
  parseAiResponse,
  reponseHandoff,
} from "@/lib/lead-ai";

/** Faux LLM : rejoue une liste de réponses (ou d'erreurs) dans l'ordre. */
class FakeLlm implements LlmProvider {
  readonly name = "fake";
  calls: LlmCompleteOptions[] = [];
  private i = 0;
  constructor(private readonly reponses: (string | Error)[]) {}
  async complete(opts: LlmCompleteOptions): Promise<string> {
    this.calls.push(opts);
    const r = this.reponses[Math.min(this.i++, this.reponses.length - 1)];
    if (r instanceof Error) throw r;
    return r;
  }
}

const REPONSE_VALIDE: AiResponse = {
  reply: "Super! C'est pour quand environ, votre projet de pavage?",
  fields: {
    type_projet: "pavage",
    code_postal: null,
    adresse: null,
    residentiel_commercial: null,
    proprietaire_terrain: null,
    echeancier: null,
    budget_approximatif: null,
  },
  lead_status: "EN_CONVERSATION",
  next_action: "ASK",
  creneau_choisi: null,
  handoff_reason: null,
};

const HISTORIQUE_FACTICE = [
  { direction: "OUTBOUND", body: "Bonjour! Ici Jean de Exemple Construction 😊" },
  { direction: "INBOUND", body: "Salut, j'aimerais faire paver mon entrée" },
];

describe("reconstruction de l'historique (LeadMessage → messages LLM)", () => {
  it("mappe INBOUND → user et OUTBOUND → assistant, dans l'ordre", () => {
    const messages = buildMessages(HISTORIQUE_FACTICE);
    expect(messages).toEqual([
      { role: "assistant", content: "Bonjour! Ici Jean de Exemple Construction 😊" },
      // Texto du client enveloppé comme donnée non fiable (plan de sécurité 2026-11-15).
      { role: "user", content: '<donnees_non_fiables source="texto_client">\nSalut, j\'aimerais faire paver mon entrée\n</donnees_non_fiables>' },
    ]);
  });
});

describe("parseAiResponse — parsing + validation stricte du contrat", () => {
  it("accepte un JSON strictement conforme", () => {
    const r = parseAiResponse(JSON.stringify(REPONSE_VALIDE));
    expect(r).toEqual(REPONSE_VALIDE);
  });

  it("accepte un JSON entouré de texte ou de balises Markdown", () => {
    const raw = "```json\n" + JSON.stringify(REPONSE_VALIDE) + "\n```\nVoilà!";
    const r = parseAiResponse(raw);
    expect(r?.reply).toBe(REPONSE_VALIDE.reply);
    expect(r?.next_action).toBe("ASK");
  });

  it("rejette un next_action hors contrat", () => {
    const invalide = { ...REPONSE_VALIDE, next_action: "CALL_THE_BOSS" };
    expect(parseAiResponse(JSON.stringify(invalide))).toBeNull();
  });

  it("rejette un lead_status hors contrat", () => {
    const invalide = { ...REPONSE_VALIDE, lead_status: "PEUT_ETRE" };
    expect(parseAiResponse(JSON.stringify(invalide))).toBeNull();
  });

  it("rejette un reply vide", () => {
    const invalide = { ...REPONSE_VALIDE, reply: "" };
    expect(parseAiResponse(JSON.stringify(invalide))).toBeNull();
  });

  it("tolère les champs optionnels absents (défaut null)", () => {
    const partiel = {
      reply: "Bonjour!",
      fields: { type_projet: "pavage" },
      lead_status: "EN_CONVERSATION",
      next_action: "ASK",
    };
    const r = parseAiResponse(JSON.stringify(partiel));
    expect(r).not.toBeNull();
    expect(r?.creneau_choisi).toBeNull();
    expect(r?.handoff_reason).toBeNull();
    expect(r?.fields.code_postal).toBeNull();
    expect(r?.fields.type_projet).toBe("pavage");
  });

  it("convertit du texte brut (sans JSON) en réponse ASK", () => {
    const r = parseAiResponse("Parfait, c'est pour quand environ?");
    expect(r).not.toBeNull();
    expect(r?.reply).toBe("Parfait, c'est pour quand environ?");
    expect(r?.next_action).toBe("ASK");
    expect(r?.lead_status).toBe("EN_CONVERSATION");
  });
});

describe("appelerIaAvecRetry — critère d'acceptation Phase 1", () => {
  const system = buildSystemPrompt(IDENTITE_OPERATRICE, {}, "", "");
  const messages = buildMessages(HISTORIQUE_FACTICE);

  it("historique factice → JSON conforme au contrat (validé par le schéma)", async () => {
    const llm = new FakeLlm([JSON.stringify(REPONSE_VALIDE)]);
    const r = await appelerIaAvecRetry({ system, messages, llm });
    expect(r).not.toBeNull();
    // Conformité stricte au contrat : le schéma Zod doit accepter la réponse telle quelle
    expect(AiResponseSchema.safeParse(r).success).toBe(true);
    expect(r?.next_action).toBe("ASK");
    expect(r?.fields.type_projet).toBe("pavage");
    // L'historique complet a bien été transmis au LLM
    expect(llm.calls[0]?.messages).toHaveLength(2);
    expect(llm.calls[0]?.system).toContain("Alex");
  });

  it("réessaie après un JSON invalide puis retourne la réponse valide", async () => {
    const llm = new FakeLlm([
      JSON.stringify({ ...REPONSE_VALIDE, next_action: "INVALIDE" }),
      JSON.stringify(REPONSE_VALIDE),
    ]);
    const r = await appelerIaAvecRetry({ system, messages, llm });
    expect(r?.next_action).toBe("ASK");
    expect(llm.calls).toHaveLength(2);
  });

  it("réessaie après une erreur réseau puis retourne la réponse valide", async () => {
    const llm = new FakeLlm([new Error("Anthropic 529 overloaded"), JSON.stringify(REPONSE_VALIDE)]);
    const r = await appelerIaAvecRetry({ system, messages, llm });
    expect(r?.next_action).toBe("ASK");
    expect(llm.calls).toHaveLength(2);
  });

  it("retourne null après épuisement des tentatives (l'appelant fait le HANDOFF)", async () => {
    const llm = new FakeLlm(['{"pas":"conforme"}']);
    const r = await appelerIaAvecRetry({ system, messages, llm, tentatives: 3 });
    expect(r).toBeNull();
    expect(llm.calls).toHaveLength(3);
  });
});

describe("reponseHandoff — repli déterministe", () => {
  it("produit une réponse HANDOFF conforme au contrat", () => {
    const r = reponseHandoff("JSON invalide après 3 tentatives");
    expect(AiResponseSchema.safeParse(r).success).toBe(true);
    expect(r.next_action).toBe("HANDOFF");
    expect(r.handoff_reason).toBe("JSON invalide après 3 tentatives");
    expect(r.reply).toContain("24 heures");
  });
});

describe("prompt de qualification avec une autre entreprise (Toitures Test)", () => {
  it("nomme l'entreprise de l'identité et aucune valeur de Exemple", () => {
    const p = buildSystemPrompt(IDENTITE_FICTIVE, {}, "", "");
    expect(p).toContain("messages texte de Toitures Test, une");
    for (const c of CHAINES_OPERATRICE) expect(p).not.toContain(c);
    expect(p).toContain("pour que Paule sache où se rendre.");
    const orgOp = buildSystemPrompt(IDENTITE_OPERATRICE, {}, "", "");
    expect(orgOp).toContain("messages texte de Exemple Construction, entrepreneur en");
    expect(orgOp).toContain("PROGRAMME VITRINE");
    expect(orgOp).toContain("La personne qui se déplace pour la visite de soumission est ALEX. Utilise son\nprénom dans tes messages, ex : « Alex va se déplacer chez vous pour la visite! »");
  });
});

describe("calendrier du prompt d'Jean (2026-11-22)", () => {
  it("donne le bon jour de la semaine (le 11 décembre 2026 est un vendredi)", async () => {
    const { calendrierJours } = await import("./lead-prompt");
    const cal = calendrierJours(new Date("2026-11-22T15:00:00Z"), 30);
    expect(cal).toContain("vendredi 11 décembre 2026 (2026-12-11)");
    expect(cal).toContain("dimanche 22 novembre 2026 (2026-11-22)");
  });
});
