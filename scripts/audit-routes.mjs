#!/usr/bin/env node
/**
 * Audit statique des points d'entrée du CRM (lecture seule, sans dépendance).
 *
 *   node scripts/audit-routes.mjs app/src > sortie.md
 *
 * Parcourt :
 *  - app/**\/route.ts            (routes API) ;
 *  - app/**\/page.tsx publiques  (hors groupe (app) = pages sans session CRM) ;
 *  - tous les fichiers "use server" (actions serveur).
 *
 * Pour chaque fichier : méthodes / actions exportées, mécanisme d'auth DÉTECTÉ (heuristique sur les
 * helpers réels du code), limite de débit / quota, indices de coût (directs, puis indirects via les
 * imports @/lib/… résolus sur 2 niveaux, marqués « ~ »).
 * C'est un repérage : un « aucun » ou un « ? » doit être relu à la main.
 */
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative, dirname, resolve } from "node:path";

const racine = resolve(process.argv[2] ?? "app/src");
if (!existsSync(join(racine, "app"))) {
  console.error(`Usage : node scripts/audit-routes.mjs <dossier src> (introuvable : ${racine}/app)`);
  process.exit(1);
}

function parcourir(dir, out = []) {
  for (const nom of readdirSync(dir)) {
    if (nom === "node_modules" || nom.startsWith(".next")) continue;
    const p = join(dir, nom);
    const s = statSync(p);
    if (s.isDirectory()) parcourir(p, out);
    else out.push(p);
  }
  return out;
}

const tous = parcourir(racine).filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f));
const lire = (f) => readFileSync(f, "utf8");
const rel = (f) => relative(racine, f);

