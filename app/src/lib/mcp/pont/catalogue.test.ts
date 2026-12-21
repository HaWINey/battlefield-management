/**
 * Garde-fous du catalogue du pont MCP (plan 18) : lecture STATIQUE des sources (importer le catalogue chargerait
 * toutes les actions du CRM). Vérifie : noms uniques, outils dédiés uniques et distincts des outils MCP existants,
 * catégorie valide, aucune action interdite au MCP.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fonctionsDeLAction } from "./executer";

const DOSSIER = path.resolve(__dirname, "modules");
const sources = readdirSync(DOSSIER).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts")).map((f) => ({ f, s: readFileSync(path.join(DOSSIER, f), "utf8") }));
const tout = sources.map((x) => x.s).join("\n");
const noms = [...tout.matchAll(/^\s+nom: "([^"]+)",$/gm)].map((m) => m[1]);
const outils = [...tout.matchAll(/^\s+outil: "([^"]+)",$/gm)].map((m) => m[1]);
const categories = [...tout.matchAll(/^\s+categorie: "([^"]+)",$/gm)].map((m) => m[1]);

/** Actions jamais pilotables par le MCP (docs/plan/18-mcp-complet.md §5). */
const INTERDITES = [
  "securite/approbations", "approuverAction", "refuserAction", // approbations
  "commencer2fa", "confirmer2fa", "regenererCodes", "setUserPassword", "changerMonMotDePasse", "choisirMotDePasse", // 2FA, mots de passe
  "admin/utilisateurs", "createUser", "updateUser", "toggleUserActive", "compteRole", "compte2fa", "compteActif", // comptes et rôles
  "admin/(console)", "parametres/integrations", "admin/gmail", "oauth/authorize", "login/actions", "signOutAction",
  "supprimerToutAction", "changerOrganisation",
];

describe("catalogue du pont MCP", () => {
  it("a des actions", () => expect(noms.length).toBeGreaterThan(0));
  it("noms uniques au format module.verbe (module avec tiret permis : nom de action(), ex. demarrage-projet.demarrer)", () => {
    expect(new Set(noms).size).toBe(noms.length);
    for (const n of noms) expect(n, n).toMatch(/^[a-z_]+(-[a-z_]+)*\.[A-Za-z0-9_]+$/);
  });
  it("chaque entrée a une catégorie valide", () => {
    expect(categories.length).toBe(noms.length);
    for (const c of categories) expect(["lecture", "interne", "sortant", "argent", "suppression"]).toContain(c);
  });
  it("outils dédiés uniques, snake_case, distincts des outils MCP existants", () => {
    expect(new Set(outils).size).toBe(outils.length);
    const mcp = ["tools.ts", "outils-marketing.ts", "outils-chatbot.ts", "outils-catalogue.ts", "outils-estimation.ts"]
      .map((f) => readFileSync(path.resolve(__dirname, "..", f), "utf8"))
      .join("\n");
    for (const o of outils) {
      expect(o, o).toMatch(/^[a-z][a-z0-9_]+$/);
      expect(mcp.includes(`name: "${o}"`), `${o} existe déjà dans le MCP`).toBe(false);
      expect(["actions_crm", "executer_action_crm"]).not.toContain(o);
    }
    // 60 → 80 (module 16, démarrage de projet) → 120 (décision de l'admin du 2026-12-01 : garder tous les outils affichés et
    // en ajouter pour les nouveautés ; la vitesse se gagne par executer_lot_crm et les dossiers complets, pas en cachant)
    // → 200 (demande de l'admin du 2026-12-01, vidéothèque).
    expect(outils.length).toBeLessThanOrEqual(200);
  });
  it("aucune action interdite au MCP (dans les imports des modules)", () => {
    for (const { f, s } of sources) {
      const imports = [...s.matchAll(/import\s*(?:type\s*)?\{([^}]+)\}\s*from\s*"([^"]+)"/g)].map((m) => ({ noms: m[1].split(",").map((x) => x.trim().split(/\s+as\s+/)[0]), de: m[2] }));
      for (const x of INTERDITES) {
        const touche = imports.some((i) => i.de.includes(x) || i.noms.includes(x));
        expect(touche, `${f} importe ${x}`).toBe(false);
      }
    }
  });
  it("isolation : les modules ne lisent qu'à travers l'entreprise du jeton (prismaOrg), jamais tout le monde", () => {
    const INTERDITS: [RegExp, string][] = [
      [/from "@\/lib\/prisma"/, "client Prisma non filtré"],
      [/prismaPlateforme/, "client de la plateforme (toutes les entreprises)"],
      [/sqlOrg\(/, "SQL brut"],
      [/\$queryRaw|\$executeRaw/, "SQL brut"],
      [/avecOrganisation\(/, "changement d'entreprise"],
      [/ORG_OPERATEUR_ID/, "entreprise codée en dur"],
      [/organizationId:\s*(str|strOu)?\(?a\./, "entreprise tirée des arguments"],
    ];
    for (const { f, s } of sources) for (const [re, pourquoi] of INTERDITS) expect(re.test(s), `${f} : ${pourquoi} (${re})`).toBe(false);
  });
  it("chaque entrée est gardée par la fonction du forfait de son module (sauf image de marque et fiche de l'entreprise, sans fonction)", async () => {
    const SANS_FONCTION = /^(marque|entreprise)\./; // réglages toujours offerts à l'administrateur
    for (const { f, s } of sources) {
      const mod = s.match(/module: "([^"]+)"/)?.[1] ?? "";
      for (const m of s.matchAll(/^\s+nom: "([^"]+)",$/gm)) {
        if (SANS_FONCTION.test(m[1])) continue;
        expect((await fonctionsDeLAction({ module: mod, nom: m[1] })).length, `${f} ${m[1]} : aucune fonction du forfait (ajouter la page du module dans PAGE_DU_MODULE, executer.ts)`).toBeGreaterThan(0);
      }
    }
  });
  it("le TERMINAL du serveur n'est jamais pilotable par le MCP (décision de l'admin, 2026-11-21)", () => {
    // Ni module du pont, ni outil MCP, ni serveur MCP ne doivent mener au terminal (page, routes /api/terminal, terminal-bridge).
    for (const { f, s } of sources) expect(/terminal/i.test(s), `${f} mentionne le terminal`).toBe(false);
    const RACINE = path.resolve(__dirname, "..");
    for (const f of readdirSync(RACINE).filter((x) => x.endsWith(".ts") && !x.endsWith(".test.ts"))) {
      const s = readFileSync(path.join(RACINE, f), "utf8");
      expect(/api\/terminal|terminal-bridge|\/terminal\/|from "[^"]*terminal[^"]*"|fetch\([^)]*terminal/i.test(s), `${f} mène au terminal`).toBe(false);
    }
  });
  it("chaque module est dans catalogue.ts", () => {
    const cat = readFileSync(path.resolve(__dirname, "catalogue.ts"), "utf8");
    for (const { f } of sources) expect(cat, f).toContain(`./modules/${f.replace(/\.ts$/, "")}"`);
  });
});
