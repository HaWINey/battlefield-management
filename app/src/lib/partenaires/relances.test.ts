import { describe, it, expect } from "vitest";
import { momentRelance, tutoie, texteRelance } from "@/lib/partenaires/relances";
import { partiesQuebec } from "@/lib/fuseau-quebec";
import { contientUnPrix } from "@/lib/marketing/publication";

const jourSemaine = (d: Date) => {
  const p = partiesQuebec(d);
  return new Date(Date.UTC(p.annee, p.mois - 1, p.jour)).getUTCDay();
};

describe("momentRelance", () => {
  it("J+5 à 10 h, heure de Québec", () => {
    const d = momentRelance(new Date("2026-11-16T20:00:00Z"), 5); // lundi 15 h → samedi 21 → lundi 23
    const p = partiesQuebec(d);
    expect([p.mois, p.jour, p.heure, p.minute]).toEqual([11, 23, 10, 0]);
  });
  it("jamais la fin de semaine", () => {
    for (let j = 0; j < 14; j++) {
      const js = jourSemaine(momentRelance(new Date("2026-11-16T15:00:00Z"), j + 1));
      expect(js).not.toBe(0);
      expect(js).not.toBe(6);
    }
  });
  it("J+3 un mercredi → samedi → lundi", () => {
    const p = partiesQuebec(momentRelance(new Date("2026-11-18T15:00:00Z"), 3));
    expect([p.jour, p.heure]).toEqual([23, 10]);
  });
});

describe("tutoie", () => {
  it("repère le tutoiement", () => {
    expect(tutoie(["Salut l'admin! J'ai bien reçu ton courriel"])).toBe(true);
    expect(tutoie(["Si tu veux venir réseauter"])).toBe(true);
    expect(tutoie(["Je regarde le courriel ce soir", "Merci"])).toBe(false);
    expect(tutoie(["Bonjour M. Tremblay, merci pour votre suivi."])).toBe(false);
  });
});

describe("texteRelance", () => {
  it("entente : lien inclus, jamais de prix, 2e = dernier rappel", () => {
    const t1 = texteRelance({ motif: "entente", n: 1, tu: false, lien: "https://x/e/1" });
    const t2 = texteRelance({ motif: "entente", n: 2, tu: true, lien: "https://x/e/1" });
    expect(t1).toContain("https://x/e/1");
    expect(t1).toContain("avez-vous");
    expect(t2).toContain("Dernier petit rappel");
    expect(t2).toContain("dis-le-moi");
    expect(contientUnPrix(t1) || contientUnPrix(t2)).toBe(false);
  });
  it("conversation : court, au « je », pas d'entente", () => {
    const t = texteRelance({ motif: "conversation", n: 1, tu: true });
    expect(t).toMatch(/^Petit suivi/);
    expect(t).not.toMatch(/entente/i);
    expect(t).not.toMatch(/l'admin/);
  });
});
