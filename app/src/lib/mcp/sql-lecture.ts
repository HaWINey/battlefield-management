/**
 * Lecture LIBRE de la base du CRM pour l'Assistant IA (outil MCP `requete_sql`, privé).
 *
 * Garde-fous, du plus fort au plus faible :
 *  0. CONNEXION DÉDIÉE (DATABASE_URL_MCP_READONLY, rôle Postgres mcp_readonly : NOSUPERUSER, lecture seule
 *     par défaut, SELECT sans les tables et colonnes de secrets, 5 s max — migrations-manuelles/
 *     2026-11-15-mcp-readonly.sql). Variable absente ou égale à DATABASE_URL = outil REFUSÉ (fail closed) :
 *     jamais de repli sur le rôle principal `crm` (superutilisateur).
 *  1. Transaction READ ONLY + statement_timeout 5 s : aucune écriture possible, même si le texte passe.
 *  2. La requête est enveloppée (`select * from (<requête>) q limit 501`) : une seule instruction,
 *     500 lignes au plus.
 *  3. Refus : tout ce qui n'est pas SELECT / WITH, les tables de secrets (AppSetting : jetons OAuth),
 *     les fonctions système (pg_*, lo_*, dblink, copy, information_schema → utiliser `schema_crm`).
 *  4. Colonnes secrètes (mots de passe, NIP, jetons…) RETIRÉES des résultats, même avec `select *`.
 */

/** Colonnes jamais renvoyées (insensible à la casse). */
export const COLONNE_SECRETE = /(password|pinhash|secret|token|jeton|p256dh|^auth$|apikey|api_key|refresh|hmac)/i;

/** Tables jamais lisibles (jetons OAuth Gmail / Meta / Google Ads, réglages sensibles, jetons d'activation, abonnements push, clés d'API). */
export const TABLES_INTERDITES = ["AppSetting", "JetonActivation", "PushAbonnement", "PlatformAccessLog", "PlatformSession", "Annonce", "CleApi"];

export const MAX_LIGNES = 500;

/**
 * Fonctions qui EXÉCUTENT une requête écrite dans une chaîne (le texte cité échappait au filtre) ou qui
 * touchent aux réglages de la session : refusées même si le nom apparaît ailleurs.
 */
const FONCTIONS_INTERDITES = /\b(query_to_xml\w*|cursor_to_xml\w*|table_to_xml\w*|schema_to_xml\w*|database_to_xml\w*|ts_stat|set_config|current_setting|txid_\w+|lo_\w+|dblink\w*)\s*\(/i;

/** Variable de la connexion en lecture seule. */
export const VAR_LECTURE_SEULE = "DATABASE_URL_MCP_READONLY";

/**
 * URL de la connexion en lecture seule, ou null (= outil refusé) : absente, vide, ou identique à la
 * connexion principale (rôle `crm`, superutilisateur).
 */
export function urlLectureSeule(env: Record<string, string | undefined> = process.env): string | null {
  const url = (env[VAR_LECTURE_SEULE] ?? "").trim();
  if (!url) return null;
  if (url === (env.DATABASE_URL ?? "").trim()) return null;
  // Le rôle principal ne doit jamais servir ici, même écrit autrement.
  if (/^postgres(ql)?:\/\/crm(:|@)/i.test(url)) return null;
  return url;
}

export const REFUS_SANS_LECTURE_SEULE =
  "requete_sql est désactivé : la connexion en lecture seule (DATABASE_URL_MCP_READONLY, rôle mcp_readonly) n'est pas configurée. Utiliser les outils list_*/get_*.";

/** null = requête acceptée ; sinon le motif du refus. */
export function verifierRequete(brut: string): string | null {
  const sql = brut.trim().replace(/;+\s*$/, "");
  if (!sql) return "Requête vide.";
  if (sql.length > 20_000) return "Requête trop longue.";
  // Retire chaînes et commentaires pour les contrôles (un mot interdit dans un texte cité ne compte pas).
  const sansTexte = sql
    .replace(/'(?:[^']|'')*'/g, "''")
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ");
  // Même contrôle SUR LE TEXTE COMPLET (chaînes comprises) : query_to_xml('select … "AppSetting"') ne passe plus.
  const sansCommentaires = sql.replace(/--[^\n]*/g, " ").replace(/\/\*[\s\S]*?\*\//g, " ");
  if (FONCTIONS_INTERDITES.test(sansCommentaires)) return "Fonction refusée (exécution d'une requête en texte ou réglage de session).";
  if (sansTexte.includes(";")) return "Une seule requête à la fois.";
  if (!/^\s*(select|with)\b/i.test(sansTexte)) return "Lecture seulement : la requête doit commencer par SELECT ou WITH.";
  for (const t of TABLES_INTERDITES) {
    if (new RegExp(`"?${t}"?`, "i").test(sansCommentaires)) return `La table ${t} contient des secrets : lecture refusée.`;
  }
  if (/\b(pg_\w+|lo_\w+|dblink\w*|information_schema)\b/i.test(sansCommentaires)) {
    return "Fonctions et catalogues système refusés (utiliser l'outil schema_crm pour la structure).";
  }
  if (/\b(insert|update|delete|merge|alter|drop|create|truncate|grant|revoke|copy|call|do|vacuum|set|reset|lock|listen|notify|prepare|execute)\b/i.test(sansTexte)) {
    return "Lecture seulement : mot-clé d'écriture ou de commande refusé.";
  }
  return null;
}

/** Valeurs JSON propres (BigInt, Decimal, Date) et colonnes secrètes retirées. */
export function nettoyerLignes(lignes: Record<string, unknown>[]): { lignes: Record<string, unknown>[]; colonnesMasquees: string[] } {
  const masquees = new Set<string>();
  const propres = lignes.map((l) => {
    const o: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(l)) {
      if (COLONNE_SECRETE.test(k)) { masquees.add(k); continue; }
      o[k] = valeur(v);
    }
    return o;
  });
  return { lignes: propres, colonnesMasquees: [...masquees] };
}

function valeur(v: unknown): unknown {
  if (typeof v === "bigint") return Number(v);
  if (v instanceof Date) return v.toISOString();
  if (v && typeof v === "object" && "toNumber" in v && typeof (v as { toNumber: unknown }).toNumber === "function") {
    return (v as { toNumber: () => number }).toNumber(); // Prisma.Decimal
  }
  return v;
}
