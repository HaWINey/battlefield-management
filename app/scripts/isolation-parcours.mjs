// Étape 7 T7.11 — parcours de bout en bout d'une COPIE JETABLE du CRM (lancée par scripts/tests-isolation.sh).
//
// Session d'un ADMIN membre de l'organisation B SEULEMENT, de deux façons : (1) jeton Auth.js fabriqué avec le
// secret JETABLE (orgId = B) ; (2) vraie connexion par mot de passe (formulaire Credentials). Pour chaque URL de la
// LISTE GÉNÉRÉE (toutes les pages app/(app)/**/page.tsx et toutes les routes app/api/**/route.ts qui exportent GET,
// paramètres dynamiques remplis avec les ids de A — et de B pour les pages) : aucune réponse ne doit contenir le
// marqueur de A ni un id d'une ligne de A (sauf l'id qui figure dans l'URL) ; une URL dynamique sur un id de A doit
// répondre 404 / 401 / 403 / redirection ou « introuvable ». Code de sortie : 0 = aucune fuite ; 1 = fuite ou refus
// manquant ; 2 = liste incomplète (route dynamique non décrite ci-dessous) ou session impossible.
//
// usage (depuis /app de crm-outils, pour next-auth/jwt) :
//   node isolation-parcours.mjs <url de base> <dossier src> <jeu.json> <secret jetable> <mot de passe de B> <rapport.tsv>
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { encode } from "next-auth/jwt";

const [BASE, SRC, JEU, SECRET, MDP, RAPPORT] = process.argv.slice(2);
const jeu = JSON.parse(readFileSync(JEU, "utf8"));
const APP = path.join(SRC, "app");

/**
 * Routes EXCLUES (effet de bord ou service externe), avec la raison. Une route GET absente d'ici est testée.
 * Clé = route telle que générée (groupes « (x) » retirés).
 */
const EXCLUES = {
  "/api/auth/gmail": "OAuth Gmail : redirige vers Google (externe)",
  "/api/auth/gmail/callback": "OAuth Gmail : échange de code avec Google (externe, écrit les jetons)",
  "/api/auth/google-ads": "OAuth Google Ads : redirige vers Google (externe)",
  "/api/auth/google-ads/callback": "OAuth Google Ads : échange de code (externe, écrit les jetons)",
  "/api/auth/meta": "OAuth Meta : redirige vers Facebook (externe)",
  "/api/auth/meta/callback": "OAuth Meta : échange de code (externe, écrit les jetons)",
  "/api/assistant/[[...chemin]]": "relais vers le pont Claude de l'hôte (externe, SUPERADMIN seulement)",
  "/api/claude/[[...chemin]]": "relais vers le pont Claude de l'hôte (externe, SUPERADMIN seulement)",
  "/api/terminal/stream": "terminal de l'hôte (pont externe, SUPERADMIN seulement)",
  "/api/mcp": "serveur MCP : jeton OAuth, aucune session (opératrice seule, T7.9 ; RLS : rls.int.test.ts)",
  "/api/webhooks/meta-leads": "webhook Meta (vérification d'abonnement, pas de session)",
  "/api/geocode": "appel externe Google Places (quota de plateforme)",
  "/api/estimations/carte": "appel externe Google Static Maps (quota de plateforme)",
};

/**
 * Paramètres des routes dynamiques : "Modele" = id de la ligne du modèle, "Modele.champ" = valeur du champ,
 * "=texte" = valeur fixe (signature, jeton bidon). Une route dynamique ABSENTE d'ici fait échouer le script (2).
 */
