/**
 * Audit « 2e organisation » — AIDES des fichiers plan-*.int.test.ts (plan, limites, jobs, entrants, sortants, caches, prix).
 * S'ajoutent au banc (banc.ts / aides.ts, non modifiés) : registre des fonctions lu dans le code, traces de Exemple,
 * variables d'environnement temporaires, réponses HTTP choisies par-dessus le filet, exécution de jobs précis.
 * Aucun module de l'application n'est importé au chargement sauf des modules PURS (lib/acces/fonctions).
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import {
  CLES_FONCTIONS,
  FEATURES,
  SANS_LECTURE,
  fonctionDeAction,
  fonctionDeApi,
  type CleFonction,
  type DefinitionFonction,
} from "@/lib/acces/fonctions";

// ── Registre des fonctions (lu dans lib/acces/fonctions.ts et dans le code, jamais écrit à la main) ──────────────

export const SRC = path.join(process.cwd(), "src");
export const APP = path.join(SRC, "app");
export const def = (c: CleFonction): DefinitionFonction => FEATURES[c] as DefinitionFonction;

/** Fonctions DÉSACTIVÉES dans le plan donné (hors « à venir », qui n'ont aucun point de contrôle). */
export function fonctionsHorsPlan(incluses: readonly CleFonction[]): CleFonction[] {
  return CLES_FONCTIONS.filter((c) => !incluses.includes(c) && !def(c).aVenir);
}

/** Refus attendu d'une page d'une fonction désactivée : « refuse » (aucun contenu) ou « lecture » (R7 : bandeau, écritures refusées). */
export function refusDePage(c: CleFonction): "refuse" | "lecture" {
  return SANS_LECTURE.includes(c) || !def(c).lectureSeuleSiDesactive ? "refuse" : "lecture";
}

function fichiers(dossier: string, filtre: (nom: string) => boolean, out: string[] = []): string[] {
  if (!existsSync(dossier)) return out;
  for (const e of readdirSync(dossier)) {
    const p = path.join(dossier, e);
    if (statSync(p).isDirectory()) {
      if (e === "node_modules" || e === "audit-isolation") continue;
      fichiers(p, filtre, out);
    } else if (filtre(e)) out.push(p);
  }
  return out;
}

export interface RouteDeFonction {
  cle: CleFonction;
  fichier: string;
  /** Chemin d'URL avec des valeurs à la place des segments dynamiques. */
  chemin: string;
  params: Record<string, string | string[]>;
  methode: string;
}

const ID_INEXISTANT = "zz-audit-inexistant";

/**
 * Routes d'API couvertes PAR cette fonction (préfixes `api` du registre, préfixe le plus précis), avec la méthode qui doit
 * être refusée quand la fonction manque : une écriture pour une fonction « lecture seule si désactivée » (le GET reste
 * permis par conception, R7), sinon GET s'il existe, sinon la première méthode exportée. Routes sans méthode utilisable : absentes.
 */
export function routesDeFonction(c: CleFonction): RouteDeFonction[] {
  const out: RouteDeFonction[] = [];
  for (const prefixe of def(c).api ?? []) {
    for (const f of fichiers(path.join(APP, prefixe), (n) => n === "route.ts")) {
      const relatif = "/" + path.relative(APP, path.dirname(f)).split(path.sep).join("/");
      if (fonctionDeApi(relatif) !== c) continue;
      const texte = readFileSync(f, "utf8");
      const methodes = new Set<string>();
      for (const m of texte.matchAll(/export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE)\b/g)) methodes.add(m[1]);
      for (const m of texte.matchAll(/export\s+const\s+(GET|POST|PUT|PATCH|DELETE)\b/g)) methodes.add(m[1]);
      for (const m of texte.matchAll(/export\s*\{([^}]*)\}/g)) for (const x of m[1].matchAll(/\bas\s+(GET|POST|PUT|PATCH|DELETE)\b/g)) methodes.add(x[1]);
      const liste = [...methodes];
      const ecriture = liste.find((m) => m !== "GET");
      const methode = def(c).lectureSeuleSiDesactive ? ecriture : (methodes.has("GET") ? "GET" : liste[0]);
      if (!methode) continue;
      const params: Record<string, string | string[]> = {};
      const segments: string[] = [];
      for (const s of relatif.split("/").filter(Boolean)) {
        const opt = /^\[\[\.\.\.(.+)\]\]$/.exec(s);
        const reste = /^\[\.\.\.(.+)\]$/.exec(s);
        const dyn = /^\[(.+)\]$/.exec(s);
        if (opt) params[opt[1]] = [];
        else if (reste) { params[reste[1]] = ["zz-audit"]; segments.push("zz-audit"); }
        else if (dyn) { params[dyn[1]] = ID_INEXISTANT; segments.push(ID_INEXISTANT); }
        else segments.push(s);
      }
      out.push({ cle: c, fichier: f, chemin: "/" + segments.join("/"), params, methode });
    }
  }
  return out;
}

