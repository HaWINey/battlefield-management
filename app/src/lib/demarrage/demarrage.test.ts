import { describe, expect, it } from "vitest";
import { analyserCsvClients } from "./import-clients";
import { assistantApplicable, lireJson, nbTraitees, prochaineEtape } from "./etat";
import { courrielInvitationEmploye } from "@/lib/organisation/invitation-courriel";

describe("assistant de démarrage (module 13 R14)", () => {
  it("jamais pour Exemple ni en session support ; propriétaire (ADMIN) d'une autre organisation", () => {
    expect(assistantApplicable({ role: "ADMIN", orgId: "org_principale" })).toBe(false);
    expect(assistantApplicable({ role: "SUPERADMIN" })).toBe(false);
    expect(assistantApplicable({ role: "ADMIN", orgId: "cb" })).toBe(true);
    expect(assistantApplicable({ role: "OFFICE", orgId: "cb" })).toBe(false);
    expect(assistantApplicable({ role: "ADMIN", orgId: "cb", support: { id: "s" } })).toBe(false);
  });
  it("progression : JSON tolérant, prochaine étape, étapes passées comptées", () => {
    expect(lireJson(null)).toEqual({ etapes: {} });
    expect(lireJson("pas du json")).toEqual({ etapes: {} });
    const e = lireJson(JSON.stringify({ etapes: { infos: "fait", marque: "passe", inconnue: "fait", equipe: "bizarre" }, vuLe: "x" }));
    expect(e).toEqual({ etapes: { infos: "fait", marque: "passe" }, vuLe: "x" });
    expect(prochaineEtape(e)).toBe("equipe");
    expect(nbTraitees(e)).toBe(2);
    expect(prochaineEtape({ etapes: { infos: "fait", marque: "fait", equipe: "passe", clients: "fait", finances: "passe" } })).toBeNull();
  });
  it("CSV de clients : en-têtes français/anglais, séparateur deviné, lignes invalides signalées", () => {
    const csv = "﻿Nom;Courriel;Téléphone;Code postal;Type\nJean Tremblay;JEAN@exemple.com;418 555-0100;G1A 1A1;Commercial\n;sans@nom.com;;;\nMarie;pas-un-courriel;;;\n";
    const a = analyserCsvClients(csv);
    expect(a.lignes).toEqual([
      expect.objectContaining({ name: "Jean Tremblay", email: "jean@exemple.com", phone: "418 555-0100", postalCode: "G1A 1A1", type: "COMMERCIAL" }),
    ]);
    expect(a.erreurs).toHaveLength(2);
    expect(analyserCsvClients("name,email\nA,a@b.co\n").lignes).toEqual([expect.objectContaining({ name: "A", email: "a@b.co", type: "RESIDENTIEL" })]);
    expect(analyserCsvClients("courriel\nx@y.z\n").erreurs[0]).toMatch(/nom/);
  });
  it("courriel d'invitation d'un employé : plateforme, lien inclus, aucune mention de Exemple", () => {
    const c = courrielInvitationEmploye({ nom: "Léa", organisation: "Toitures X", invitePar: "Jean", lien: "https://exemple.invalid/invitation/abc", heures: 72, urlConnexion: "https://exemple.invalid/login" });
    expect(c.text).toContain("https://exemple.invalid/invitation/abc");
    expect(`${c.subject}${c.text}${c.html}`).not.toMatch(/Exemple/);
  });
});
