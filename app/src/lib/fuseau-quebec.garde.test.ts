/**
 * Garde-fou du jour de Québec (L2B-14, L2B-15) : le conteneur tourne en UTC. Dans la comptabilité, la paie et le pointage,
 * « aujourd'hui », « ce mois », « cette année » se lisent en heure de Québec (lib/fuseau-quebec.ts : aujourdhuiQuebec,
 * partiesQuebec, jourComptable, debutJourQuebec), jamais par les getters locaux du serveur.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const SRC = path.resolve(__dirname, "..");

function fichiers(cible: string): string[] {
  const abs = path.join(SRC, cible);
  if (!existsSync(abs)) return [];
  if (!statSync(abs).isDirectory()) return [cible];
  return readdirSync(abs).flatMap((n) => {
    const p = path.join(abs, n);
    if (statSync(p).isDirectory()) return fichiers(path.relative(SRC, p));
    return /\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n) ? [path.relative(SRC, p)] : [];
  });
}

const CIBLES = [
  "app/(app)/comptabilite", "app/(app)/scanner", "app/(app)/pointage", "app/(app)/equipe",
  "lib/accounting", "lib/banque", "lib/kpi.ts", "lib/timeclock.ts", "app/api/export",
];

const INTERDITS: { motif: RegExp; pourquoi: string }[] = [
  { motif: /new Date\(\)\.toISOString\(\)\.slice\(0,\s*10\)/, pourquoi: "jour UTC : utiliser aujourdhuiQuebec()" },
  { motif: /\.setHours\(/, pourquoi: "heure du serveur (UTC) : utiliser debutJourQuebec / instantQuebec" },
  { motif: /(new Date\(\)|\bnow|\bmaintenant)\.getFullYear\(\)/, pourquoi: "année UTC : utiliser partiesQuebec(...).annee" },
];

describe("garde-fou : jour de Québec en comptabilité, paie et pointage", () => {
  const liste = CIBLES.flatMap(fichiers);
  it("trouve les fichiers à surveiller", () => {
    expect(liste.length).toBeGreaterThan(20);
  });
  it("aucun « aujourd'hui / année » lu en UTC", () => {
    const fautes: string[] = [];
    for (const f of liste) {
      const lignes = readFileSync(path.join(SRC, f), "utf8").split("\n");
      lignes.forEach((l, i) => {
        for (const { motif, pourquoi } of INTERDITS) if (motif.test(l)) fautes.push(`${f}:${i + 1} — ${pourquoi}`);
      });
    }
    expect(fautes).toEqual([]);
  });
});
