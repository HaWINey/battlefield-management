/**
 * L1-01 — TEST D'INVENTAIRE des envois (lit les SOURCES, aucune exécution).
 *
 * Il échoue si :
 *  - un appel à sendText / startChat / sendEmail / sendSms (orchestrator) ne passe pas de catégorie LITTÉRALE
 *    (`categorie: "CLIENT_RELATION"` dans l'appel, ou dans la constante / la fonction du même fichier qu'il passe) ;
 *  - la catégorie INTERNE (exemptée de tout) est employée hors de la liste blanche (annexe A du plan lot-01) ;
 *  - Twilio (envoyerSmsTwilio) est appelé ailleurs que dans lib/sms.ts (la garde serait contournée).
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const SRC = path.resolve(__dirname, "../..");

function fichiers(dossier = ""): string[] {
  const abs = path.join(SRC, dossier);
  return readdirSync(abs).flatMap((n) => {
    if (n === "node_modules") return [];
    const rel = path.join(dossier, n);
    if (statSync(path.join(SRC, rel)).isDirectory()) return fichiers(rel);
    return /\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n) ? [rel.split(path.sep).join("/")] : [];
  });
}

const CATEGORIES = ["CLIENT_RELATION", "CLIENT_TRANSACTION", "PARTENAIRE", "INTERNE", "CONFIRMATION_DESABONNEMENT"];

/** Relais qui transmettent la catégorie de LEUR appelant (eux-mêmes vérifiés ici) : fichier → expressions permises. */
const RELAIS: Record<string, string[]> = {
  "lib/sms.ts": ["envoi"], // startChat → sendText
  "lib/orchestrator.ts": ["ctx"], // sendSms → sendText / startChat
};

/** Annexe A : seuls fichiers autorisés à envoyer en INTERNE (L'admin, employés, alertes, tests). */
const LISTE_BLANCHE_INTERNE = [
  "lib/notify-admin.ts",
  "lib/flotte/accident.ts",
  "lib/flotte/rappel-inspection.ts",
  "lib/projects/programme.ts",
  "lib/chat/courriel.ts",
  "app/(app)/admin/gmail/actions.ts",
  "app/(app)/campagnes/actions.ts",
  "lib/infolettre/preparer.ts",
  "lib/infolettre/etat.ts",
  "app/partenaire/actions.ts",
  "lib/partenaires/resume-matin.ts",
  "lib/partenaires/reponses.ts",
];

const LITTERALE = /categorie:\s*"([A-Z_]+)"/g;

/** Texte des arguments d'un appel (parenthèses, accolades et crochets équilibrés). */
function argumentsDe(src: string, debut: number): string {
  let i = debut;
  let prof = 1;
  while (i < src.length && prof > 0) {
    const c = src[i];
    if (c === "(" || c === "{" || c === "[") prof++;
    else if (c === ")" || c === "}" || c === "]") prof--;
    i++;
  }
  return src.slice(debut, i - 1);
}

