import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/** Plan 20 : tout ce qui touche la banque de Exemple passe par le verrou « Alex Admin seulement ». */
const SRC = path.join(__dirname, "..", "..");

function fichiers(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? fichiers(p) : /\.(ts|tsx)$/.test(f) && !/\.test\./.test(f) ? [p] : [];
  });
}

describe("finances privées : couverture", () => {
  it("chaque action MCP bancaire ou du poste local est marquée banquePrivee", () => {
    // Lecture statique (importer le catalogue chargerait Next) : chaque entrée « nom: "…" » jusqu'à la suivante.
    const dir = path.join(SRC, "lib/mcp/pont/modules");
    let n = 0;
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".ts"))) {
      const blocs = readFileSync(path.join(dir, f), "utf8").split(/\n\s*nom: "/).slice(1);
      for (const b of blocs) {
        const nom = b.slice(0, b.indexOf('"'));
        if (!/bank|reconcil|rapprochement|compta_chrome|employeur_d|revenu_quebec|transactionsauto|importertransactions|rapproch|transaction/i.test(nom)) continue;
        // Billets de pesée (L9-09) : un lien billet ↔ facture fournisseur du projet, aucune donnée bancaire.
        if (/^projets\.billets/.test(nom)) continue;
        n++;
        expect(/banquePrivee: true/.test(b), nom).toBe(true);
      }
    }
    expect(n).toBeGreaterThanOrEqual(12);
  });

  it("chaque fichier qui lit bankAccount / bankTransaction appelle le verrou", () => {
    const permis = new Set([
      path.join(SRC, "lib/accounting/bank.ts"), // appelée seulement par des entrées déjà gardées
      path.join(SRC, "lib/compta-chrome/import.ts"), // cœur sans auth : action interactive (verrou) + tâche système opératrice
      path.join(SRC, "lib/banque/rapprochement.ts"), // cœur du rapprochement : appelé par des actions gardées et par l'import
      path.join(SRC, "lib/banque/classement.ts"), // classement en masse : appelé seulement par classement-actions.ts (gardé)
      path.join(SRC, "lib/banque/virements-clients.ts"), // cœur des virements clients : actions gardées + tâche système
      path.join(SRC, "lib/banque/paye-projet.ts"), // totaux d'un projet seulement (versements confirmés), aucune transaction
    ]);
    for (const f of fichiers(SRC)) {
      if (permis.has(f)) continue;
      const t = readFileSync(f, "utf8");
      if (!/\.(bankAccount|bankTransaction)\./.test(t)) continue;
      // Widgets : la garde est `ctx.peutBanque`, posé par lib/widgets/charger.ts depuis accesBanqueCourant() (vérifié plus bas).
      const gardee = /exigerAccesBanque|accesBanqueCourant|banquePrivee|peutVoirBanqueDe/.test(t) || (f.includes(path.join("lib", "widgets", "catalogue")) && /ctx\.peutBanque/.test(t));
      // Les pages sous /comptabilite/banque sont gardées par leur layout.
      const sousBanque = f.includes(path.join("comptabilite", "banque"));
      expect(gardee || sousBanque, path.relative(SRC, f)).toBe(true);
    }
  });

  it("widgets : peutBanque vient du verrou (session) et vaut toujours faux par un lien d'écran d'accueil", () => {
    expect(readFileSync(path.join(SRC, "lib/widgets/charger.ts"), "utf8")).toMatch(/accesBanqueCourant\(\)/);
    expect(readFileSync(path.join(SRC, "lib/widgets/charger-jeton.ts"), "utf8")).toMatch(/peutBanque: false/);
  });
  it("le layout de la banque et celui des connexions posent le verrou", () => {
    const b = readFileSync(path.join(SRC, "app/(app)/comptabilite/banque/layout.tsx"), "utf8");
    const c = readFileSync(path.join(SRC, "app/(app)/comptabilite/connexions/layout.tsx"), "utf8");
    expect(b).toMatch(/accesBanqueCourant/);
    expect(c).toMatch(/responsableCourant/);
  });
});
