import { describe, expect, it } from "vitest";
import { can, niveau, rolesPour, pagePermise, filtreProjetsVisibles, apiPermise, actionConnectePermise, accueilDuRole, sessionExpiree } from "./permissions";

describe("R10 — matrice des permissions", () => {
  it("R10 — TERRAIN n'a aucun accès à la comptabilité ni aux factures", () => {
    expect(can({ role: "FIELD" }, "lire", "comptabilite.lecture")).toBe(false);
    expect(can({ role: "FIELD" }, "ecrire", "comptabilite.ecriture")).toBe(false);
    expect(can({ role: "FIELD" }, "lire", "factures")).toBe(false);
  });
  it("R10 — écriture manuelle et clôture : PROPRIETAIRE et COMPTABLE seulement (pas BUREAU)", () => {
    expect(rolesPour("comptabilite.ecriture").sort()).toEqual(["ADMIN", "COMPTABLE"]);
    expect(can({ role: "OFFICE" }, "ecrire", "comptabilite.ecriture")).toBe(false);
    expect(can({ role: "OFFICE" }, "lire", "comptabilite.lecture")).toBe(true);
  });
  it("R10 — factures et paiements : PROPRIETAIRE, BUREAU, COMPTABLE", () => {
    expect(rolesPour("factures").sort()).toEqual(["ADMIN", "COMPTABLE", "OFFICE"]);
  });
  it("R10 — projets : chargé de projet sur ses projets, terrain et comptable en lecture", () => {
    expect(niveau("CHARGE_PROJET", "projets")).toBe("assignes");
    expect(can({ role: "FIELD" }, "ecrire", "projets")).toBe(false);
    expect(can({ role: "COMPTABLE" }, "lire", "projets")).toBe(true);
    expect(can({ role: "COMPTABLE" }, "ecrire", "projets")).toBe(false);
  });
  it("R10 — terrain : chacun pour soi ; paramètres : propriétaire seulement", () => {
    expect(niveau("FIELD", "terrain")).toBe("soi");
    expect(rolesPour("parametres")).toEqual(["ADMIN"]);
  });
  it("R10 — SUPERADMIN a tout, SOUS_TRAITANT rien (portail seulement)", () => {
    for (const r of ["comptabilite.ecriture", "parametres", "factures"] as const) {
      expect(can({ role: "SUPERADMIN" }, "ecrire", r)).toBe(true);
      expect(can({ role: "SOUS_TRAITANT" }, "lire", r)).toBe(false);
    }
  });
});

describe("R10 — liste blanche des nouveaux rôles", () => {
  it("R10 — CHARGE_PROJET et COMPTABLE limités à leurs pages ; les autres rôles inchangés", () => {
    expect(pagePermise("CHARGE_PROJET", "/projets/abc")).toBe(true);
    expect(pagePermise("CHARGE_PROJET", "/comptabilite")).toBe(false);
    expect(pagePermise("CHARGE_PROJET", "/clients")).toBe(false);
    expect(pagePermise("COMPTABLE", "/comptabilite/rapports")).toBe(true);
    expect(pagePermise("COMPTABLE", "/leads")).toBe(false);
    expect(pagePermise("COMPTABLE", "/projetsX")).toBe(false);
    expect(pagePermise("OFFICE", "/clients")).toBe(true);
  });
  it("R10 — chargé de projet : seulement les projets dont il est responsable", () => {
    expect(filtreProjetsVisibles({ id: "u1", role: "CHARGE_PROJET" })).toEqual({ responsableId: "u1" });
    expect(filtreProjetsVisibles({ id: "u1", role: "OFFICE" })).toEqual({});
  });
});