/** Expression passée comme catégorie quand elle n'est pas littérale : `envoi: x`, `envoi: f(…)`, `{ envoi }`, ou dernier argument. */
function expressionEnvoi(args: string): string | null {
  const champ = args.match(/\benvoi:\s*([A-Za-z_$][\w$]*)/);
  if (champ) return champ[1];
  if (/[{,]\s*envoi\s*[,}]/.test(args) || /[{,]\s*envoi\s*$/.test(args)) return "envoi";
  const dernier = args.match(/,\s*([A-Za-z_$][\w$]*)\s*$/);
  return dernier ? dernier[1] : null;
}

/**
 * Catégories littérales de la constante (`const x = { categorie: "…" }`) ou de la fonction `x` du même fichier ;
 * une constante qui vaut l'appel d'une fonction du fichier (`const envoi = contexte(…)`) renvoie à cette fonction.
 */
function categoriesDe(src: string, nom: string, profondeur = 0): string[] {
  const def =
    src.match(new RegExp(`(?:const|let)\\s+${nom}\\b[^=]*=\\s*([\\s\\S]{0,400})`)) ??
    src.match(new RegExp(`function\\s+${nom}\\b([\\s\\S]{0,500})`));
  if (!def) return [];
  // Seulement jusqu'à la fin de l'instruction (point-virgule de fin de ligne).
  const corps = def[1].split(/;\s*\n/)[0];
  const litterales = [...corps.matchAll(LITTERALE)].map((m) => m[1]);
  if (litterales.length || profondeur > 0) return litterales;
  const appel = corps.match(/^\s*([A-Za-z_$][\w$]*)\(/);
  return appel ? categoriesDe(src, appel[1], 1) : [];
}

interface Appel {
  ou: string;
  fonction: string;
  categories: string[];
  relais: boolean;
}

function inventaire(): Appel[] {
  const appels: Appel[] = [];
  const re = /\b(sendText|startChat|sendEmail|sendSms)\(/g;
  for (const f of fichiers()) {
    const src = readFileSync(path.join(SRC, f), "utf8");
    for (const m of src.matchAll(re)) {
      const i = m.index ?? 0;
      if (/function\s+$/.test(src.slice(Math.max(0, i - 20), i))) continue; // définition
      const debutLigne = src.lastIndexOf("\n", i) + 1;
      if (/^\s*(\*|\/\/)/.test(src.slice(debutLigne, i))) continue; // commentaire
      const args = argumentsDe(src, i + m[0].length);
      const ligne = src.slice(0, i).split("\n").length;
      let categories = [...args.matchAll(LITTERALE)].map((x) => x[1]);
      let relais = false;
      if (!categories.length) {
        const expr = expressionEnvoi(args);
        if (expr && RELAIS[f]?.includes(expr)) relais = true;
        else if (expr) categories = categoriesDe(src, expr);
      }
      appels.push({ ou: `${f}:${ligne}`, fonction: m[1], categories, relais });
    }
  }
  return appels;
}

describe("inventaire des envois (garde L1-01)", () => {
  const appels = inventaire();

  it("l'inventaire trouve bien les appels (garde-fou du test lui-même)", () => {
    expect(appels.length).toBeGreaterThan(60);
  });

  it("chaque appel passe une catégorie littérale connue", () => {
    const sansCategorie = appels.filter((a) => !a.relais && a.categories.length === 0).map((a) => `${a.ou} ${a.fonction}`);
    expect(sansCategorie, "appels sans catégorie littérale (voir lib/envoi/garde.ts#CategorieEnvoi)").toEqual([]);
    const inconnues = appels.flatMap((a) => a.categories.filter((c) => !CATEGORIES.includes(c)).map((c) => `${a.ou} ${c}`));
    expect(inconnues).toEqual([]);
  });

  it("INTERNE seulement dans la liste blanche (annexe A)", () => {
    const hors = fichiers()
      .filter((f) => !f.startsWith("lib/envoi/") && !LISTE_BLANCHE_INTERNE.includes(f))
      .filter((f) => /categorie:\s*"INTERNE"/.test(readFileSync(path.join(SRC, f), "utf8")));
    expect(hors, "INTERNE est exempté de tout : l'ajouter à la liste blanche demande une décision").toEqual([]);
  });

  it("CONFIRMATION_DESABONNEMENT seulement pour l'adieu de l'orchestrateur", () => {
    const hors = fichiers()
      .filter((f) => !f.startsWith("lib/envoi/") && f !== "lib/orchestrator.ts")
      .filter((f) => /categorie:\s*"CONFIRMATION_DESABONNEMENT"/.test(readFileSync(path.join(SRC, f), "utf8")));
    expect(hors).toEqual([]);
  });

  it("Twilio n'est appelé que par lib/sms.ts (aucun texto hors garde)", () => {
    const hors = fichiers()
      .filter((f) => f !== "lib/sms.ts" && f !== "lib/twilio.ts")
      .filter((f) => /\benvoyerSmsTwilio\s*\(/.test(readFileSync(path.join(SRC, f), "utf8")));
    expect(hors).toEqual([]);
  });
});