// ---------- Détecteurs d'auth (helpers réels du code) ----------
const AUTH = [
  ["session", /\brequireUser\s*\(|\bcurrentUser\s*\(|\bawait auth\s*\(\s*\)|\bauthBrut\s*\(|\bmoiActif\s*\(/],
  ["requireRole", /\brequireRole\s*\(|\brequireFinance\s*\(|\brequireComptabilite\s*\(/],
  ["rôle vérifié", /role\s*!==\s*"SUPERADMIN"|\.includes\(\s*(?:session\.user\.)?role\b|\.includes\(session\.user\.role|ROLES_AUTORISES\.includes|\bcan\s*\(\s*user|user\.role\s*!==/],
  ["SUPERADMIN (pont)", /\brelayerVersPont\s*\(/],
  ["worker-secret", /\bappelInterneValide\s*\(|x-worker-secret|x-intake-secret/],
  ["secret", /\bsecretValide\s*\(|\bsecretsEgaux\s*\(/],
  ["HMAC devis/facture", /\bverifyQuoteToken\s*\(|\bverifyInvoiceToken\s*\(/],
  ["HMAC infolettre", /from "@\/lib\/infolettre\/liens"[\s\S]*?\bverifier\s*\(|\bverifier\s*\(\s*`/],
  ["HMAC partenaire", /\bverifierPartenaire\s*\(|\bverifierLienReferer\s*\(|\bverifierLienConsentement\s*\(|\bverifierSignatureEntente\s*\(|\bverifierSignatureEnvoi\s*\(/],
  ["HMAC sous-traitant", /\bverifierSousTraitant\s*\(/],
  ["HMAC fournisseur", /\bverifierDemande\s*\(/],
  ["HMAC rdv", /\blienRdvValide\s*\(/],
  ["HMAC (autre)", /createHmac\s*\(/],
  ["jeton partage", /\bresoudrePartage\s*\(/],
  ["jeton activation", /\bcompteDuJeton\s*\(|\bactiverCompte\s*\(/],
  ["jeton calendrier", /calendarToken|icsToken|token\s*!==|jetonCalendrier/i],
  ["garde portail", /\bexigerPortail(Api)?\s*\(|\betatPortail\s*\(/],
  ["OAuth/Bearer MCP", /\butilisateurDuJeton\s*\(|\bechangerJeton\s*\(|\binscrireClient\s*\(/],
  ["état OAuth", /\betatOAuthValide\s*\(/],
  ["sig. Twilio", /\bsignatureTwilioValide\s*\(/],
  ["sig. Meta", /x-hub-signature|hub\.verify_token|META_APP_SECRET/],
  ["Turnstile", /\bturnstileValide\s*\(/],
  ["NextAuth", /handlers\s*}?\s*from "@\/auth"|export const \{ GET, POST \}/],
];

// ---------- Limites / quotas ----------
const LIMITES = [
  ["verifierLimite", /\bverifierLimite\s*\(/],
  ["quota IA/jour", /\breserverAppelIa\s*\(/],
  ["quota Places/mois", /\breserverAppelPlaces\s*\(/],
  ["budget rendus", /\bverifierBudgetRendu\s*\(/],
  ["budget visualiseur", /visualiseurDepense|budgetJourUsd|\bcreerRendu\s*\(/],
  ["plafond carte", /carte:appels/],
  ["piège à robots", /honeypot|piège à robots|b\.entreprise/],
];

// ---------- Indices de coût ----------
const COUTS = [
  ["IA", /@\/lib\/llm\b|appelOpenRouterChat|getLlm\s*\(|getAnalystLlm|openrouter\.ai|@\/lib\/openrouter-images|@\/lib\/rendu-execution|@\/lib\/receipt-ai|@\/lib\/lead-scan-ai|@\/lib\/soumission-ai|appelerModeleVision|@\/lib\/analyst|@\/lib\/marketing-ai|@\/lib\/lead-ai|@\/lib\/campagne-ai|@\/lib\/doc-classify|@\/lib\/orchestrator/],
  ["Replicate", /@\/lib\/replicate|api\.replicate\.com/],
  ["Google Maps/Places", /maps\.googleapis\.com|places\.googleapis\.com|reserverAppelPlaces|GOOGLE_MAPS|GOOGLE_PLACES/],
  ["SMS", /envoyerSmsTwilio|@\/lib\/sms\b|startChat\s*\(|texterAdmin\s*\(|sendSms/],
  ["courriel", /@\/lib\/gmail\b|sendEmail\s*\(|buildMimeMessage|envoyerCourriel/],
  ["écriture fichier", /writeFile|createWriteStream|ensureUploadDir|\.toFile\s*\(|appendFile|fs\.rename|\brename\s*\(/],
  ["scraping", /@\/lib\/scrapers|puppeteer|playwright|cheerio|scrape/i],
  ["PDF", /renderToBuffer|@react-pdf|getQuotePdfBuffer|getInvoicePdfBuffer/],
];

// Résolution des imports @/… pour les coûts indirects.
function resoudreImport(spec, depuis) {
  let base;
  if (spec.startsWith("@/")) base = join(racine, spec.slice(2));
  else if (spec.startsWith(".")) base = resolve(dirname(depuis), spec);
  else return null;
  for (const c of [base + ".ts", base + ".tsx", join(base, "index.ts"), join(base, "index.tsx")]) if (existsSync(c)) return c;
  return null;
}
const importsDe = (src, f) =>
  [...src.matchAll(/from\s+"([^"]+)"/g)].map((m) => resoudreImport(m[1], f)).filter(Boolean);

const cacheCouts = new Map();
function coutsDirects(f) {
  if (cacheCouts.has(f)) return cacheCouts.get(f);
  const src = lire(f);
  const r = COUTS.filter(([, re]) => re.test(src)).map(([n]) => n);
  cacheCouts.set(f, r);
  return r;
}
function coutsIndirects(f, profondeur = 2) {
  const vus = new Set([f]);
  let front = [f];
  const r = new Set();
  for (let d = 0; d < profondeur; d++) {
    const suivant = [];
    for (const g of front) for (const h of importsDe(lire(g), g)) {
      if (vus.has(h)) continue;
      vus.add(h);
      suivant.push(h);
      for (const c of coutsDirects(h)) r.add(c);
    }
    front = suivant;
  }
  return r;
}
function couts(f) {
  const d = new Set(coutsDirects(f));
  const ind = [...coutsIndirects(f)].filter((c) => !d.has(c));
  return [...d, ...ind.map((c) => `~${c}`)].join(", ") || "—";
}

const detecter = (src, liste) => liste.filter(([, re]) => re.test(src)).map(([n]) => n);

// Méthodes HTTP exportées
const methodes = (src) =>
  [...new Set([...src.matchAll(/export\s+(?:async\s+)?(?:function|const)\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/g), ...src.matchAll(/export\s+(?:const\s+)?\{([^}]+)\}/g)]
    .map((m) => [m[0], m[1].replace(/\w+\s+as\s+/g, "")])
    .flatMap((m) => (m[1].includes(",") ? m[1].split(",").map((s) => s.trim()) : [m[1]]))
    .filter((m) => /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(m)))];

// ---------- Résolution des rôles ----------
// Matrice R10 lue dans lib/securite/permissions.ts (si présente) pour résoudre rolesPour("…").
const MATRICE = (() => {
  const f = join(racine, "lib/securite/permissions.ts");
  if (!existsSync(f)) return {};
  const corps = (lire(f).match(/const MATRICE[^=]*=\s*\{([\s\S]*?)\n\};/) ?? [, ""])[1];
  const m = {};
  for (const l of corps.matchAll(/"?([\w.]+)"?\s*:\s*\{([^}]*)\}/g)) {
    m[l[1]] = [...l[2].matchAll(/(\w+)\s*:\s*"(\w+)"/g)].map((x) => ({ role: x[1], niveau: x[2] }));
  }
  return m;
})();
const listeRoles = (txt) => [...txt.matchAll(/"([A-Z_]+)"/g)].map((x) => x[1]);
const avecSuper = (rs) => [...new Set(["SUPERADMIN", ...rs])].join(", ");

/** Texte de `roles:` → rôles effectifs (SUPERADMIN passe toujours, cf. requireRole). */
function resoudreRoles(expr, src) {
  expr = expr.trim();
  // « finance » = requireFinance() = rolesPour("factures") depuis T0.4 (SUPERADMIN/ADMIN/OFFICE avant).
  if (expr === '"finance"') return MATRICE.factures ? `${resoudreRoles('rolesPour("factures")', src).replace(/ \(rolesPour.*$/, "")} (finance)` : "SUPERADMIN, ADMIN, OFFICE (finance)";
  if (expr === '"connecte"') return "TOUT connecté (FIELD inclus)";
  const rp = /^rolesPour\(\s*"([\w.]+)"\s*(?:,\s*"(\w+)")?\s*\)$/.exec(expr);
  if (rp) {
    const lignes = MATRICE[rp[1]];
    if (!lignes) return `${expr} (matrice introuvable)`;
    const rs = lignes.filter((l) => (rp[2] ?? "ecrire") === "lire" || l.niveau !== "lecture").map((l) => l.role);
    return `${avecSuper(rs)} (${expr})`;
  }
  if (expr.startsWith("[")) {
    const spread = /\.\.\.(\w+)(?:\.roles)?/.exec(expr);
    if (spread) {
      const def = new RegExp(`const\\s+${spread[1]}\\s*=\\s*([^;]+);`).exec(src);
      return def ? avecSuper(listeRoles(def[1])) : `${expr} (non résolu)`;
    }
    return avecSuper(listeRoles(expr));
  }
  return `${expr} (non résolu)`;
}

/** Garde d'une fonction exportée hors action() : requireRole(…) / requireFinance / requireComptabilite. */
function gardeFonction(corps, src) {
  const rr = /\brequireRole\s*\(([^)]*)\)/.exec(corps);
  if (rr) {
    const spread = /\.\.\.(\w+)/.exec(rr[1]);
    if (spread) {
      const def = new RegExp(`const\\s+${spread[1]}\\s*=\\s*([^;]+);`).exec(src);
      if (def) return `requireRole → ${avecSuper(listeRoles(def[1]))}`;
      const rp = /rolesPour\([^)]*\)/.exec(rr[1]);
      return `requireRole(${rr[1].trim()})`;
    }
    return `requireRole → ${avecSuper(listeRoles(rr[1]))}`;
  }
  if (/\brequireFinance\s*\(/.test(corps)) return `requireFinance → ${resoudreRoles('"finance"', src)}`;
  if (/\brequireComptabilite\s*\(/.test(corps)) return `requireComptabilite → ${resoudreRoles('rolesPour("comptabilite.ecriture")', src)}`;
  const g = detecter(corps, AUTH);
  return g.length ? g.join("+") : null;
}

// Actions serveur : action({ nom, roles }) + fonctions async exportées sans action()
function actions(src) {
  const r = [];
  const reAction = /export\s+const\s+(\w+)\s*=\s*action\s*\(\s*\{([^}]*\}?[^}]*)\}\s*,/g;
  for (const m of src.matchAll(reAction)) {
    const brut = (m[2].match(/roles\s*:\s*(\[[^\]]*\]|"[^"]+"|rolesPour\([^)]*\)|\w+(?:\.roles)?)/) ?? [, "?"])[1].replace(/\s+/g, " ");
    const roles = /^\w+(\.roles)?$/.test(brut) && !/^rolesPour/.test(brut) ? resoudreRoles(`[...${brut}]`, src) : resoudreRoles(brut, src);
    r.push({ nom: m[1], ligne: src.slice(0, m.index).split("\n").length, roles: `action : ${roles}` });
  }
  const reFn = /export\s+async\s+function\s+(\w+)\s*\(/g;
  for (const m of src.matchAll(reFn)) {
    // corps jusqu'à la prochaine « export » de premier niveau
    const debut = m.index;
    const suite = src.slice(debut + 10);
    const fin = suite.search(/\nexport\s/);
    const corps = fin < 0 ? suite : suite.slice(0, fin);
    const garde = gardeFonction(corps, src);
    const prendUser = /^\s*\w+\s*\(\s*(user|u|_user)\s*:/.test(src.slice(debut + 15, debut + 120).replace(/^\w*/, ""));
    r.push({
      nom: m[1], ligne: src.slice(0, debut).split("\n").length,
      roles: garde ? `fn : ${garde}` : `fn : **AUCUNE garde détectée**${prendUser ? " (reçoit un `user` de l'appelant !)" : ""}`,
    });
  }
  return r;
}

const routes = tous.filter((f) => /[\\/]route\.ts$/.test(f)).sort();
const pagesPubliques = tous
  .filter((f) => /[\\/]page\.tsx$/.test(f) && !rel(f).startsWith("app/(app)/"))
  .sort();
const fichiersServeur = tous.filter((f) => /^\s*["']use server["']/.test(lire(f))).sort();

const cell = (s) => String(s).replace(/\|/g, "\\|");
const out = [];
out.push(`# Audit automatique des points d'entrée — ${new Date().toISOString().slice(0, 10)}`);
out.push("");
out.push("Généré par `scripts/audit-routes.mjs` (heuristique). « ~ » = coût indirect (via un import @/lib sur 2 niveaux). « aucun » = aucune garde reconnue : à relire.");
out.push("");
out.push(`## Routes API (${routes.length})`);
out.push("");
out.push("| Chemin | Méthodes | Auth détectée | Limite / quota | Coût |");
out.push("|---|---|---|---|---|");
for (const f of routes) {
  const src = lire(f);
  const chemin = "/" + rel(f).replace(/^app\//, "").replace(/\/route\.ts$/, "").replace(/\([^)]+\)\//g, "");
  const auth = detecter(src, AUTH);
  const lim = detecter(src, LIMITES);
  out.push(`| \`${cell(chemin)}\` | ${methodes(src).join(", ") || "?"} | ${auth.join(", ") || "**aucun**"} | ${lim.join(", ") || "—"} | ${cell(couts(f))} |`);
}
out.push("");
out.push(`## Pages hors groupe (app) (${pagesPubliques.length})`);
out.push("");
out.push("| Page | Auth détectée | Limite / quota | Coût |");
out.push("|---|---|---|---|");
for (const f of pagesPubliques) {
  const src = lire(f);
  const auth = detecter(src, AUTH);
  const lim = detecter(src, LIMITES);
  out.push(`| \`${cell(rel(f))}\` | ${auth.join(", ") || "**aucun**"} | ${lim.join(", ") || "—"} | ${cell(couts(f))} |`);
}
out.push("");
out.push(`## Fichiers "use server" (${fichiersServeur.length})`);
out.push("");
out.push("| Fichier | Action (ligne) | Rôles / garde | Limite | Coût du fichier |");
out.push("|---|---|---|---|---|");
for (const f of fichiersServeur) {
  const src = lire(f);
  const lim = detecter(src, LIMITES).join(", ") || "—";
  const c = cell(couts(f));
  const as = actions(src);
  if (!as.length) out.push(`| \`${rel(f)}\` | (aucune action exportée reconnue) | — | ${lim} | ${c} |`);
  as.forEach((a, i) => out.push(`| \`${rel(f)}\` | \`${a.nom}\` (${a.ligne}) | ${cell(a.roles)} | ${i === 0 ? lim : ""} | ${i === 0 ? c : ""} |`));
}
out.push("");
process.stdout.write(out.join("\n") + "\n");
