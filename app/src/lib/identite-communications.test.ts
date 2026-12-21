/**
 * T0.3 — communications aux leads et clients rendues avec l'identité de l'entreprise : avec une autre entreprise
 * (« Toitures Test »), aucune valeur propre à Exemple ne sort ; avec Exemple, le texte d'avant est inchangé.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/gmail", () => ({ sendEmail: vi.fn(), createCalendarEvent: vi.fn() }));
vi.mock("@/lib/sms", () => ({ sendText: vi.fn(), startChat: vi.fn(), toE164: (t: string) => t }));
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: vi.fn() , texterAdminSeulement: vi.fn(), lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false,}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/organisation/parametres", async () => {
  const { IDENTITE_OPERATRICE } = await import("@/lib/organisation/identites.test.data");
  return { getIdentite: async () => IDENTITE_OPERATRICE, ORG_OPERATEUR_ID: "org_principale" };
});

import { CHAINES_OPERATRICE, IDENTITE_FICTIVE, IDENTITE_OPERATRICE } from "@/lib/organisation/identites.test.data";
import { relanceLead } from "@/lib/actions/lead-followup";
import { courrielRendu } from "@/lib/visualiseur/deblocage";
import { messageLimite } from "@/lib/visualiseur/config";
import { textesRappelRdv } from "@/lib/jobs/rappels";
import { composeNotifChantier } from "@/lib/chantier-notifs";
import { corpsHtml } from "@/lib/actions/campagne";
import { buildIcs } from "@/lib/ics";

const sansOperatrice = (t: string) => {
  for (const c of CHAINES_OPERATRICE) expect(t).not.toContain(c);
};

describe("relance d'un lead silencieux", () => {
  it("Toitures Test : texto et courriel au nom de l'entreprise, aucune valeur de Exemple", () => {
    const r = relanceLead(IDENTITE_FICTIVE, "2j", "Julie", "votre toiture", true)!;
    expect(r.texto).toContain("C'est Paule de Toitures Test.");
    expect(r.sujet).toBe("Suivi de votre demande — Toitures Test");
    expect(r.html).toContain("Paule — Toitures Test");
    expect(r.texto + r.html).not.toContain("Jean");
    expect(r.texto + r.html).not.toContain("Alex");
    sansOperatrice(r.texto + r.sujet + r.html);
  });
  it("Exemple : texte inchangé ; étape inconnue → null", () => {
    const r = relanceLead(IDENTITE_OPERATRICE, "2j", "Julie", "votre cuisine")!;
    expect(r.texto).toBe("Bonjour Julie! 😊 C'est Alex de Exemple Construction. Je voulais m'assurer que mon message ne s'était pas perdu — vous avez toujours votre cuisine en tête? Ça me ferait plaisir de vous aider.");
    expect(r.html).toBe(`<p>${r.texto}</p><p>Au plaisir,<br/>Alex — Exemple Construction</p>`);
    expect(relanceLead(IDENTITE_OPERATRICE, "99j", "Julie", "x")).toBeNull();
  });
});

describe("courriel du rendu du visualiseur", () => {
  it("Toitures Test : signature, téléphone et pied de l'entreprise, aucune valeur de Exemple", () => {
    const h = courrielRendu(IDENTITE_FICTIVE, "Julie", "Cuisine", "https://exemple.test/r.jpg");
    expect(h).toContain("Vous préférez appeler ? 581 555-0101.");
    expect(h).toContain("<p>Toto<br/>Toitures Test · Licence RBQ 1111-2222-33 · toitures-test.ca</p>");
    sansOperatrice(h);
    sansOperatrice(messageLimite(IDENTITE_FICTIVE));
  });
  it("Exemple : mêmes lignes qu'avant", () => {
    const h = courrielRendu(IDENTITE_OPERATRICE, "Julie", "Cuisine", "https://exemple.test/r.jpg");
    expect(h).toContain("    <p>Vous préférez appeler ? 418 555-0100.</p>\n    <p>Exemple<br/>Exemple Construction · Licence RBQ 1234-5678-9-01 · exemple-construction.ca</p>");
    expect(messageLimite(IDENTITE_OPERATRICE)).toBe("L'outil a atteint sa limite pour aujourd'hui. Revenez demain ou appelez-nous au 418 555-0100.");
  });
});

describe("autres messages aux clients", () => {
  it("rappel de RDV, avis de chantier, pied de campagne, calendrier : aucune valeur de Exemple", () => {
    const rdv = textesRappelRdv(IDENTITE_FICTIVE, "Julie", new Date("2026-12-01T15:00:00Z"), new Date("2026-11-30T15:00:00Z"));
    expect(rdv.smsBody).toContain("avec Toitures Test");
    sansOperatrice(rdv.smsBody + rdv.emailHtml);
    sansOperatrice(composeNotifChantier(IDENTITE_FICTIVE, { nomClient: "Julie", date: "2026-12-01" }));
    sansOperatrice(corpsHtml(IDENTITE_FICTIVE, "Bonjour {prenom}", "Julie Test", false));
    const ics = buildIcs([{ uid: "a1", start: new Date(), durationMin: 30, summary: "RDV" }], IDENTITE_FICTIVE);
    expect(ics).toContain("UID:a1@toitures-test");
    sansOperatrice(ics);
  });
  it("calendrier de Exemple : UID et nom inchangés (sinon les agendas abonnés dupliquent les RDV)", () => {
    const ics = buildIcs([{ uid: "a1", start: new Date(), durationMin: 30, summary: "RDV" }], IDENTITE_OPERATRICE);
    expect(ics).toContain("UID:a1@exemple-construction\r\n");
    expect(ics).toContain("PRODID:-//Exemple Construction//CRM//FR");
    expect(ics).toContain("X-WR-CALNAME:Exemple Construction — RDV");
  });
});
