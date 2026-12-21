import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

/**
 * L1-05 — l'objet employé complet (User, avec l'empreinte du mot de passe) ne doit jamais partir vers le navigateur.
 * Garde-fou de sources :
 *  1. aucune page (`app/**\/page.tsx`) n'inclut une relation vers User en entier (`user: true`, `assignedTo: true`…) :
 *     toujours `{ select: { id: true, name: true } }` ;
 *  2. aucune lecture `*.user.findMany/findFirst/findUnique(` sans `select`, hors des fichiers qui ont besoin de l'empreinte.
 */
const SRC = path.resolve(__dirname, "../..");
const SCHEMA = path.resolve(SRC, "../prisma/schema.prisma");

/** Pages qui incluent encore la relation entière mais TRANSFORMENT les données côté serveur avant tout composant client
 *  (vérifiées le 2026-12-16, plan meilleure-version L1-05). Toute nouvelle page doit utiliser un select. */
const PAGES_TRANSFORMEES = new Set([
  "app/(app)/equipe/page.tsx", // employees mappés champ par champ
  "app/(app)/equipe/employes/[id]/page.tsx", // employee={{…}} sans pinHash ni empreinte
  "app/(app)/contacts/page.tsx", // board mappé
]);

/** Fichiers qui lisent l'empreinte du mot de passe (connexion, membres, console, OAuth, activation du portail). */
const LECTURES_PERMISES = new Set(["auth.ts", "lib/organisation/membres.ts", "lib/console/garde.ts", "lib/mcp/oauth.ts", "lib/portail/activation.ts"]);

function fichiers(dossier: string, garder: (f: string) => boolean): string[] {
  const out: string[] = [];
  for (const n of readdirSync(dossier)) {
    if (n === "node_modules") continue;
    const p = path.join(dossier, n);
    if (statSync(p).isDirectory()) out.push(...fichiers(p, garder));
    else if (garder(p)) out.push(p);
  }
  return out;
}

const relatif = (f: string) => path.relative(SRC, f).split(path.sep).join("/");
const ligne = (code: string, i: number) => code.slice(0, i).split("\n").length;

/** Noms des champs de relation vers User, tirés du schéma (user, assignedTo, responsable, uploadedBy, creePar…). */
function relationsVersUser(): string[] {
  const schema = readFileSync(SCHEMA, "utf8");
  return [...new Set([...schema.matchAll(/^\s+(\w+)\s+User\??\s+@relation/gm)].map((m) => m[1]))];
}

describe("L1-05 — aucun objet employé complet vers le navigateur", () => {
  it("la liste des relations vers User est lue du schéma", () => {
    const noms = relationsVersUser();
    for (const n of ["user", "assignedTo", "responsable", "uploadedBy", "createdBy", "creePar"]) expect(noms).toContain(n);
  });

  it("aucune page n'inclut une relation vers User en entier", () => {
    const motif = new RegExp(`\\b(${relationsVersUser().join("|")})\\s*:\\s*true\\b`, "g");
    const fautes: string[] = [];
    for (const f of fichiers(path.join(SRC, "app"), (p) => path.basename(p) === "page.tsx")) {
      const nom = relatif(f);
      if (PAGES_TRANSFORMEES.has(nom)) continue;
      const code = readFileSync(f, "utf8");
      for (const m of code.matchAll(motif)) fautes.push(`${nom}:${ligne(code, m.index ?? 0)} ${m[0]}`);
    }
    expect(fautes, "Utiliser { select: { id: true, name: true } } pour les employés").toEqual([]);
  });

  it("aucune lecture de User sans select hors des fichiers permis", () => {
    const fautes: string[] = [];
    const appel = /\.user\.(findMany|findFirst|findUnique|findFirstOrThrow|findUniqueOrThrow)\(/g;
    for (const f of fichiers(SRC, (p) => /\.tsx?$/.test(p) && !/\.test\.tsx?$/.test(p))) {
      const nom = relatif(f);
      if (LECTURES_PERMISES.has(nom)) continue;
      const code = readFileSync(f, "utf8");
      for (const m of code.matchAll(appel)) {
        // Argument de l'appel : jusqu'à la parenthèse fermante correspondante.
        let i = (m.index ?? 0) + m[0].length;
        let prof = 1;
        const debut = i;
        while (prof > 0 && i < code.length) {
          if (code[i] === "(") prof++;
          else if (code[i] === ")") prof--;
          i++;
        }
        if (!/\bselect\s*:/.test(code.slice(debut, i))) fautes.push(`${nom}:${ligne(code, m.index ?? 0)}`);
      }
    }
    expect(fautes, "Lire User avec un select explicite (jamais passwordHash vers un composant)").toEqual([]);
  });
});
