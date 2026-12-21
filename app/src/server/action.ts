/**
 * Enveloppe commune des Server Actions (P6, 2026-11-06).
 *
 *   export const supprimerX = action({ nom: "x.supprimer", roles: ["ADMIN", "OFFICE"] },
 *     () => async (user, id: string) => { …; return { ok: true }; });
 *
 * ⚠ Le 2e argument est une FABRIQUE (« () => async (user, …) => … »), pas la fonction elle-même.
 * Raison (faille constatée le 2026-11-10) : dans un fichier "use server", Next enregistre comme action
 * serveur À PART toute fonction async écrite au premier niveau du module, y compris celle passée en
 * argument à action() : elle devenait appelable directement, SANS contrôle de rôle, avec un « user »
 * forgé par l'appelant. Imbriquée dans une fabrique non async, elle n'est plus enregistrée.
 * Garde-fous : test de sources (action.test.ts) + contrôle du code compilé après next build
 * (scripts/verifier-actions-interieures.mjs, bloquant dans le Dockerfile).
 *
 * Garantit, pour chaque action :
 *  - le contrôle de rôle AVANT tout (requireRole : non connecté → /login, rôle insuffisant → /dashboard) ;
 *  - aucune exception brute vers l'écran : les erreurs Prisma connues deviennent un message français
 *    (introuvable, doublon, lien existant), les autres sont journalisées (journal.error) et
 *    l'utilisateur reçoit « Erreur inattendue » au lieu d'une page d'erreur ;
 *  - les redirections / notFound() de Next continuent de fonctionner (relancées telles quelles).
 */
import type { Role } from "@prisma/client";
import { Prisma } from "@prisma/client";
import { isRedirectError } from "next/dist/client/components/redirect";
import { isNotFoundError } from "next/dist/client/components/not-found";
import { journal } from "@/lib/journal";
import { mesurer } from "@/lib/perf/mesure";
import { requireFinance, requireRole, requireUser, type SessionUser } from "@/lib/session";
import { AccesRefuse, accueilDuRole, actionConnectePermise } from "@/lib/securite/permissions";
import { redirect } from "next/navigation";
import { fonctionRefuseePourAction } from "@/lib/acces/garde";
import { MESSAGE_FONCTION_NON_INCLUSE } from "@/lib/acces/fonctions";

/** Résultat uniforme d'une action (compatible avec les formulaires existants). */
export interface ResultatAction {
  ok: boolean;
  error?: string;
  id?: string;
  /**
   * L11-10 : erreurs par champ du formulaire (`name` → message), affichées SOUS le champ. Facultatif et en plus de
   * `error` (qui reste le message complet : anciens formulaires et MCP inchangés).
   */
  champs?: Record<string, string>;
}

/**
 * L11-10 : erreur liée à UN champ du formulaire, levée dans une action. `action()` la rend en
 * `{ ok:false, error: message, champs: { [champ]: message } }` (journalisée en avertissement, jamais « inattendue »).
 */
export class ErreurChamp extends Error {
  readonly champ: string;
  constructor(champ: string, message: string) {
    super(message);
    this.champ = champ;
    this.name = "ErreurChamp";
  }
}

export interface OptionsAction {
  /** Identifiant pour le journal, ex. « sous-traitants.supprimer ». */
  nom: string;
  /**
   * Qui peut l'appeler : liste de rôles (SUPERADMIN passe toujours), « finance » (SUPERADMIN/ADMIN/OFFICE,
   * comme requireFinance), « connecte » (tout utilisateur connecté, comme requireUser) ou « plateforme » (console de la
   * plateforme : rôle de plateforme SUPER_ADMIN, 2FA, 8 h — lib/console/garde.ts, module 13 R4).
   */
  roles: Role[] | "finance" | "connecte" | "plateforme";
}

async function verifierAcces(roles: OptionsAction["roles"], nom: string): Promise<SessionUser> {
  if (roles === "connecte") {
    const user = await requireUser();
    // Rôles de l'étape 0 (CHARGE_PROJET, COMPTABLE) et VENDEUR_PAP (plan 18) : seulement les actions « connecte » de
    // leur liste (lib/securite/permissions.ts), comme requireRole pour un rôle insuffisant (renvoi à l'accueil du rôle).
    if (!actionConnectePermise(user.role, nom)) {
      journal.warn(`[action] ${nom} refusée au rôle ${user.role} (utilisateur ${user.id})`);
      redirect(accueilDuRole(user.role));
    }
    return user;
  }
  if (roles === "plateforme") {
    const { verifierConsole } = await import("@/lib/console/garde");
    return verifierConsole(await requireUser());
  }
  if (roles === "finance") return requireFinance();
  return requireRole(...roles);
}