export interface ActionDeFonction {
  cle: CleFonction;
  fichier: string;
  /** Nom de l'export (const X = action({ nom: … })). */
  exporte: string;
  nom: string;
  roles: string;
  /** Rôle ADMIN explicitement permis (ADMIN, « finance », « connecte ») : le refus attendu est celui de la FONCTION. */
  admin: boolean;
}

let actionsLues: ActionDeFonction[] | null = null;

/** Toutes les actions serveur exportées (`export const X = action({ nom: "…", roles: … }`) dont le domaine relève d'une fonction. */
export function actionsDuCode(): ActionDeFonction[] {
  if (actionsLues) return actionsLues;
  const re = /export\s+const\s+(\w+)\s*=\s*action\(\s*\{\s*nom:\s*["']([^"']+)["']\s*,\s*roles:\s*([^}]*?)\s*\}/g;
  const out: ActionDeFonction[] = [];
  for (const f of fichiers(SRC, (n) => /\.(ts|tsx)$/.test(n) && !/\.test\./.test(n))) {
    const texte = readFileSync(f, "utf8");
    if (!texte.includes("action(")) continue;
    for (const m of texte.matchAll(re)) {
      const cle = fonctionDeAction(m[2]);
      if (!cle) continue;
      const roles = m[3].trim();
      const admin = /"ADMIN"|"finance"|"connecte"/.test(roles) && !/plateforme/.test(roles);
      out.push({ cle, fichier: f, exporte: m[1], nom: m[2], roles, admin });
    }
  }
  actionsLues = out;
  return out;
}

/** Action représentative d'une fonction : une action que l'ADMIN peut appeler, sinon la première trouvée. */
export function actionDeFonction(c: CleFonction): ActionDeFonction | null {
  const toutes = actionsDuCode().filter((a) => a.cle === c);
  return toutes.find((a) => a.admin) ?? toutes[0] ?? null;
}

/** Chemin relatif lisible (titres des tests). */
export const rel = (f: string): string => path.relative(SRC, f);

// ── Traces de Exemple ──────────────────────────────────────────────────────────────

/** Chaînes de Exemple codées en dur dans le dépôt (en plus de ses paramètres lus en base). */
export const CHAINES_OPERATRICE_FIXES = ["Exemple Construction", "exemple-construction", "Alex", "l'admin", "Jean Exemple", "1234-5678", "Principale", "Saint-Augustin"];
/** Téléphones de Exemple connus (comparés chiffres seulement). */
export const TELEPHONES_OPERATRICE_FIXES = ["4185550100", "5815550199", "4185550142"];

export interface EmpreinteOperatrice {
  textes: string[];
  telephones: string[];
}

