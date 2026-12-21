/**
 * Compte GLOBAL partagé entre entreprises (audit « 2e organisation », C1/C2 ; décision du propriétaire 2026-12-19).
 *
 * La table User est commune à toutes les entreprises : UN mot de passe par personne. Seuls le TITULAIRE et la
 * PLATEFORME changent le mot de passe, le nom, le courriel ou User.active d'un compte PARTAGÉ (membre, actif ou
 * ancien, d'une AUTRE entreprise, ou compte de la plateforme). L'administrateur d'une entreprise n'agit alors que sur
 * l'appartenance dans SA compagnie (rôle, accès actif / retiré). Un compte qui n'appartient qu'à sa compagnie (tous
 * les employés de Exemple aujourd'hui) : pouvoirs inchangés.
 *
 * Règles PURES (testées dans compte-partage.test.ts) ; la lecture en base est dans membres.ts (comptePartage).
 */

export interface AppartenanceCompte {
  organizationId: string;
  actif: boolean;
  /**
   * Appartenance INACTIVE créée par une invitation jamais acceptée (jetons d'invitation de cette entreprise, aucun
   * utilisé) : la personne n'y a jamais été membre, elle ne rend donc pas le compte partagé (sinon n'importe quelle
   * entreprise retirerait à Exemple la gestion de son employé en l'invitant).
   */
  invitationEnAttente: boolean;
}

/** Partagé = rôle de plateforme, ou appartenance (active ou ancienne, hors invitation en attente) dans une AUTRE entreprise. */
export function estComptePartage(c: { platformRole: unknown; appartenances: AppartenanceCompte[] }, organizationId: string): boolean {
  if (c.platformRole) return true;
  return c.appartenances.some((a) => a.organizationId !== organizationId && (a.actif || !a.invitationEnAttente));
}

/** Champs du compte GLOBAL (table User). */
export type ChampCompte = "motDePasse" | "nom" | "courriel" | "compteActif";

/**
 * Qui peut modifier un champ du compte global : la plateforme, le titulaire lui-même, ou l'administrateur de
 * l'entreprise si le compte n'appartient qu'à elle. (Les droits de rôle — canEditUser — restent vérifiés à part.)
 */
export function peutModifierCompteGlobal(acteur: { id: string; plateforme?: boolean }, cible: { id: string; partage: boolean }): boolean {
  return !!acteur.plateforme || acteur.id === cible.id || !cible.partage;
}

const LIBELLE: Record<ChampCompte, string> = {
  motDePasse: "son mot de passe",
  nom: "son nom",
  courriel: "son courriel",
  compteActif: "son compte",
};

/** Message rendu à l'administrateur quand le champ appartient au titulaire. */
export function messageComptePartage(champ: ChampCompte): string {
  return `Ce compte est partagé avec une autre entreprise : la personne change elle-même ${LIBELLE[champ]}.`;
}

/**
 * Appartenance inactive = invitation en attente si l'entreprise a émis au moins un jeton d'invitation pour ce compte
 * et qu'aucun n'a été utilisé (jamais acceptée). Sans jeton (ancien membre désactivé) ou jeton utilisé : ancien membre.
 */
export function estInvitationEnAttente(m: { actif: boolean }, jetons: { utiliseLe: Date | null }[]): boolean {
  return !m.actif && jetons.length > 0 && jetons.every((j) => !j.utiliseLe);
}