/** Traduit une erreur en message pour l'utilisateur (null = inattendue). */
export function messageErreurConnue(e: unknown): string | null {
  if (e instanceof AccesRefuse) return e.message;
  // Module 13 : fonction non incluse (R6), quota dépassé / espace plein (R9–R11) : message clair, jamais « inattendue ».
  const code = (e as { code?: string } | null)?.code;
  if (code === "FONCTION_NON_INCLUSE" || code === "QUOTA_DEPASSE" || code === "ESPACE_PLEIN") return (e as Error).message;
  if (e instanceof Prisma.PrismaClientKnownRequestError) {
    if (e.code === "P2025") return "Élément introuvable : il a peut-être déjà été supprimé. Rafraîchissez la page.";
    if (e.code === "P2002") return "Cet élément existe déjà (doublon).";
    if (e.code === "P2003") return "Impossible : cet élément est encore utilisé ailleurs (lien existant).";
  }
  return null;
}

export function action<A extends unknown[], R extends ResultatAction>(
  opts: OptionsAction,
  fabrique: () => ((user: SessionUser, ...args: A) => Promise<R>) | Promise<(user: SessionUser, ...args: A) => Promise<R>>,
): (...args: A) => Promise<R> {
  // En cas d'erreur, le résultat est { ok: false, error } : les champs propres à R (id, quoteId…) sont
  // alors absents — les appelants testent `ok` avant de les lire.
  return async (...args: A): Promise<R> => {
    const user = await verifierAcces(opts.roles, opts.nom);
    // Module 13 R6 : la fonction du domaine de l'action (lib/acces/fonctions.ts) doit être incluse dans l'accès de
    // l'organisation active — vérifié ICI, côté serveur, même si l'action est appelée directement.
    const refusee = await fonctionRefuseePourAction(opts.nom);
    if (refusee) {
      journal.warn(`[action] ${opts.nom} refusée : fonction ${refusee} non incluse (utilisateur ${user.id})`);
      return { ok: false, error: MESSAGE_FONCTION_NON_INCLUSE } as R;
    }
    // Session support (module 13 R16) : lecture seule = aucune action (le middleware refuse déjà la requête) ; sinon
    // l'action s'exécute avec l'identité réelle journalisée (plateforme + journal de l'entreprise).
    if (user.support) {
      const { journaliserPlateformeAuMieux } = await import("@/lib/console/journal");
      const s = user.support;
      const trace = { admin: { id: s.reelUid, name: s.reelNom }, orgCibleId: s.orgCibleId, ressource: "action", ressourceId: opts.nom };
      if (s.lectureSeule) {
        await journaliserPlateformeAuMieux({ ...trace, action: "SUPPORT_ACTION_REFUSEE", details: `Session ${s.id} (lecture seule)` });
        return { ok: false, error: "Session support en lecture seule : aucune modification permise." } as R;
      }
      await journaliserPlateformeAuMieux({ ...trace, action: "SUPPORT_ACTION", details: `Session ${s.id}, en tant que ${s.cibleNom}` });
      const { avecSupport } = await import("@/lib/console/support-contexte");
      return avecSupport(s, () => executer(user, args));
    }
    return executer(user, args);
  };

  async function executer(user: SessionUser, args: A): Promise<R> {
    // ⚠ Next compile la fabrique en fonction ASYNC (elle est enregistrée comme action) : elle renvoie une
    // promesse de la fonction, d'où le await. Appelée APRÈS le contrôle de rôle.
    const fn = await fabrique();
    try {
      // L10-01 : action lente journalisée (nom de l'action + durée + nombre de requêtes, jamais ses arguments).
      return await mesurer("action", opts.nom, () => fn(user, ...args));
    } catch (e) {
      if (isRedirectError(e) || isNotFoundError(e)) throw e;
      if (e instanceof ErreurChamp) {
        journal.warn(`[action] ${opts.nom} refusée : ${e.champ} — ${e.message}`);
        return { ok: false, error: e.message, champs: { [e.champ]: e.message } } as R;
      }
      const connu = messageErreurConnue(e);
      if (connu) {
        journal.warn(`[action] ${opts.nom} refusée : ${connu}`);
        return { ok: false, error: connu } as R;
      }
      journal.error(`[action] ${opts.nom} en échec (utilisateur ${user.id})`, e);
      return { ok: false, error: "Erreur inattendue — réessayez. Si ça persiste, prévenez l'admin." } as R;
    }
  }
}
