import { describe, expect, it } from "vitest";
import { analyserDesabonnement, normaliserMessage } from "./mots-desabonnement";

describe("normaliserMessage", () => {
  it("minuscules, sans accents, sans ponctuation ni emoji", () => {
    expect(normaliserMessage("  ARRÊTEZ!!! 🙏 ")).toBe("arretez");
    expect(normaliserMessage("Ne m'écrivez   plus.")).toBe("ne m ecrivez plus");
    expect(normaliserMessage("")).toBe("");
  });
});

describe("analyserDesabonnement — message entier = désabonnement", () => {
  it.each([
    "STOP",
    "stop",
    "Stop.",
    "stop.",
    "  Stop !! ",
    "STOP ALL",
    "stopall",
    "Arrêt",
    "ARRÊT",
    "arret",
    "Arrête",
    "arrete",
    "Arrêtez",
    "ARRÊTEZ!",
    "arrêtez svp",
    "Arrêtez s'il vous plaît",
    "STOP merci",
    "désabonner",
    "Désabonnement",
    "désinscrire",
    "unsubscribe",
    "Cancel",
    "END",
    "quit",
    "Retirez-moi",
    "stop stop",
  ])("« %s » → DESABONNEMENT", (texte) => {
    expect(analyserDesabonnement(texte)).toBe("DESABONNEMENT");
  });
});

describe("analyserDesabonnement — phrases explicites n'importe où", () => {
  it.each([
    "stop de m'écrire",
    "Arrêtez de m'écrire",
    "Arrête de me texter svp",
    "Bonjour, cessez de me contacter.",
    "Ne m'écrivez plus",
    "SVP ne me textez plus, merci",
    "Retirez-moi de votre liste",
    "Enlevez mon numéro de vos listes",
    "Je ne veux plus de messages",
    "Plus de messages svp",
    "Je veux me désabonner",
    "Please stop texting me",
    "Don't contact me again",
    "remove me from your list",
  ])("« %s » → DESABONNEMENT", (texte) => {
    expect(analyserDesabonnement(texte)).toBe("DESABONNEMENT");
  });
});

describe("analyserDesabonnement — mot-clé au milieu d'une phrase : jamais un désabonnement", () => {
  it.each([
    "quand la pluie arrête je vous rappelle",
    "Pouvez-vous passer quand la pluie arrête?",
    "il y a un stop au coin",
    "Arrêtez-vous au 2e garage",
    "Le camion peut se stationner à l'arrêt d'autobus",
  ])("« %s » → DOUTEUX", (texte) => {
    expect(analyserDesabonnement(texte)).toBe("DOUTEUX");
  });

  it("une phrase normale n'est ni douteuse ni un désabonnement", () => {
    expect(analyserDesabonnement("On peut arranger ça pour mardi?")).toBeNull();
    expect(analyserDesabonnement("Oui parfait pour la visite")).toBeNull();
    // « cancel » dans une phrase = annuler un RDV, pas se désabonner
    expect(analyserDesabonnement("I need to cancel the appointment")).toBeNull();
  });
});

describe("analyserDesabonnement — réabonnement et cas vides", () => {
  it.each(["START", "start", "Unstop", "réabonner"])("« %s » → REABONNEMENT", (texte) => {
    expect(analyserDesabonnement(texte)).toBe("REABONNEMENT");
  });
  it("« oui » n'est pas un réabonnement", () => {
    expect(analyserDesabonnement("oui")).toBeNull();
  });
  it("emoji seul, message vide ou blanc → null", () => {
    expect(analyserDesabonnement("👍")).toBeNull();
    expect(analyserDesabonnement("")).toBeNull();
    expect(analyserDesabonnement("   ")).toBeNull();
    expect(analyserDesabonnement(undefined as unknown as string)).toBeNull();
  });
});

