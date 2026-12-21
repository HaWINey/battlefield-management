import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import {
  CLES_FONCTIONS,
  CLES_LIMITES,
  EXCLUES_BETA,
  FEATURES,
  MAX_STOCKAGE_GO,
  MODULE_VERS_FONCTION,
  PLAN_BETA,
  PLAN_OPERATEUR,
  fonctionDeAction,
  fonctionDeApi,
  fonctionDeJob,
  fonctionDeOutilIa,
  fonctionDePage,
  fonctionsDeOutilMcp,
  resoudreDroits,
  type DefinitionFonction,
} from "./fonctions";

const SRC = path.resolve(__dirname, "../..");
const APP = path.join(SRC, "app");
const def = (c: string) => FEATURES[c as keyof typeof FEATURES] as DefinitionFonction;

function fichiers(dir: string, nom: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const e of readdirSync(dir)) {
    const p = path.join(dir, e);
    if (statSync(p).isDirectory()) out.push(...fichiers(p, nom));
    else if (e === nom) out.push(p);
  }
  return out;
}

describe("R8 — plans de départ", () => {
  it("BETA : tout sauf les 5 fonctions exclues ; limites du §5", () => {
    for (const c of CLES_FONCTIONS) expect(PLAN_BETA.features[c]).toBe(!EXCLUES_BETA.includes(c));
    expect([...EXCLUES_BETA].sort()).toEqual([
      "api_publique", "avis_google", "demandes_prix_fournisseurs", "demandes_prix_sous_traitants", "demarrage_projet", "ia_receptionniste", "import_historique", "infolettre",
      "porte_a_porte", "publications_sociales", "referencement_partenaires", "scraping_entreprises_rbq", "scraping_permis", "scraping_produits_quincailleries",
      "services_financiers", "site_web", "textos",
    ]);
    expect(PLAN_BETA.limites).toEqual({
      stockageGo: 15, utilisateurs: 10, iaBudgetMensuelUsd: 25, iaAppelsParJour: 300, scrapingRequetesParJour: 500,
      courrielsParJour: 500, textosParMois: 300, tailleMaxFichierMo: 100, historiquePages: 1000, historiqueBudgetUsd: 30,
    });
  });

  it("la migration insère exactement PLAN_BETA et PLAN_OPERATEUR et attribue OPERATEUR à l'opératrice", () => {
    const sql = readFileSync(path.join(SRC, "../prisma/migrations/20261117110000_plans_quotas/migration.sql"), "utf8");
    const json = [...sql.matchAll(/'(\{[^']*\})'::jsonb/g)].map((m) => JSON.parse(m[1]));
    // + migration de données 20261117140000_beta_sans_envois_operatrice (fonctions retirées de BETA ensuite).
    const patch = readFileSync(path.join(SRC, "../prisma/migrations/20261117140000_beta_sans_envois_operatrice/migration.sql"), "utf8");
    const retrait = JSON.parse(patch.match(/'(\{[^']*\})'::jsonb/)![1]);
    // + 20261120170000_import_historique (fonction import_historique et ses deux enveloppes).
    const histo = readFileSync(path.join(SRC, "../prisma/migrations/20261120170000_import_historique/migration.sql"), "utf8");
    const [hFeatBeta, hLimBeta, hFeatOp] = [...histo.matchAll(/'(\{[^']*\})'::jsonb/g)].map((m) => JSON.parse(m[1]));
    // Plan 18 : porte_a_porte n'a PAS de migration de données. Absente du JSON de BETA = non incluse (resoudreDroits) ;
    // OPERATEUR est illimité (toute fonction ajoutée plus tard est incluse pour Exemple).
    // Plan 20 : services_financiers non plus (interne à Exemple, Alex Admin seulement : lib/finances-privees).
    // Module 16 : demarrage_projet non plus (activé entreprise par entreprise).
    const pap = { beta: { porte_a_porte: false, services_financiers: false, demarrage_projet: false }, op: { porte_a_porte: true, services_financiers: true, demarrage_projet: true } };
    expect({ ...json[0], ...retrait, ...hFeatBeta, ...pap.beta }).toEqual(PLAN_BETA.features);
    expect({ ...json[1], ...hLimBeta }).toEqual(PLAN_BETA.limites);
    expect({ ...json[2], ...hFeatOp, ...pap.op }).toEqual(PLAN_OPERATEUR.features);
    expect(json[3]).toEqual({});
    expect(sql).toMatch(/SET "planId" = 'plan_operateur' WHERE "estOperateur" = true/);
    expect(sql.trim().endsWith("SELECT public.rls_appliquer_organisation();")).toBe(true);
  });
});