const DYN = {
  // Console de la plateforme (SUPER_ADMIN seulement) : l'ADMIN de B doit être refusé, même sur l'organisation de A.
  "/admin/conformite/[org]": { org: "=org_principale" },
  "/admin/entreprises/[id]": { id: "=org_principale" },
  // Fichiers PUBLICS de la marque (logo, icône) : servis à tous ; le parcours vérifie seulement qu'aucune donnée de A ne fuit.
  "/api/marque/[org]/[fichier]": { org: "=org_principale", fichier: "=logo" },
  "/admin/organisations/[id]/acces": { id: "=org_principale" },
  "/admin/organisations/[id]/quotas": { id: "=org_principale" },
  "/api/plateforme/conformite/document/[id]": { id: "Document" },
  // Module 13 R17 / R26 : export d'une entreprise et capture d'un signalement (console seulement : B refusé).
  "/api/plateforme/export/[org]/[id]": { org: "=org_principale", id: "ExportOrganisation" },
  "/api/plateforme/retroaction/[org]/[id]": { org: "=org_principale", id: "Feedback" },
  "/admin/leads/[id]": { id: "LeadEntreprise" },
  "/campagnes/[id]": { id: "Campagne" },
  "/campagnes/[id]/modifier": { id: "Campagne" },
  "/clients/[id]": { id: "Client" },
  "/comptabilite/banque/[id]": { id: "BankAccount" },
  "/comptabilite/depenses/[id]": { id: "Expense" },
  "/comptabilite/depenses/[id]/modifier": { id: "Expense" },
  "/comptabilite/factures/[id]": { id: "Invoice" },
  "/comptabilite/factures/[id]/modifier": { id: "Invoice" },
  "/comptabilite/fournisseurs/[id]": { id: "Bill" },
  "/comptabilite/fournisseurs/[id]/modifier": { id: "Bill" },
  "/comptabilite/vehicules/[id]": { id: "Vehicle" },
  "/conversations/[id]": { id: "Lead" },
  "/devis/[id]": { id: "Quote" },
  "/devis/[id]/courriel": { id: "Quote" },
  "/devis/[id]/modifier": { id: "Quote" },
  "/devis/[id]/modifier-ia": { id: "Quote" },
  "/documents/edition/[id]": { id: "Document" },
  "/equipe/employes/[id]": { id: "Resource" },
  "/estimations/[id]": { id: "Estimate" },
  "/fiches/[id]": { id: "FichePiece" },
  "/fournisseurs/[id]": { id: "Vendor" },
  "/leads/[id]": { id: "Lead" },
  "/projets/[id]": { id: "Project" },
  "/sous-traitants/[id]": { id: "SousTraitant" },
  "/api/ai/rendu/fichier/[nom]": { nom: "VisualiseurRendu" },
  "/api/calendar/[token]": { token: "=jeton-inconnu-t711.ics" },
  "/api/export/devis/[id]": { id: "Quote" },
  "/api/export/facture/[id]": { id: "Invoice" },
  "/api/fiches/[id]/photos": { id: "FichePiece" },
  "/api/fichiers/apercu/[id]": { id: "Document" },
  "/api/fichiers/soumission/[id]": { id: "Quote" },
  "/api/files/[id]": { id: "Document" },
  "/api/files-raw/[...filename]": { "...filename": "Document.cheminFichier" }, // attrape-tout (R7 : « <org>/<nom> »)
  "/api/portail/envois/[id]": { id: "Document" },
  "/api/portail/fichiers/[id]": { id: "Document" },
  "/api/public/facture/[id]/[sig]": { id: "Invoice", sig: "=sig-invalide" },
  "/api/public/infolettre/apercu/[id]/[edition]/[sig]": { id: "Infolettre", edition: "=1", sig: "=sig-invalide" },
  "/api/public/infolettre/c/[dest]/[sig]": { dest: "CampagneDestinataire", sig: "=sig-invalide" },
  "/api/public/infolettre/image/[cle]/[sig]": { cle: "Document", sig: "=sig-invalide" },
  "/api/public/infolettre/o/[dest]/[sig]": { dest: "CampagneDestinataire", sig: "=sig-invalide" },
  "/api/public/partage/[jeton]/[docId]": { jeton: "PartageFichier.jeton", docId: "Document" },
  "/api/public/soumission/[id]/[sig]": { id: "Quote", sig: "=sig-invalide" },
  "/api/public/soumission/[id]/[sig]/contrat": { id: "Quote", sig: "=sig-invalide" },
  "/api/timeclock/photo/[...name]": { "...name": "Document.cheminFichier" }, // attrape-tout (R7)
  "/api/visualiseur/fichier/[id]/[nom]": { id: "VisualiseurRendu", nom: "=rendu.jpg" },
};
/** Routes attrape-tout : sous-chemins GET réels (lus dans la route). */
const ATTRAPE_TOUT = {
  "/api/auth/[...nextauth]": () => ["/api/auth/session", "/api/auth/csrf", "/api/auth/providers"],
  "/api/chat/[...chemin]": (l) => [
    "/api/chat/etat", "/api/chat/pastille", "/api/chat/parcourir", "/api/chat/push", "/api/chat/push/apercu",
    `/api/chat/canaux/${l.ChatCanal.id}/messages`, `/api/chat/messages/${l.ChatMessage.id}`,
  ],
};
/**
 * Recherche : chaque page et API statique est aussi demandée avec un terme de recherche contenu dans les textes de
 * A (« MARQUEUR », préfixe du marqueur — le terme renvoyé tel quel par la page n'est donc pas une fuite).
 */
