import { describe, expect, it } from "vitest";
import { contientUnPrix } from "@/lib/envoi/prix";
import { peutProposerTexto, prenomDe, prochainNeufHeures, texteEssaiAppel, texteRepriseRdv, textoPartMaintenant } from "./modeles-texto";

describe("textos modèles après un appel manqué (L4-04)", () => {
  const textes = [
    texteEssaiAppel({ prenom: "Jean", typeTravaux: "Cuisine", signature: "Exemple" }),
    texteEssaiAppel({}),
    texteRepriseRdv({ prenom: "Julie", signature: "Exemple" }),
    texteRepriseRdv({}),
  ];

  it("aucun gabarit ne contient de montant", () => {
    for (const t of textes) expect(contientUnPrix(t)).toBe(false);
  });

  it("signés Exemple (par défaut aussi)", () => {
    for (const t of textes) expect(t.endsWith("— Exemple")).toBe(true);
  });

  it("prénom et type de travaux dans le texte", () => {
    expect(texteEssaiAppel({ prenom: "Jean", typeTravaux: "Cuisine", signature: "Exemple" })).toBe(
      "Bonjour Jean, j'ai essayé de vous joindre au sujet de votre projet de cuisine. Quel moment vous convient pour un court appel ? — Exemple",
    );
    expect(texteEssaiAppel({})).toContain("Bonjour, j'ai essayé de vous joindre au sujet de votre projet.");
    expect(prenomDe("  Jean   Tremblay ")).toBe("Jean");
    expect(prenomDe(null)).toBe("");
  });
});

describe("quand proposer le texto", () => {
  const maintenant = new Date("2026-12-10T18:00:00Z");
  it("pas si désabonné, sans téléphone ou texto parti depuis moins de 24 h", () => {
    expect(peutProposerTexto({ optOut: true, aTelephone: true }, maintenant)).toBe(false);
    expect(peutProposerTexto({ optOut: false, aTelephone: false }, maintenant)).toBe(false);
    expect(peutProposerTexto({ optOut: false, aTelephone: true, dernierTextoSortant: "2026-12-10T10:00:00Z" }, maintenant)).toBe(false);
    expect(peutProposerTexto({ optOut: false, aTelephone: true, dernierTextoSortant: "2026-12-09T10:00:00Z" }, maintenant)).toBe(true);
    expect(peutProposerTexto({ optOut: false, aTelephone: true }, maintenant)).toBe(true);
  });

  it("après 20 h (heure de Québec) : planifié au lendemain 9 h", () => {
    const soir = new Date("2026-12-11T02:30:00Z"); // 21 h 30 le 10 déc. à Québec
    expect(textoPartMaintenant(soir)).toBe(false);
    expect(prochainNeufHeures(soir)).toEqual({ quand: "2026-12-11T09:00", demain: true });
  });

  it("tôt le matin : 9 h le jour même ; l'après-midi : part tout de suite", () => {
    expect(prochainNeufHeures(new Date("2026-12-10T11:00:00Z"))).toEqual({ quand: "2026-12-10T09:00", demain: false }); // 6 h
    expect(textoPartMaintenant(maintenant)).toBe(true); // 13 h
  });
});