/** Empreinte de Exemple : ses paramètres (base) + les chaînes fixes. `parametres` = OrganizationSettings de Exemple. */
export function empreinteOperatrice(parametres: Record<string, unknown> | null): EmpreinteOperatrice {
  const p = parametres ?? {};
  const texte = (k: string) => (typeof p[k] === "string" && (p[k] as string).trim().length >= 4 ? [(p[k] as string).trim()] : []);
  const textes = new Set<string>([
    ...CHAINES_OPERATRICE_FIXES,
    ...["nomCommercial", "raisonSociale", "neq", "licenceRbq", "courriel", "siteWeb", "adresse", "representant", "numeroTps", "numeroTvq", "interacCourriel"].flatMap(texte),
  ]);
  const telephones = new Set<string>(TELEPHONES_OPERATRICE_FIXES);
  for (const k of ["telephone", "telephoneSoumissions"]) {
    const d = typeof p[k] === "string" ? (p[k] as string).replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "") : "";
    if (d.length === 10) telephones.add(d);
  }
  return { textes: [...textes], telephones: [...telephones] };
}

/** Traces de Exemple dans un texte : chaînes (casse ignorée), « Exemple » en mot entier, téléphones (chiffres). */
export function tracesDeOperatrice(texte: string, e: EmpreinteOperatrice): string[] {
  const t = texte ?? "";
  const bas = t.toLowerCase();
  const trouvees = e.textes.filter((s) => bas.includes(s.toLowerCase()));
  if (/(^|[^\p{L}-])Exemple([^\p{L}-]|$)/u.test(t.replace(/ZZ-TEST-Exemple-\w+/g, ""))) trouvees.push("« Exemple »");
  const chiffres = t.replace(/\D/g, "");
  for (const n of e.telephones) if (chiffres.includes(n)) trouvees.push(`tél. ${n}`);
  return [...new Set(trouvees)];
}

// ── Variables d'environnement temporaires ───────────────────────────────────────

/** Pose des variables (undefined = retirée) ; rend la fonction qui remet les valeurs d'avant. */
export function poserEnv(vars: Record<string, string | undefined>): () => void {
  const avant: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(vars)) {
    avant[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  return () => {
    for (const [k, v] of Object.entries(avant)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  };
}

// ── Réponses HTTP choisies, par-dessus le filet du banc ─────────────────────────

export type RegleHttp = (url: URL, init?: RequestInit) => Response | null;

/**
 * Exécute fn avec une couche au-dessus de fetch (le filet du banc est DÉJÀ posé) : l'appel passe toujours par le filet
 * (noté dans sortants(), rien ne sort) ; si `regle` rend une réponse, c'est elle que reçoit l'application.
 */
export async function avecReponsesHttp<T>(regle: RegleHttp, fn: () => Promise<T>): Promise<T> {
  const dessous = globalThis.fetch;
  globalThis.fetch = (async (entree: RequestInfo | URL, init?: RequestInit) => {
    const reponseFilet = await dessous(entree, init);
    const href = typeof entree === "string" ? entree : entree instanceof URL ? entree.href : entree.url;
    const choisie = regle(new URL(href, "http://local.invalid"), init);
    return choisie ?? reponseFilet;
  }) as typeof fetch;
  try {
    return await fn();
  } finally {
    globalThis.fetch = dessous;
  }
}

export const json = (corps: unknown, status = 200): Response =>
  new Response(JSON.stringify(corps), { status, headers: { "content-type": "application/json" } });

// ── Divers ──────────────────────────────────────────────────────────────────────

/** Mois UTC « AAAA-MM » (clé du coût IA, lib/llm.ts). */
export const moisUtc = (d = new Date()): string => d.toISOString().slice(0, 7);

/** Suffixe aléatoire court (téléphones, identifiants de messages). */
export const aleatoire = (n = 7): string => Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join("");

/** Exécute fn et rend son issue sans jamais lever. */
export async function issue<T>(fn: () => Promise<T>): Promise<{ ok: true; valeur: T } | { ok: false; erreur: unknown; message: string; code: string | null }> {
  try {
    return { ok: true, valeur: await fn() };
  } catch (e) {
    return { ok: false, erreur: e, message: (e as Error)?.message ?? String(e), code: ((e as { code?: unknown })?.code as string | undefined) ?? null };
  }
}
