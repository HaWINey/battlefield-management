/**
 * Codemod P6 : « export async function f(args): Promise<R> { const user = await requireRole(...); … } »
 *   → « export const f = action({ nom, roles }, async (user, args): Promise<R> => { … }); »
 * Analyse par l'AST TypeScript. Ne convertit QUE si : export async function, 1re instruction = contrôle
 * d'accès (requireRole/requireFinance/requireUser), type de retour Promise<…> de forme { ok }.
 *   node scripts/codemod-actions.cjs [--ecrire] <fichiers…>
 */
const ts = require("typescript");
const fs = require("fs");
const path = require("path");

const ecrire = process.argv.includes("--ecrire");
const fichiers = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const FORME_OK = /ActionResult|ResultatAction|Resultat\b|\{\s*ok\s*:|Result\b/;

function domaine(fichier) {
  const rel = fichier.replace(/^.*src\//, "").replace(/\.ts$/, "");
  return rel.replace(/^app\/\((app|auth)\)\//, "").replace(/^app\//, "").replace(/\/actions$/, "").replace(/-actions$/, "").replace(/^lib\/actions\//, "").replace(/\//g, ".");
}

let total = 0;
for (const fichier of fichiers) {
  const src = fs.readFileSync(fichier, "utf8");
  const sf = ts.createSourceFile(fichier, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const edits = [];
  const ignores = [];
  for (const st of sf.statements) {
    if (!ts.isFunctionDeclaration(st) || !st.body || !st.name) continue;
    const mods = ts.getModifiers(st) ?? [];
    const exporte = mods.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    const async = mods.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword);
    if (!exporte || !async) continue;
    const nom = st.name.text;
    const ret = st.type ? st.type.getText(sf) : "";
    if (!/^Promise</.test(ret) || !FORME_OK.test(ret)) { ignores.push(`${nom} (retour : ${ret || "implicite"})`); continue; }
    if (st.typeParameters) { ignores.push(`${nom} (générique)`); continue; }
    const premier = st.body.statements[0];
    if (!premier) { ignores.push(`${nom} (vide)`); continue; }
    // const X = await requireRole(...) | await requireRole(...)
    let varUser = null, appel = null;
    if (ts.isVariableStatement(premier) && premier.declarationList.declarations.length === 1) {
      const d = premier.declarationList.declarations[0];
      if (ts.isIdentifier(d.name) && d.initializer && ts.isAwaitExpression(d.initializer) && ts.isCallExpression(d.initializer.expression)) {
        varUser = d.name.text; appel = d.initializer.expression;
      }
    } else if (ts.isExpressionStatement(premier) && ts.isAwaitExpression(premier.expression) && ts.isCallExpression(premier.expression.expression)) {
      appel = premier.expression.expression;
    }
    if (!appel || !ts.isIdentifier(appel.expression)) { ignores.push(`${nom} (1re instruction ≠ contrôle d'accès)`); continue; }
    const fn = appel.expression.text;
    let roles;
    if (fn === "requireRole") roles = "[" + appel.arguments.map((a) => a.getText(sf)).join(", ") + "]";
    else if (fn === "requireFinance") roles = '"finance"';
    else if (fn === "requireUser") roles = '"connecte"';
    else { ignores.push(`${nom} (contrôle ${fn})`); continue; }
    if (fn === "requireRole" && appel.arguments.some((a) => !ts.isStringLiteral(a))) { ignores.push(`${nom} (rôles non littéraux)`); continue; }

    const params = st.parameters.map((p) => p.getText(sf)).join(", ");
    const userParam = varUser ?? "_user";
    const entete = `export const ${nom} = action({ nom: "${domaine(fichier)}.${nom}", roles: ${roles} }, async (${userParam}${params ? ", " + params : ""}): ${ret} => {`;
    // remplace de « export » jusqu'à la fin de la 1re instruction (inclus le saut de ligne qui suit)
    const debut = st.getStart(sf);
    const finPremier = premier.getEnd();
    const finCorps = st.body.getEnd(); // position après « } »
    // commentaire JSDoc conservé : getStart() exclut les commentaires de tête
    edits.push({ debut, fin: finPremier, texte: entete });
    edits.push({ debut: finCorps - 1, fin: finCorps, texte: "});" });
    total++;
    console.log(`  ✓ ${path.basename(path.dirname(fichier))}/${path.basename(fichier)} ${nom} → roles ${roles}`);
  }
  for (const i of ignores) console.log(`  · laissé : ${path.basename(path.dirname(fichier))}/${path.basename(fichier)} ${i}`);
  if (ecrire && edits.length) {
    let s = src;
    for (const e of edits.sort((a, b) => b.debut - a.debut)) s = s.slice(0, e.debut) + e.texte + s.slice(e.fin);
    if (!s.includes('from "@/server/action"')) {
      // import après la directive "use server"
      s = s.replace(/^(\s*["']use server["'];?\s*\n)/, `$1import { action } from "@/server/action";\n`);
    }
    fs.writeFileSync(fichier, s);
  }
}
console.log(`${ecrire ? "Converties" : "À convertir"} : ${total}`);
