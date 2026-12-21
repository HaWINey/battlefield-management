import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/gmail", () => ({ getAuthedClient: vi.fn() }));

import { regles, type Annuaire, type Courriel } from "@/lib/classement-courriel";

const an: Annuaire = {
  equipe: new Set(["admin@exemple.ca"]),
  partenaires: new Set(["courtier5@courtage-essai.ca"]),
  partenairesDomaines: new Set(["courtage-essai.ca"]),
  clients: new Set(["client@hotmail.com"]),
  leads: new Set(["lead@gmail.com"]),
  fournisseurs: new Set(),
  fournisseursDomaines: new Set(),
};
const c = (x: Partial<Courriel>): Courriel => ({
  id: "m", threadId: "t", de: "x@exemple.com", a: ["info@exemple-construction.ca"], sujet: "", extrait: "",
  envoye: false, categorie: null, enTetes: { listeDiffusion: false, auto: false }, ...x,
});

describe("classement-courriel — règles sans IA", () => {
  it("partenaire (même domaine) → Référencement, sans IA", () => {
    const d = regles(c({ de: "courtier2@courtage-essai.ca", sujet: "RE: soumissions" }), an);
    expect(d.libelles).toContain("Référencement");
    expect(d.final).toBe(true);
  });
  it("lead acheté SoumissionRénovation → Lead (pas Fournisseur)", () => {
    const d = regles(c({ de: "leads@fournisseur-leads.exemple", sujet: "Information du client que vous avez acheté 1105277" }), an);
    expect(d.libelles).toEqual(["Lead"]);
  });
  it("virement Interac → Paiement", () => {
    const d = regles(c({ de: "notify@payments.interac.ca", sujet: "Virement INTERAC : vous avez reçu 500 $" }), an);
    expect(d.libelles).toContain("Paiement");
    expect(d.final).toBe(true);
  });
  it("code de vérification automatique → Sécurité & codes", () => {
    const d = regles(c({ de: "noreply@account.tiktok.com", sujet: "494751 is your 6-digit code", enTetes: { listeDiffusion: false, auto: true } }), an);
    expect(d.libelles).toEqual(["Sécurité & codes"]);
  });
  it("alerte interne envoyée à l'équipe → Notifications, jamais Lead", () => {
    const d = regles(c({ de: "info@exemple-construction.ca", envoye: true, a: ["admin@exemple.ca"], sujet: "📞 3 appels planifiés" }), an);
    expect(d.libelles).toEqual(["Notifications"]);
    const p = regles(c({ de: "info@exemple-construction.ca", envoye: true, a: ["admin@exemple.ca"], sujet: "🤝 Julie a répondu" }), an);
    expect(p.libelles).toEqual(["Notifications", "Référencement"]);
  });
  it("client connu → Client, l'IA complète (Facture/Paiement…)", () => {
    const d = regles(c({ de: "client@hotmail.com", sujet: "Question sur les travaux" }), an);
    expect(d.libelles).toEqual(["Client"]);
    expect(d.final).toBe(false);
  });
});