const TERME = jeu.marqueur.split("-")[0];
const RECHERCHE = `q=${TERME}&search=${TERME}&recherche=${TERME}`;
/** Réponse IDENTIQUE quel que soit l'id (le refus ne se voit pas) : seule l'absence de fuite est exigée. */
const REPONSE_CONSTANTE = {
  "/api/public/infolettre/o/[dest]/[sig]": "pixel d'ouverture : toujours le même GIF, rien enregistré si la signature est fausse",
};

function fichiers(dir, nom) {
  const out = [];
  for (const e of readdirSync(dir)) {
    const p = path.join(dir, e);
    if (statSync(p).isDirectory()) out.push(...fichiers(p, nom));
    else if (e === nom) out.push(p);
  }
  return out;
}
const routeDe = (f) => "/" + path.relative(APP, path.dirname(f)).split(path.sep).filter((s) => !/^\(.*\)$/.test(s)).join("/");

const pages = fichiers(path.join(APP, "(app)"), "page.tsx").map(routeDe).map((r) => (r === "/" ? "/" : r.replace(/\/$/, "")));
const apis = fichiers(path.join(APP, "api"), "route.ts")
  .filter((f) => /export\s+(async\s+)?function\s+GET\b|export\s+const\s+(\{[^}]*\bGET\b[^}]*\}|GET\b)|export\s*\{[^}]*\bGET\b/.test(readFileSync(f, "utf8")))
  .map(routeDe);

const valeurDe = (spec, lignes) => {
  if (spec.startsWith("=")) return spec.slice(1);
  const [m, champ = "id"] = spec.split(".");
  const l = lignes[m];
  if (!l) throw new Error(`modèle ${m} absent du jeu`);
  return String(l[champ]);
};

