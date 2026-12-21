/**
 * « Ajout au projet <nom> / Nouveau projet » à la génération d'une soumission — règles PURES (testées).
 * Spéc : chantiers/fusion-projets/SPEC.md (choix à la génération) ; décisions de l'admin (passe 22) :
 *  1. projets proposés = projets ACTIFS du client (en pause = actif ; terminé, annulé, fusionné, archivé : non) ;
 *  2. ajout : remerciement simple existant à la signature, SANS nouveau dépôt, aucun courriel ni texto nouveau ;
 *  4. projet choisi fermé au moment de la signature → NOUVEAU projet + avis interne à l'admin (jamais au client) ;
 *  5. lead sans fiche client (même si son téléphone ressemble à celui d'un client) : aucun projet proposé.
 * Le choix est gardé à part (réglage `ajout-projet:<quoteId>`) et appliqué à la signature seulement : une soumission
 * BROUILLON / ENVOYÉE ne porte PAS de projectId (sinon ses relances s'arrêteraient, lib/actions/soumission-followup.ts).
 * Écriture : ajout-projet.ts.
 */

export const STATUTS_PROJET_ACTIFS = ["PLANIFIE", "EN_COURS", "EN_PAUSE"] as const;

/** Clé du réglage (AppSetting de l'organisation) qui garde le projet choisi pour une soumission. */
export const cleChoixProjet = (quoteId: string) => `ajout-projet:${quoteId}`;

export interface ProjetDuClient {
  id: string;
  name: string;
  status: string;
  clientId: string;
  archivedAt: Date | null;
}

export interface ProjetProposable {
  id: string;
  nom: string;
  statut: string;
}

/** Projet ouvert : planifié, en cours ou en pause, et pas archivé. PURE. */
export function projetActif(p: Pick<ProjetDuClient, "status" | "archivedAt">): boolean {
  return (STATUTS_PROJET_ACTIFS as readonly string[]).includes(p.status) && !p.archivedAt;
}

/**
 * Client du dossier d'une estimation : sa fiche client, sinon la fiche RELIÉE à son lead. Jamais deviné par le
 * téléphone ou le courriel (décision 5) : un lead sans fiche client n'a aucun projet proposé. PURE.
 */
export function clientDuDossier(estimationClientId: string | null, leadClientId: string | null): string | null {
  return estimationClientId ?? leadClientId ?? null;
}

/** Projets à proposer pour ce client (actifs, du client seulement). PURE. */
export function projetsProposables(projets: readonly ProjetDuClient[], clientId: string | null): ProjetProposable[] {
  if (!clientId) return [];
  return projets.filter((p) => p.clientId === clientId && projetActif(p)).map((p) => ({ id: p.id, nom: p.name, statut: p.status }));
}

/** Avis quand aucun choix explicite n'est fait : « ce client a déjà un projet actif : <nom> ». null = rien à dire. PURE. */
export function avisProjetActif(proposables: readonly ProjetProposable[]): string | null {
  if (!proposables.length) return null;
  const noms = proposables.slice(0, 5).map((p) => `« ${p.nom} »`).join(", ") + (proposables.length > 5 ? "…" : "");
  return proposables.length === 1
    ? `Ce client a déjà un projet actif : ${noms}. Sans choix, la signature ouvrira un NOUVEAU projet (choisir « Ajout au projet », ou projetId au connecteur, pour l'y ajouter).`
    : `Ce client a déjà des projets actifs : ${noms}. Sans choix, la signature ouvrira un NOUVEAU projet (choisir « Ajout au projet », ou projetId au connecteur, pour l'ajouter à l'un d'eux).`;
}

export type ChoixProjetLu = { ok: true; projetId: string | null; nouveauProjet: boolean } | { ok: false; erreur: string };

/** Lit `projetId` / `nouveauProjet` (écran ou connecteur). Les deux ensemble = contradiction. PURE. */
export function lireChoixProjet(a: { projetId?: unknown; nouveauProjet?: unknown }): ChoixProjetLu {
  const projetId = typeof a.projetId === "string" && a.projetId.trim() ? a.projetId.trim() : null;
  if (a.projetId != null && a.projetId !== "" && !projetId) return { ok: false, erreur: "projetId invalide : l'identifiant d'un projet actif du client." };
  const nouveauProjet = a.nouveauProjet === true;
  if (projetId && nouveauProjet) return { ok: false, erreur: "projetId et nouveauProjet ensemble : choisir l'un OU l'autre (ajout au projet, ou nouveau projet)." };
  return { ok: true, projetId, nouveauProjet };
}

