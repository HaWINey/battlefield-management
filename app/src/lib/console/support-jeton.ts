/**
 * Session support « Se connecter en tant que » (module 13 R16) — transformations PURES du jeton (JWT) d'Auth.js, sans
 * base ni Next : utilisables par le middleware (Edge) et par auth.ts (Node). Testées par support-jeton.test.ts.
 *
 * Pendant une session support, le jeton porte l'identité de la CIBLE (uid, rôle, organisation) et, dans `support`,
 * l'identité RÉELLE pour la restaurer : à la fin demandée (route /api/plateforme/support/fin) OU dès l'expiration
 * (vérifiée à CHAQUE lecture du jeton, voir auth.config.ts : aucune requête ne peut dépasser l'heure de fin).
 */

export interface SupportJeton {
  /** PlatformSession.id */
  id: string;
  /** Identité réelle (personnel de la plateforme). */
  reelUid: string;
  reelNom: string;
  reelCourriel: string | null;
  reelRole: string;
  reelOrgId: string | null;
  reelConnecteLe: number | null;
  /** Session réelle = compte de la PLATEFORME (console seulement) : remis à la fin de la session support. */
  reelPlateforme?: boolean;
  /** Cible (affichée dans le bandeau). */
  cibleNom: string;
  orgCibleId: string;
  orgCibleNom: string;
  lectureSeule: boolean;
  /** ms */
  expireLe: number;
}

/** Champs du jeton manipulés ici (les autres passent tels quels). */
export interface JetonSupportable {
  uid?: string;
  role?: string;
  orgId?: string;
  name?: string | null;
  email?: string | null;
  doit2fa?: boolean;
  connecteLe?: number;
  support?: SupportJeton;
  [cle: string]: unknown;
}

export interface CibleSupport {
  sessionId: string;
  expireLe: Date;
  lectureSeule: boolean;
  cible: { id: string; nom: string; courriel: string; role: string };
  organisation: { id: string; nom: string };
  reelNom: string;
}

/** Bascule le jeton vers la cible. Refuse (null) un jeton déjà en session support ou sans identité. */
export function appliquerSupport<T extends JetonSupportable>(jeton: T, c: CibleSupport): T | null {
  if (jeton.support || typeof jeton.uid !== "string" || !jeton.uid) return null;
  const support: SupportJeton = {
    id: c.sessionId,
    reelUid: jeton.uid,
    reelNom: c.reelNom,
    reelCourriel: jeton.email ?? null,
    reelRole: jeton.role ?? "",
    reelOrgId: jeton.orgId ?? null,
    reelConnecteLe: typeof jeton.connecteLe === "number" ? jeton.connecteLe : null,
    reelPlateforme: jeton.plateforme === true,
    cibleNom: c.cible.nom,
    orgCibleId: c.organisation.id,
    orgCibleNom: c.organisation.nom,
    lectureSeule: c.lectureSeule,
    expireLe: c.expireLe.getTime(),
  };
  // Sans « plateforme » pendant la session : sinon le middleware renvoie /dashboard vers /admin, que la console refuse
  // en session support → boucle de redirections.
  const { plateforme: _p, ...base } = jeton;
  void _p;
  return {
    ...(base as T),
    uid: c.cible.id,
    role: c.cible.role,
    orgId: c.organisation.id,
    name: c.cible.nom,
    email: c.cible.courriel,
    doit2fa: false,
    support,
  };
}

/** Rend l'identité réelle (fin de session). Jeton sans session support : inchangé. */
export function restaurerIdentite<T extends JetonSupportable>(jeton: T): T {
  const s = jeton.support;
  if (!s) return jeton;
  const { support: _retire, ...reste } = jeton;
  void _retire;
  const r = { ...reste, uid: s.reelUid, role: s.reelRole, name: s.reelNom, email: s.reelCourriel, doit2fa: false } as T;
  if (s.reelOrgId) r.orgId = s.reelOrgId;
  else delete r.orgId;
  if (s.reelConnecteLe !== null) r.connecteLe = s.reelConnecteLe;
  if (s.reelPlateforme) (r as JetonSupportable).plateforme = true;
  return r;
}

/** Session support expirée → identité réelle ; sinon inchangé. Appelée à chaque lecture du jeton. */
export function expirerSupport<T extends JetonSupportable>(jeton: T, maintenant = Date.now()): T {
  if (jeton.support && !(jeton.support.expireLe > maintenant)) return restaurerIdentite(jeton);
  return jeton;
}

/** Méthodes qui n'écrivent pas. */
const LECTURE = new Set(["GET", "HEAD", "OPTIONS"]);

/** Chemins d'écriture toujours permis en session support : fin de session et Auth.js (déconnexion). */
export const ECRITURES_PERMISES_EN_SUPPORT = ["/api/plateforme/support/fin", "/api/auth/"];

/**
 * Lecture seule (R16) : toute écriture (POST/PUT/PATCH/DELETE vers une page = action serveur, ou vers une API) est
 * refusée, sauf la fin de session et Auth.js.
 */
export function ecritureRefuseeEnSupport(support: { lectureSeule: boolean } | null | undefined, methode: string, chemin: string): boolean {
  if (!support?.lectureSeule) return false;
  if (LECTURE.has(methode.toUpperCase())) return false;
  return !ECRITURES_PERMISES_EN_SUPPORT.some((p) => (p.endsWith("/") ? chemin.startsWith(p) : chemin === p));
}

/** Ce que la session (côté navigateur et serveur) montre d'une session support : bandeau et garde. */
export interface SupportSession {
  id: string;
  reelUid: string;
  reelNom: string;
  cibleNom: string;
  orgCibleId: string;
  orgCibleNom: string;
  lectureSeule: boolean;
  expireLe: number;
}

export function supportPourSession(s: SupportJeton | undefined): SupportSession | undefined {
  if (!s) return undefined;
  return { id: s.id, reelUid: s.reelUid, reelNom: s.reelNom, cibleNom: s.cibleNom, orgCibleId: s.orgCibleId, orgCibleNom: s.orgCibleNom, lectureSeule: s.lectureSeule, expireLe: s.expireLe };
}
