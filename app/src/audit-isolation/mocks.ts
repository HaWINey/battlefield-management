/**
 * Audit « 2e organisation » — FABRIQUES DE MOCKS du banc d'essai (src/audit-isolation/LISEZMOI.md).
 *
 * Ce module n'importe AUCUN module de l'application au chargement : il est importé DANS les fabriques de vi.mock (qui
 * s'exécutent avant les imports du fichier de test). Les modules de l'application ne sont chargés qu'à l'appel
 * (import dynamique), jamais au chargement : pas de cycle avec les modules simulés.
 *
 * À déclarer EN TÊTE de chaque fichier de test (vi.mock est remonté au début du fichier par vitest ; il ne peut pas être
 * caché dans une fonction d'aide) :
 *
 *   vi.mock("@/auth", async () => (await import("@/audit-isolation/mocks")).fabriqueAuth());
 *   vi.mock("next/headers", async () => (await import("@/audit-isolation/mocks")).fabriqueNextHeaders());
 *   vi.mock("next/cache", async () => (await import("@/audit-isolation/mocks")).fabriqueNextCache());
 *   vi.mock("@/lib/environnement", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueEnvironnement(orig));
 *   vi.mock("@/lib/envoi/garde", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueGardeEnvoi(orig));
 *
 * État partagé (session simulée, sortants capturés) : sur globalThis, une seule copie par processus de test, même si
 * vitest charge ce module deux fois (fabrique et fichier de test).
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { vi } from "vitest";

/** Utilisateur de la session simulée (ce que le jeton JWT de Next-Auth porterait : auth.config.ts). */
export interface SessionSimulee {
  id: string;
  name: string;
  email: string;
  /** Rôle du jeton : le rôle du Membership dans l'organisation active (callback jwt de src/auth.ts). */
  role: string;
  /** Organisation active du jeton (orgId). */
  orgId: string;
}

/** « Requête » en cours : session + en-têtes + témoins (cookies). Une par appel de enTantQue / appelerRoute. */
export interface RequeteSimulee {
  session: SessionSimulee | null;
  entetes: Headers;
  temoins: Map<string, string>;
}

/** Un envoi vers l'extérieur intercepté (rien n'est jamais envoyé). */
export interface Sortant {
  /**
   * « garde » : garderEnvoi (lib/envoi/garde.ts) a été appelé — texte complet, AVANT les contrôles de boîte / intégration ;
   * « bloque » : envoiBloque (lib/environnement.ts) — l'envoi serait PARTI (boîte, intégration et quota déjà passés) ;
   * « http » : appel fetch vers un tiers (OpenRouter, ChatbotX, Postiz, Twilio, Meta…) intercepté par le filet.
   */
  etape: "garde" | "bloque" | "http";
  /** COURRIEL / SMS (garde) ; courriel / texto / meta / google / postiz / chatbotx (bloque) ; nom d'hôte (http). */
  canal: string;
  /** Destinataire (garde), détail journalisé (bloque), URL (http). */
  destinataire: string;
  /** Texte du message (garde) ou corps de la requête (http), tronqué à 4000 caractères. */
  texte: string;
  /** Catégorie d'envoi (garde) ou méthode HTTP (http). */
  categorie: string | null;
  /** Organisation ACTIVE au moment de l'envoi (getOrgId), ou l'organisation passée à garderEnvoi ; null si illisible. */
  org: string | null;
  /** garde seulement : message du refus (désabonné, prix, lead archivé…) ; null = accepté par la garde. */
  refus: string | null;
  le: Date;
}

interface EtatGlobal {
  requete: AsyncLocalStorage<RequeteSimulee>;
  /** Session hors de tout enTantQue (null = aucune session, comme un webhook ou un job). */
  sessionParDefaut: SessionSimulee | null;
  sortants: { s: Omit<Sortant, "org">; org: Promise<string | null> }[];
}

const CLE_ETAT = Symbol.for("battlefield.audit-isolation.etat");

export function etat(): EtatGlobal {
  const g = globalThis as unknown as Record<symbol, EtatGlobal | undefined>;
  return (g[CLE_ETAT] ??= { requete: new AsyncLocalStorage<RequeteSimulee>(), sessionParDefaut: null, sortants: [] });
}

/** Session de la requête en cours (enTantQue), sinon la session par défaut. */
export function sessionCourante(): SessionSimulee | null {
  const r = etat().requete.getStore();
  return r ? r.session : etat().sessionParDefaut;
}

/** Exécute fn comme UNE requête HTTP de cette session (session, en-têtes, témoins propres à l'appel). */
export function dansRequete<T>(session: SessionSimulee | null, fn: () => Promise<T>, entetes?: HeadersInit): Promise<T> {
  return etat().requete.run({ session: session ? { ...session } : null, entetes: new Headers(entetes), temoins: new Map() }, fn);
}

// ── Sortants ───────────────────────────────────────────────────────────────────

const tronquer = (t: unknown): string => (typeof t === "string" ? t : t == null ? "" : JSON.stringify(t)).slice(0, 4000);

/** Organisation active au moment de l'appel (contexte asynchrone conservé par la promesse). */
function orgCourante(): Promise<string | null> {
  return import("@/lib/organisation/contexte").then((m) => m.getOrgId()).catch(() => null);
}