describe("R10 — chargé de projet : rien hors de ses projets (pages, API, actions « connecte »)", () => {
  it("pas de tableau de bord (données de toute l'entreprise) ; accueil = /projets", () => {
    expect(pagePermise("CHARGE_PROJET", "/dashboard")).toBe(false);
    expect(pagePermise("CHARGE_PROJET", "/planification")).toBe(false);
    expect(pagePermise("CHARGE_PROJET", "/documents")).toBe(false);
    expect(accueilDuRole("CHARGE_PROJET")).toBe("/projets");
    expect(accueilDuRole("COMPTABLE")).toBe("/dashboard");
    expect(accueilDuRole("OFFICE")).toBe("/dashboard");
  });
  it("L3-02 — accueil de chaque rôle (bouton « Retour à l'accueil » des pages d'erreur) : une page permise au rôle", () => {
    const attendus = { SUPERADMIN: "/dashboard", ADMIN: "/dashboard", OFFICE: "/dashboard", COMPTABLE: "/dashboard", FIELD: "/m/jour", CHARGE_PROJET: "/projets", VENDEUR_PAP: "/terrain" } as const;
    for (const [role, accueil] of Object.entries(attendus)) {
      expect(accueilDuRole(role)).toBe(accueil);
      expect(pagePermise(role, accueil)).toBe(true);
    }
    expect(accueilDuRole(undefined)).toBe("/dashboard");
  });
  it("API : liste blanche pour les nouveaux rôles, inchangé pour les autres", () => {
    expect(apiPermise("CHARGE_PROJET", "/api/files/abc")).toBe(true);
    expect(apiPermise("CHARGE_PROJET", "/api/auth/session")).toBe(true);
    expect(apiPermise("CHARGE_PROJET", "/api/files-raw/x.jpg")).toBe(false);
    expect(apiPermise("CHARGE_PROJET", "/api/leads")).toBe(false);
    expect(apiPermise("CHARGE_PROJET", "/api/timeclock/photo/x.jpg")).toBe(false);
    expect(apiPermise("COMPTABLE", "/api/export/facture/abc")).toBe(true);
    expect(apiPermise("COMPTABLE", "/api/export/pointage")).toBe(false);
    expect(apiPermise("OFFICE", "/api/leads")).toBe(true);
    expect(apiPermise("FIELD", "/api/files-raw/x.jpg")).toBe(true);
  });
  it.skip("API du terrain (FIELD) : ses écrans seulement, jamais administration, comptabilité ni soumissions (ISO-ROLE-21)", () => {
    for (const a of ["/api/terrain/pointage", "/api/terrain/rapport", "/api/upload", "/api/upload/morceaux", "/api/m/recu", "/api/timeclock/photo", "/api/chat/flux", "/api/chat/push/apercu", "/api/files/x", "/api/notifications", "/api/widgets/ecran/j", "/api/auth/session", "/api/session/fin"]) {
      expect(apiPermise("FIELD", a), a).toBe(true);
    }
    for (const a of ["/api/export/devis/x", "/api/export/facture/x", "/api/export/compta/factures", "/api/export/rapport/bilan", "/api/export/pointage", "/api/devis/quick-create", "/api/leads", "/api/projets/x/liste-achat", "/api/ai/comptable"]) {
      expect(apiPermise("FIELD", a), a).toBe(false);
    }
  });
  it("actions « connecte » : seulement la liste du rôle (préfixe « module. » permis)", () => {
    expect(actionConnectePermise("CHARGE_PROJET", "securite.confirmer2fa")).toBe(true);
    expect(actionConnectePermise("CHARGE_PROJET", "projets.addProjectActivity")).toBe(true);
    expect(actionConnectePermise("CHARGE_PROJET", "documents.renameDocument")).toBe(false);
    expect(actionConnectePermise("CHARGE_PROJET", "clients.addClientActivity")).toBe(false);
    expect(actionConnectePermise("CHARGE_PROJET", "timeclock.kioskPunch")).toBe(false);
    expect(actionConnectePermise("COMPTABLE", "taches.deleteTodo")).toBe(false);
    expect(actionConnectePermise("FIELD", "documents.renameDocument")).toBe(true);
    expect(actionConnectePermise("OFFICE", "clients.addClientActivity")).toBe(true);
  });
});

describe("Plan 18 T1.1 — vendeur porte-à-porte (VENDEUR_PAP)", () => {
  it("matrice : porte_a_porte = ADMIN/OFFICE tous, vendeur soi ; rien d'autre", () => {
    expect(niveau("VENDEUR_PAP", "porte_a_porte")).toBe("soi");
    expect(niveau("ADMIN", "porte_a_porte")).toBe("tous");
    expect(niveau("OFFICE", "porte_a_porte")).toBe("tous");
    expect(niveau("FIELD", "porte_a_porte")).toBeNull();
    for (const r of ["comptabilite.lecture", "comptabilite.ecriture", "factures", "projets", "terrain", "parametres"] as const) {
      expect(niveau("VENDEUR_PAP", r), r).toBeNull();
    }
  });
  it("pages : /terrain (accueil), /securite et /reglages/compte seulement", () => {
    expect(accueilDuRole("VENDEUR_PAP")).toBe("/terrain");
    for (const p of ["/terrain", "/terrain/porte/abc", "/securite", "/reglages/compte"]) expect(pagePermise("VENDEUR_PAP", p), p).toBe(true);
    for (const p of ["/dashboard", "/clients", "/leads", "/porte-a-porte", "/projets", "/comptabilite", "/reglages/porte-a-porte", "/terrainx"]) {
      expect(pagePermise("VENDEUR_PAP", p), p).toBe(false);
    }
  });
  it("API : /api/pap oui, gestion du porte-à-porte et API du CRM non", () => {
    for (const a of ["/api/pap/portes", "/api/pap/cognages", "/api/pap/ma-journee", "/api/pap/commissions", "/api/session/fin", "/api/auth/session", "/api/marque"]) {
      expect(apiPermise("VENDEUR_PAP", a), a).toBe(true);
    }
    for (const a of ["/api/pap/equipe", "/api/pap/stats", "/api/pap/commissions/rapport", "/api/leads", "/api/files/x", "/api/search", "/api/export/devis/x", "/api/timeclock"]) {
      expect(apiPermise("VENDEUR_PAP", a), a).toBe(false);
    }
    // Les autres rôles ne sont pas touchés par la liste de refus du vendeur.
    expect(apiPermise("ADMIN", "/api/pap/stats")).toBe(true);
  });
  it("actions « connecte » : securite. et pap.terrain. seulement", () => {
    expect(actionConnectePermise("VENDEUR_PAP", "securite.confirmer2fa")).toBe(true);
    expect(actionConnectePermise("VENDEUR_PAP", "pap.terrain.commencerQuart")).toBe(true);
    for (const a of ["pap.territoires.enregistrer", "pap.reglages.enregistrer", "clients.addClientActivity", "documents.renameDocument", "dashboard.weather.x"]) {
      expect(actionConnectePermise("VENDEUR_PAP", a), a).toBe(false);
    }
  });
  it("session de 12 h au plus pour le vendeur ; les autres rôles inchangés", () => {
    const t = Date.UTC(2026, 10, 21, 12);
    expect(sessionExpiree({ role: "VENDEUR_PAP", connecteLe: t - 11 * 3600_000 }, t)).toBe(false);
    expect(sessionExpiree({ role: "VENDEUR_PAP", connecteLe: t - 13 * 3600_000 }, t)).toBe(true);
    expect(sessionExpiree({ role: "VENDEUR_PAP" }, t)).toBe(true);
    expect(sessionExpiree({ role: "ADMIN", connecteLe: t - 100 * 3600_000 }, t)).toBe(false);
    expect(sessionExpiree(undefined, t)).toBe(false);
  });
});