const LIBELLE_STATUT: Record<string, string> = { TERMINE: "terminé", ANNULE: "annulé" };

/**
 * Le projet choisi peut-il recevoir la soumission ? `projet` null = introuvable dans l'organisation (vérifié par
 * exigerDansOrg avant). Message de refus, ou null si permis. PURE.
 */
export function refusProjetChoisi(projet: ProjetDuClient | null, clientId: string | null): string | null {
  if (!clientId) return "Cette estimation n'est reliée à aucune fiche client : impossible de l'ajouter à un projet existant (nouveau projet seulement). Rien n'a été généré.";
  if (!projet) return "Projet introuvable. Rien n'a été généré.";
  if (projet.clientId !== clientId) return `Le projet « ${projet.name} » n'est pas un projet de ce client. Rien n'a été généré.`;
  if (projet.archivedAt) return `Le projet « ${projet.name} » est archivé : choisir un projet actif ou un nouveau projet. Rien n'a été généré.`;
  if (!projetActif(projet)) return `Le projet « ${projet.name} » est ${LIBELLE_STATUT[projet.status] ?? "fermé"} : choisir un projet actif ou un nouveau projet. Rien n'a été généré.`;
  return null;
}

export type RaisonFerme = "TERMINE" | "ANNULE" | "ARCHIVE" | "FUSIONNE_OU_SUPPRIME" | "AUTRE_CLIENT";

export type DecisionSignature =
  | { type: "SANS_CHOIX" }
  | { type: "AJOUT"; projectId: string }
  | { type: "PROJET_FERME"; projectId: string; nomProjet: string | null; raison: RaisonFerme };

export interface EntreeSignature {
  /** Projet choisi à la génération (réglage), null = aucun choix. */
  choix: string | null;
  /** `Quote.projectId` au moment de la signature. */
  quoteProjectId: string | null;
  /** Client de la soumission (ou de son lead). */
  clientId: string | null;
  /** Projet choisi tel qu'il est maintenant ; null = introuvable (fusionné dans un autre, ou supprimé). */
  projet: ProjetDuClient | null;
}

/**
 * Que faire du choix à la signature (décision 4). Une soumission rattachée entre-temps à un AUTRE projet (changement
 * manuel) : ce rattachement l'emporte, le choix est ignoré. PURE.
 */
export function decisionALaSignature(e: EntreeSignature): DecisionSignature {
  if (!e.choix) return { type: "SANS_CHOIX" };
  if (e.quoteProjectId && e.quoteProjectId !== e.choix) return { type: "SANS_CHOIX" };
  const ferme = (raison: RaisonFerme): DecisionSignature => ({ type: "PROJET_FERME", projectId: e.choix!, nomProjet: e.projet?.name ?? null, raison });
  if (!e.projet) return ferme("FUSIONNE_OU_SUPPRIME");
  if (!e.clientId || e.projet.clientId !== e.clientId) return ferme("AUTRE_CLIENT");
  if (e.projet.status === "TERMINE") return ferme("TERMINE");
  if (e.projet.status === "ANNULE") return ferme("ANNULE");
  if (e.projet.archivedAt || !projetActif(e.projet)) return ferme("ARCHIVE");
  return { type: "AJOUT", projectId: e.choix };
}

const RAISON: Record<RaisonFerme, string> = {
  TERMINE: "est terminé",
  ANNULE: "est annulé",
  ARCHIVE: "est archivé",
  FUSIONNE_OU_SUPPRIME: "n'existe plus (fusionné dans un autre ou supprimé)",
  AUTRE_CLIENT: "n'est plus celui du client de la soumission",
};

/** Avis INTERNE (l'admin / cloche) : projet choisi fermé → nouveau projet ouvert. PURE. */
export function avisProjetFerme(numero: string, d: Extract<DecisionSignature, { type: "PROJET_FERME" }>): string {
  const nom = d.nomProjet ? `« ${d.nomProjet} »` : "choisi";
  return `📋 ${numero} signée : devait s'ajouter au projet ${nom}, mais ce projet ${RAISON[d.raison]}. Un NOUVEAU projet est ouvert à la place (à fusionner au besoin).`;
}