export function noterSortant(s: Omit<Sortant, "org" | "le" | "refus"> & { refus?: string | null }, org?: string | null): { refus: string | null } {
  const entree = { s: { ...s, refus: s.refus ?? null, le: new Date() }, org: org !== undefined && org !== null ? Promise.resolve(org) : orgCourante() };
  etat().sortants.push(entree);
  return entree.s;
}

/** Envois interceptés depuis le dernier viderSortants(), organisation résolue. */
export async function lireSortants(): Promise<Sortant[]> {
  return Promise.all(etat().sortants.map(async (e) => ({ ...e.s, org: await e.org })));
}

export function viderSortants(): void {
  etat().sortants.length = 0;
}

// ── Fabriques des vi.mock ───────────────────────────────────────────────────────

/**
 * @/auth : auth() = session CRM simulée (null pour un compte SOUS_TRAITANT, VERROU n° 2 de src/auth.ts) ;
 * authBrut() = session brute (portail) ; majSession({ orgId }) change l'organisation du jeton de la requête en cours.
 */
export function fabriqueAuth() {
  const enSession = (s: SessionSimulee) => ({ user: { id: s.id, name: s.name, email: s.email, role: s.role, orgId: s.orgId }, expires: "2099-01-01T00:00:00.000Z" });
  return {
    auth: async () => {
      const s = sessionCourante();
      return s && s.role !== "SOUS_TRAITANT" ? enSession(s) : null;
    },
    authBrut: async () => {
      const s = sessionCourante();
      return s ? enSession(s) : null;
    },
    majSession: async (d?: { orgId?: unknown; user?: { orgId?: unknown } }) => {
      const s = sessionCourante();
      const orgId = d?.orgId ?? d?.user?.orgId;
      if (s && typeof orgId === "string") s.orgId = orgId;
      return s ? enSession(s) : null;
    },
    signIn: vi.fn(async () => undefined),
    signOut: vi.fn(async () => undefined),
    handlers: { GET: vi.fn(), POST: vi.fn() },
  };
}

/**
 * next/headers : headers() / cookies() de la requête simulée (enTantQue, appelerRoute) ; hors requête, l'erreur de Next
 * comme en vrai (lib/organisation/session.ts traite alors l'appel comme « hors requête »).
 */
export function fabriqueNextHeaders() {
  const requete = (): RequeteSimulee => {
    const r = etat().requete.getStore();
    if (!r) throw new Error("`headers` was called outside a request scope (banc d'essai : hors enTantQue).");
    return r;
  };
  const temoins = () => {
    const r = requete();
    return {
      get: (nom: string) => (r.temoins.has(nom) ? { name: nom, value: r.temoins.get(nom)! } : undefined),
      getAll: () => [...r.temoins].map(([name, value]) => ({ name, value })),
      has: (nom: string) => r.temoins.has(nom),
      set: (nom: string | { name: string; value: string }, valeur?: string) => {
        if (typeof nom === "string") r.temoins.set(nom, valeur ?? "");
        else r.temoins.set(nom.name, nom.value);
      },
      delete: (nom: string) => r.temoins.delete(nom),
      toString: () => [...r.temoins].map(([n, v]) => `${n}=${v}`).join("; "),
    };
  };
  return {
    headers: () => requete().entetes,
    cookies: temoins,
    draftMode: () => ({ isEnabled: false, enable: () => undefined, disable: () => undefined }),
  };
}

/** next/cache : sans serveur Next, revalidatePath lèverait ; unstable_cache = appel direct (aucun cache entre organisations). */
export function fabriqueNextCache() {
  return {
    revalidatePath: vi.fn(() => undefined),
    revalidateTag: vi.fn(() => undefined),
    unstable_noStore: vi.fn(() => undefined),
    unstable_cache: <F extends (...a: never[]) => unknown>(f: F) => f,
  };
}

/**
 * @/lib/environnement : envoiBloque note l'envoi (étape « bloque ») et rend TOUJOURS true — aucun envoi réel possible,
 * même si APP_ENV valait production. appEnv / estProduction restent les vrais (APP_ENV=test).
 */
export async function fabriqueEnvironnement(orig: () => Promise<unknown>) {
  const vrai = (await orig()) as Record<string, unknown>;
  return {
    ...vrai,
    envoiBloque: (canal: string, detail: string): boolean => {
      noterSortant({ etape: "bloque", canal, destinataire: tronquer(detail), texte: "", categorie: null });
      return true;
    },
  };
}

/**
 * @/lib/envoi/garde : garderEnvoi note l'envoi (étape « garde », texte complet, catégorie) puis appelle la VRAIE garde
 * (désabonnement, prix, lead archivé) ; un refus est noté dans `refus` et relancé tel quel.
 */
export async function fabriqueGardeEnvoi(orig: () => Promise<unknown>) {
  const vrai = (await orig()) as Record<string, unknown> & { garderEnvoi: (...a: unknown[]) => Promise<void> };
  return {
    ...vrai,
    garderEnvoi: async (canal: string, destinataire: string, texte: string, ctx: { categorie?: string } | undefined, orgId?: string) => {
      const s = noterSortant({ etape: "garde", canal, destinataire, texte: tronquer(texte), categorie: ctx?.categorie ?? null }, orgId);
      try {
        await vrai.garderEnvoi(canal, destinataire, texte, ctx, orgId);
      } catch (e) {
        s.refus = (e as Error)?.message ?? String(e);
        throw e;
      }
    },
  };
}