describe("R6 — résolution : surcharge, sinon plan", () => {
  const beta = { ...PLAN_BETA, code: "BETA" };
  it("plan seul", () => {
    const d = resoudreDroits({ plan: beta, estOperateur: false, surcharges: [] });
    expect(d.features.api_publique).toBe(false);
    expect(d.features.comptabilite).toBe(true);
    expect(d.limites.stockageGo).toBe(15);
    expect(d.sources.api_publique).toBe("plan");
  });
  it("surcharge d'une fonction et d'une limite, avec motif ; valeurs invalides ignorées", () => {
    const d = resoudreDroits({
      plan: beta,
      estOperateur: false,
      surcharges: [
        { cle: "api_publique", valeur: true, motif: "essai" },
        { cle: "comptabilite", valeur: false },
        { cle: "iaBudgetMensuelUsd", valeur: 100 },
        { cle: "textosParMois", valeur: null },
        { cle: "courrielsParJour", valeur: "beaucoup" },
        { cle: "inconnue", valeur: true },
      ],
    });
    expect(d.features.api_publique).toBe(true);
    expect(d.surcharges.api_publique).toEqual({ valeur: true, motif: "essai" });
    expect(d.features.comptabilite).toBe(false);
    expect(d.limites.iaBudgetMensuelUsd).toBe(100);
    expect(d.limites.textosParMois).toBeNull();
    expect(d.limites.courrielsParJour).toBe(500);
    expect(d.sources.courrielsParJour).toBe("plan");
  });
  it("stockage : jamais au-delà de MAX_STOCKAGE_GO (surcharge ou plan), sauf plan illimité sans surcharge", () => {
    expect(resoudreDroits({ plan: beta, estOperateur: false, surcharges: [{ cle: "stockageGo", valeur: 40 }] }).limites.stockageGo).toBe(MAX_STOCKAGE_GO);
    expect(resoudreDroits({ plan: beta, estOperateur: false, surcharges: [{ cle: "stockageGo", valeur: null }] }).limites.stockageGo).toBe(MAX_STOCKAGE_GO);
    expect(resoudreDroits({ plan: { ...beta, limites: {} }, estOperateur: false, surcharges: [] }).limites.stockageGo).toBe(MAX_STOCKAGE_GO);
    const op = resoudreDroits({ plan: { ...PLAN_OPERATEUR, code: "OPERATEUR" }, estOperateur: true, surcharges: [] });
    expect(op.limites.stockageGo).toBeNull();
  });
  it("OPERATEUR (Exemple) : toutes les fonctions, aucune limite", () => {
    const d = resoudreDroits({ plan: { ...PLAN_OPERATEUR, code: "OPERATEUR" }, estOperateur: true, surcharges: [] });
    for (const c of CLES_FONCTIONS) expect(d.features[c]).toBe(true);
    for (const c of CLES_LIMITES) expect(d.limites[c]).toBeNull();
    // plan illimité : une fonction absente de son JSON (ajoutée plus tard) est quand même incluse
    expect(resoudreDroits({ plan: { features: {}, limites: {}, illimite: true, code: "X" }, estOperateur: true, surcharges: [] }).features.mcp).toBe(true);
  });
  it("sans plan : OPERATEUR pour l'opératrice, BETA sinon", () => {
    expect(resoudreDroits({ plan: null, estOperateur: true, surcharges: [] }).features.mcp).toBe(true);
    expect(resoudreDroits({ plan: null, estOperateur: false, surcharges: [] }).features.api_publique).toBe(false);
  });
});

