// Contrôle du code COMPILÉ (après next build) — bloquant dans le Dockerfile.
// Dans un fichier "use server", Next enregistre comme action TOUTE fonction écrite au premier niveau,
// y compris le 2e argument d'action({ nom, roles }, …). Ce 2e argument doit donc être une FABRIQUE sans
// paramètre qui ne fait que renvoyer la vraie fonction : l'appeler de l'extérieur n'exécute rien
// (une fonction ne peut pas être renvoyée au navigateur). Forme compilée exigée :
//   {nom:"…",roles:…},(0,x.j)("<id>",F) … async function F(){return async(…)=>{…}}
// Échoue si une fonction enregistrée à cet endroit prend des paramètres ou fait autre chose
// (= la faille du 2026-11-10 : fonction intérieure appelable sans contrôle de rôle).
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const racine = path.resolve(process.argv[2] ?? ".next/server");
const fichiers = [];
(function parcourir(d) {
  for (const n of readdirSync(d)) {
    const p = path.join(d, n);
    if (statSync(p).isDirectory()) parcourir(p);
    else if (n.endsWith(".js")) fichiers.push(p);
  }
})(racine);

const motif = /\{nom:"([^"]+)",roles:(?:"[^"]*"|\[[^\]]*\])\},([\s\S]{0,80})/g;
const enregistre = /^\(0,[\w$]+\.[\w$]+\)\("[0-9a-f]+",([\w$]+)\)/;
const vus = new Set();
const fautes = new Set();
for (const f of fichiers) {
  const code = readFileSync(f, "utf8");
  for (const m of code.matchAll(motif)) {
    vus.add(m[1]);
    if (m[2].startsWith("()=>")) continue; // fabrique non enregistrée
    const r = m[2].match(enregistre);
    const nomFn = r?.[1].replace(/\$/g, "\\$");
    if (!r || !new RegExp(`async function ${nomFn}\\(\\)\\{return( async|\\(?async)`).test(code)) {
      fautes.add(`${m[1]} → ${m[2].slice(0, 50)}`);
    }
  }
}
if (vus.size < 150) {
  console.error(`✗ contrôle des actions : seulement ${vus.size} actions reconnues dans le code compilé (forme changée ?)`);
  process.exit(1);
}
if (fautes.size) {
  console.error(`✗ ${fautes.size} fonction(s) intérieure(s) d'action() enregistrée(s) comme action serveur :\n  ` + [...fautes].join("\n  "));
  process.exit(1);
}
console.log(`✓ contrôle des actions : ${vus.size} actions, aucune fonction intérieure enregistrée`);