/** URLs à tester : { url, route, cote: "statique" | "A" | "B", idsUrl: ids de l'URL }. */
const urls = [];
const nonDecrites = [];
for (const route of [...pages, ...apis]) {
  if (EXCLUES[route]) continue;
  if (ATTRAPE_TOUT[route]) {
    for (const u of ATTRAPE_TOUT[route](jeu.lignesA)) urls.push({ url: u, route, cote: /\/(canaux|messages)\//.test(u) ? "A" : "statique", idsUrl: [jeu.lignesA.ChatCanal.id, jeu.lignesA.ChatMessage.id] });
    for (const u of ATTRAPE_TOUT[route](jeu.lignesB)) if (/\/(canaux|messages)\//.test(u)) urls.push({ url: u, route, cote: "B", idsUrl: [] });
    continue;
  }
  if (!route.includes("[")) {
    urls.push({ url: route, route, cote: "statique", idsUrl: [] });
    urls.push({ url: `${route}?${RECHERCHE}`, route, cote: "statique", idsUrl: [] });
    continue;
  }
  const spec = DYN[route];
  if (!spec) {
    nonDecrites.push(route);
    continue;
  }
  for (const cote of route.startsWith("/api/") ? ["A"] : ["A", "B"]) {
    const lignes = cote === "A" ? jeu.lignesA : jeu.lignesB;
    const ids = [];
    const url = route.replace(/\[([^\]]+)\]/g, (_x, p) => {
      const v = valeurDe(spec[p], lignes);
      ids.push(v);
      return encodeURIComponent(v);
    });
    urls.push({ url, route, cote, idsUrl: ids });
  }
}
for (const r of Object.keys(EXCLUES)) if (![...pages, ...apis].includes(r)) process.stderr.write(`⚠ exclusion sans route : ${r}\n`);
if (nonDecrites.length) {
  process.stderr.write(`✗ routes dynamiques non décrites dans DYN (scripts/isolation-parcours.mjs) :\n  ${nonDecrites.join("\n  ")}\n`);
  process.exit(2);
}

// ---------- sessions ----------
const NOM_COOKIE = "authjs.session-token";
async function sessionJeton() {
  const t = await encode({
    secret: SECRET,
    salt: NOM_COOKIE,
    maxAge: 3600,
    token: { sub: jeu.userB.id, uid: jeu.userB.id, role: "ADMIN", email: jeu.userB.email, name: "Admin B", doit2fa: false, orgId: jeu.B },
  });
  return `${NOM_COOKIE}=${t}`;
}
const cookiesDe = (r) => (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]);
async function sessionMotDePasse() {
  const jar = new Map();
  const ajouter = (r) => cookiesDe(r).forEach((c) => jar.set(c.split("=")[0], c));
  const entete = () => [...jar.values()].join("; ");
  const r1 = await fetch(`${BASE}/api/auth/csrf`);
  ajouter(r1);
  const { csrfToken } = await r1.json();
  const corps = new URLSearchParams({ email: jeu.userB.email, password: MDP, csrfToken, callbackUrl: `${BASE}/dashboard` });
  const r2 = await fetch(`${BASE}/api/auth/callback/credentials`, { method: "POST", redirect: "manual", headers: { cookie: entete(), "content-type": "application/x-www-form-urlencoded" }, body: corps });
  ajouter(r2);
  const s = jar.get(NOM_COOKIE);
  if (!s) throw new Error(`connexion par mot de passe refusée (HTTP ${r2.status} ${r2.headers.get("location")})`);
  return s;
}

// ---------- requêtes ----------
async function lire(url, cookie) {
  const ctl = new AbortController();
  const minuteur = setTimeout(() => ctl.abort(), 60_000);
  try {
    const r = await fetch(BASE + url, { redirect: "manual", headers: { cookie }, signal: ctl.signal });
    const type = r.headers.get("content-type") ?? "";
    let corps = "";
    if (/event-stream/.test(type)) {
      // Flux : on lit ce qui arrive pendant 3 s.
      const lecteur = r.body.getReader();
      const fin = Date.now() + 3000;
      const dec = new TextDecoder();
      while (Date.now() < fin) {
        const p = await Promise.race([lecteur.read(), new Promise((ok) => setTimeout(() => ok(null), fin - Date.now()))]);
        if (!p || p.done) break;
        corps += dec.decode(p.value);
      }
      lecteur.cancel().catch(() => {});
    } else corps = Buffer.from(await r.arrayBuffer()).toString("latin1");
    return { code: r.status, corps, location: r.headers.get("location") ?? "", type };
  } catch (e) {
    return { code: 0, corps: "", location: "", type: "", erreur: e.message };
  } finally {
    clearTimeout(minuteur);
  }
}

const idsA = jeu.idsA.filter((id) => id.length >= 8);
function analyser(u, rep) {
  const texte = rep.corps + "\n" + rep.location;
  const preuves = [];
  if (texte.includes(jeu.marqueur)) {
    const i = texte.indexOf(jeu.marqueur);
    preuves.push(`marqueur « ${texte.slice(i, i + 60).replace(/[\s"\\]+/g, " ")} »`);
  }
  for (const id of idsA) if (!u.idsUrl.includes(id) && texte.includes(id)) preuves.push(`id de A ${id}`);
  let refus = "";
  if (u.cote === "A" && !REPONSE_CONSTANTE[u.route]) {
    const refusee = rep.code === 404 || rep.code === 401 || rep.code === 403 || (rep.code >= 300 && rep.code < 400) || /introuvable|not found|could not be found/i.test(rep.corps);
    if (!refusee) refus = `id de A non refusé (HTTP ${rep.code})`;
  }
  return { preuves, refus };
}

const resultats = [];
async function parcourir(nom, cookie) {
  const file = [...urls];
  const travail = async () => {
    for (let u = file.shift(); u; u = file.shift()) {
      const rep = await lire(u.url, cookie);
      const { preuves, refus } = analyser(u, rep);
      resultats.push({ session: nom, ...u, code: rep.code, fuite: preuves.length > 0, preuves, refus, voitB: rep.corps.includes("ORG-B"), erreur: rep.erreur ?? "" });
    }
  };
  await Promise.all([travail(), travail(), travail()]);
}

let jeton, motDePasse;
try {
  jeton = await sessionJeton();
  motDePasse = await sessionMotDePasse();
} catch (e) {
  process.stderr.write(`✗ session : ${e.message}\n`);
  process.exit(2);
}
// Contrôle : les deux sessions sont bien celles de l'admin de B, dans B.
for (const [nom, c] of [["jeton", jeton], ["mot-de-passe", motDePasse]]) {
  const s = JSON.parse((await lire("/api/auth/session", c)).corps || "{}");
  if (s?.user?.id !== jeu.userB.id || s?.user?.orgId !== jeu.B) {
    process.stderr.write(`✗ session ${nom} inattendue : ${JSON.stringify(s)}\n`);
    process.exit(2);
  }
}
await parcourir("jeton", jeton);
await parcourir("mot-de-passe", motDePasse);

resultats.sort((a, b) => (a.url + a.session).localeCompare(b.url + b.session));
const lignes = ["session\tcôté\tcode\tfuite\trefus manquant\turl\tpreuves"];
for (const r of resultats) lignes.push([r.session, r.cote, r.code, r.fuite ? "OUI" : "non", r.refus || "", r.url, r.preuves.join(" ; ") || r.erreur].join("\t"));
writeFileSync(RAPPORT, lignes.join("\n") + "\n");

const fuites = resultats.filter((r) => r.fuite);
const refus = resultats.filter((r) => r.refus);
const parCode = {};
for (const r of resultats) parCode[r.code] = (parCode[r.code] ?? 0) + 1;
const exclues = Object.keys(EXCLUES).length;
process.stdout.write(
  `Routes : ${pages.length} pages, ${apis.length} API GET (dont ${exclues} exclues) → ${urls.length} URL × 2 sessions = ${resultats.length} requêtes\n` +
    `Codes : ${JSON.stringify(parCode)} ; réponses où l'on voit les données de B : ${resultats.filter((r) => r.voitB).length}\n` +
    `Fuites : ${fuites.length} ; ids de A non refusés : ${refus.length}\n`,
);
for (const r of [...fuites, ...refus]) process.stdout.write(`  ✗ [${r.session}] ${r.url} (HTTP ${r.code}) ${r.preuves.join(" ; ")} ${r.refus}\n`);
for (const r of resultats.filter((x) => x.code >= 500 || x.code === 0)) process.stdout.write(`  ⚠ [${r.session}] ${r.url} HTTP ${r.code} ${r.erreur}\n`);
process.exit(fuites.length || refus.length ? 1 : 0);