describe("Correspondances", () => {
  it("pages, API, actions (préfixe le plus long)", () => {
    expect(fonctionDePage("/comptabilite/factures/1")).toBe("comptabilite");
    expect(fonctionDePage("/comptabilite/banque")).toBe("banque");
    expect(fonctionDePage("/clients?tab=leads")).toBe("crm");
    expect(fonctionDePage("/messages")).toBe("crm"); // L4-06 : boîte « À répondre »
    expect(fonctionDeAction("messages.marquerTraite")).toBe("crm");
    expect(fonctionDePage("/dashboard")).toBeNull();
    expect(fonctionDePage("/file")).toBe("crm"); // L4-07 : file du jour
    expect(fonctionDePage("/devisx")).toBeNull();
    expect(fonctionDeApi("/api/fiches/abc/analyse-photos")).toBe("ia_ocr_documents");
    expect(fonctionDeApi("/api/fiches/abc/photos")).toBe("fiches");
    expect(fonctionDeAction("comptabilite.creerFacture")).toBe("comptabilite");
    expect(fonctionDeAction("admin.leads.scrape")).toBe("scraping_entreprises_rbq");
    expect(fonctionDeAction("equipe.vehicules.createVehicle")).toBe("flotte");
    expect(fonctionDeAction("equipe.ajouterEmploye")).toBe("pointage");
    expect(fonctionDeAction("admin.utilisateurs.createUser")).toBeNull();
    expect(fonctionDeAction("send-quote")).toBe("soumissions");
    expect(fonctionsDeOutilMcp("estimer")).toEqual(["mcp", "estimateur_v2"]);
    expect(fonctionsDeOutilMcp("inconnu")).toEqual(["mcp"]);
    expect(fonctionDeJob("CAMPAGNE")).toBe("campagnes_courriel");
    expect(fonctionDeOutilIa("scan-facture")).toBe("ia_ocr_documents");
    expect(fonctionDeOutilIa("ia-leads")).toBeNull();
  });

  it("chaque page déclarée a son layout.tsx gardé par sa fonction (vérification serveur)", () => {
    for (const c of CLES_FONCTIONS) {
      for (const p of def(c).pages ?? []) {
        const f = path.join(APP, "(app)", p, "layout.tsx");
        expect(existsSync(f), `${f} manquant`).toBe(true);
        expect(readFileSync(f, "utf8")).toContain(`<GardeFonction cle="${c}">`);
      }
    }
  });

  it("chaque route d'API déclarée appelle refusFonction avec sa fonction", () => {
    for (const c of CLES_FONCTIONS) {
      for (const p of def(c).api ?? []) {
        const routes = fichiers(path.join(APP, p), "route.ts");
        expect(routes.length, `aucune route sous ${p}`).toBeGreaterThan(0);
        for (const r of routes) {
          const rel = "/" + path.relative(APP, path.dirname(r)).split(path.sep).join("/");
          if (fonctionDeApi(rel) !== c) continue; // couverte par une fonction plus précise
          expect(readFileSync(r, "utf8"), r).toMatch(new RegExp(`refusFonction\\("${c}"`));
        }
      }
    }
  });

  it("outils MCP, jobs et outils IA déclarés existent dans le code", () => {
    const mcp = readdirSync(path.join(SRC, "lib/mcp")).filter((f) => f.endsWith(".ts") && !f.includes(".test.")).map((f) => readFileSync(path.join(SRC, "lib/mcp", f), "utf8")).join("\n");
    const executer = readFileSync(path.join(SRC, "lib/jobs/executer.ts"), "utf8");
    for (const c of CLES_FONCTIONS) {
      for (const o of def(c).outilsMcp ?? []) expect(mcp, `outil MCP ${o}`).toContain(`name: "${o}"`);
      for (const j of def(c).jobs ?? []) expect(executer, `job ${j}`).toMatch(new RegExp(`\\b${j}:`));
    }
  });

  it("anciens modules de l'étape 0 : chacun est une fonction", () => {
    for (const f of Object.values(MODULE_VERS_FONCTION)) expect(CLES_FONCTIONS).toContain(f);
  });

  it("une fonction « à venir » n'a aucun point de contrôle ; les autres en ont au moins un", () => {
    for (const c of CLES_FONCTIONS) {
      const d = def(c);
      const points = [d.pages, d.api, d.actions, d.outilsMcp, d.jobs, d.outilsIa].reduce((n, l) => n + (l?.length ?? 0), 0);
      if (d.aVenir) expect(points, c).toBe(0);
      else if (c !== "textos" && c !== "enrichissement_web") expect(points, c).toBeGreaterThan(0);
    }
  });
});

describe("Import de l'historique (fonction payante)", () => {
  it("exclue de BETA, enveloppes cumulatives, outil IA rattaché, page et API déclarées", () => {
    expect(PLAN_BETA.features.import_historique).toBe(false);
    expect(fonctionDeOutilIa("historique-extraction")).toBe("import_historique");
    expect(fonctionDeApi("/api/historique/abc/fichiers")).toBe("import_historique");
    expect(fonctionDeAction("historique.lancer")).toBe("import_historique");
    expect(resoudreDroits({ plan: null, estOperateur: false, surcharges: [{ cle: "import_historique", valeur: true }] }).features.import_historique).toBe(true);
    // Exemple (OPERATEUR) : tout inclus, mais la migration pose une surcharge « false » jusqu'au pilote.
    expect(resoudreDroits({ plan: null, estOperateur: true, surcharges: [{ cle: "import_historique", valeur: false }] }).features.import_historique).toBe(false);
  });
});

describe("Porte-à-porte (plan 18, T1.2)", () => {
  it("interrupteur : pages, API et actions rattachées ; jamais en lecture seule", () => {
    expect(fonctionDePage("/terrain")).toBe("porte_a_porte");
    expect(fonctionDePage("/porte-a-porte/territoires")).toBe("porte_a_porte");
    expect(fonctionDeAction("pap.terrain.commencerQuart")).toBe("porte_a_porte");
    expect(def("porte_a_porte").lectureSeuleSiDesactive).toBeFalsy();
  });
  it("Exemple (OPERATEUR) l'a ; une autre entreprise (BETA ou plan en base sans la clé) ne l'a pas par défaut", () => {
    expect(resoudreDroits({ plan: { ...PLAN_OPERATEUR, code: "OPERATEUR" }, estOperateur: true, surcharges: [] }).features.porte_a_porte).toBe(true);
    expect(resoudreDroits({ plan: { ...PLAN_BETA, code: "BETA" }, estOperateur: false, surcharges: [] }).features.porte_a_porte).toBe(false);
    expect(resoudreDroits({ plan: { features: { crm: true }, limites: {}, illimite: false, code: "BETA" }, estOperateur: false, surcharges: [] }).features.porte_a_porte).toBe(false);
    expect(resoudreDroits({ plan: null, estOperateur: false, surcharges: [{ cle: "porte_a_porte", valeur: true }] }).features.porte_a_porte).toBe(true);
  });
});
