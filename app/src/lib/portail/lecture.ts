/**
 * LECTURES du portail des sous-traitants — UNIQUEMENT des vues du schéma « portail »
 * (rôle Postgres en lecture seule, voir lib/portail/db.ts et app/prisma/portail/portail-base.sql).
 *
 * Règles (vérifiées par lib/portail/sources.test.ts) :
 *  - chaque FROM / JOIN vise une vue « portail.* » ; jamais une table du CRM ;
 *  - aucune colonne hors liste blanche n'existe dans ces vues (budget, prix internes, heures prévues…) ;
 *  - toute lecture passe par lirePortail(uid, …) : les vues filtrent sur le compte connecté.
 */
import { Prisma } from "@prisma/client";
import { lirePortail, type ComptePortail } from "./db";

const sql = Prisma.sql;

export interface ProjetPortail {
  id: string;
  nom: string;
  adresse: string | null;
  ville: string | null;
  date_debut: Date | null;
  date_fin: Date | null;
  heure_arrivee: string;
  statut: string;
  dossier_id: string | null;
}

export interface TachePortail {
  id: string;
  projet_id: string;
  nom: string;
  date_debut: Date;
  date_fin: Date;
  progression: number;
  jalon: boolean;
}

export interface PrecedentePortail {
  tache_id: string;
  nom: string;
  date_fin: Date;
  faite: boolean;
}

export interface DeclarationPortail {
  id: string;
  tache_id: string;
  progression: number;
  terminee: boolean;
  note: string | null;
  statut: "EN_ATTENTE" | "APPROUVEE" | "REFUSEE";
  cree_le: Date;
  decide_le: Date | null;
  motif_refus: string | null;
}

export interface DossierPortail {
  id: string;
  nom: string;
  parent_id: string | null;
  projet_id: string;
  profondeur: number;
}

export interface DocumentPortail {
  id: string;
  nom: string;
  type: string | null;
  taille: number | null;
  cree_le: Date;
  dossier_id: string;
  projet_id: string;
}

export interface PunchPortail {
  id: string;
  description: string;
  statut: string;
  cree_le: Date;
}

export interface FicheResume {
  id: string;
  nom: string;
  type: string;
  mesure_le: Date | null;
}

export interface EnvoiPortail {
  id: string;
  nom: string;
  cree_le: Date;
}

export interface SignalementPortail {
  id: string;
  projet_id: string;
  titre: string;
  statut: string;
  cree_le: Date;
  resolu_le: Date | null;
}

export interface MessagePortail {
  id: string;
  signalement_id: string;
  de_operatrice: boolean;
  texte: string;
  cree_le: Date;
}

/** Le compte (actif, lié à un sous-traitant) ou null. */
export async function lireCompte(uid: string): Promise<ComptePortail | null> {
  return lirePortail(uid, async (l) => l.compte);
}

export interface Accueil {
  compte: ComptePortail;
  sousTraitant: { nom: string; contact: string | null; specialite: string } | null;
  projets: (ProjetPortail & { nb_taches: number })[];
}

export async function accueil(uid: string): Promise<Accueil | null> {
  return lirePortail(uid, async ({ compte, q }) => {
    const [st] = await q<{ nom: string; contact: string | null; specialite: string }>(
      sql`SELECT nom, contact, specialite FROM portail.sous_traitant`,
    );
    const projets = await q<ProjetPortail & { nb_taches: number }>(sql`
      SELECT p.id, p.nom, p.adresse, p.ville, p.date_debut, p.date_fin, p.heure_arrivee, p.statut, p.dossier_id,
             (SELECT count(*)::int FROM portail.tache t WHERE t.projet_id = p.id) AS nb_taches
      FROM portail.projet p ORDER BY p.date_debut NULLS LAST, p.nom`);
    return { compte, sousTraitant: st ?? null, projets };
  });
}

export interface DetailProjet {
  compte: ComptePortail;
  projet: ProjetPortail;
  taches: (TachePortail & { precedentes: PrecedentePortail[]; declarations: DeclarationPortail[] })[];
  dossiers: DossierPortail[];
  documents: DocumentPortail[];
  fiches: FicheResume[];
  punch: PunchPortail[];
  envois: EnvoiPortail[];
  signalements: SignalementPortail[];
}

/** Tout ce que le sous-traitant voit d'UN projet attitré ; null si le projet ne lui est pas attitré. */
export async function detailProjet(uid: string, projetId: string): Promise<DetailProjet | null> {
  const r = await lirePortail(uid, async ({ compte, q }) => {
    const [projet] = await q<ProjetPortail>(sql`
      SELECT id, nom, adresse, ville, date_debut, date_fin, heure_arrivee, statut, dossier_id
      FROM portail.projet WHERE id = ${projetId}`);
    if (!projet) return null;
    const [taches, precedentes, declarations, dossiers, documents, fiches, punch, envois, signalements] = await Promise.all([
      q<TachePortail>(sql`SELECT id, projet_id, nom, date_debut, date_fin, progression, jalon
                          FROM portail.tache WHERE projet_id = ${projetId} ORDER BY date_debut, ordre`),
      q<PrecedentePortail>(sql`SELECT tp.tache_id, tp.nom, tp.date_fin, tp.faite FROM portail.tache_precedente tp
                               JOIN portail.tache t ON t.id = tp.tache_id WHERE t.projet_id = ${projetId}`),
      q<DeclarationPortail>(sql`SELECT d.id, d.tache_id, d.progression, d.terminee, d.note, d.statut, d.cree_le, d.decide_le, d.motif_refus
                                FROM portail.declaration d JOIN portail.tache t ON t.id = d.tache_id
                                WHERE t.projet_id = ${projetId} ORDER BY d.cree_le DESC`),
      q<DossierPortail>(sql`SELECT id, nom, parent_id, projet_id, profondeur FROM portail.dossier
                            WHERE projet_id = ${projetId} ORDER BY profondeur, nom`),
      q<DocumentPortail>(sql`SELECT id, nom, type, taille, cree_le, dossier_id, projet_id FROM portail.document
                             WHERE projet_id = ${projetId} ORDER BY nom`),
      q<FicheResume>(sql`SELECT id, nom, type, mesure_le FROM portail.fiche WHERE projet_id = ${projetId} ORDER BY nom`),
      q<PunchPortail>(sql`SELECT id, description, statut, cree_le FROM portail.punch WHERE projet_id = ${projetId} ORDER BY cree_le`),
      q<EnvoiPortail>(sql`SELECT id, nom, cree_le FROM portail.envoi WHERE projet_id = ${projetId} ORDER BY cree_le DESC`),
      q<SignalementPortail>(sql`SELECT id, projet_id, titre, statut, cree_le, resolu_le FROM portail.signalement
                                WHERE projet_id = ${projetId} ORDER BY cree_le DESC`),
    ]);
    return {
      compte,
      projet,
      taches: taches.map((t) => ({
        ...t,
        precedentes: precedentes.filter((p) => p.tache_id === t.id),
        declarations: declarations.filter((d) => d.tache_id === t.id),
      })),
      dossiers,
      documents,
      fiches,
      punch,
      envois,
      signalements,
    };
  });
  return r ?? null;
}

/** Document du DOSSIER ATTITRÉ d'un projet attitré (avec son nom interne pour le servir) ; sinon null. */
export async function documentAttitre(
  uid: string,
  documentId: string,
): Promise<{ compte: ComptePortail; nom: string; type: string | null; chemin: string; projet_id: string } | null> {
  const r = await lirePortail(uid, async ({ compte, q }) => {
    const [d] = await q<{ nom: string; type: string | null; chemin: string; projet_id: string }>(
      sql`SELECT nom, type, chemin, projet_id FROM portail.document WHERE id = ${documentId}`,
    );
    return d ? { compte, ...d } : null;
  });
  return r ?? null;
}

/** Projet attitré (pour valider une écriture) ; null sinon. */
export async function projetAttitre(uid: string, projetId: string): Promise<{ compte: ComptePortail; projet: ProjetPortail } | null> {
  const r = await lirePortail(uid, async ({ compte, q }) => {
    const [projet] = await q<ProjetPortail>(sql`
      SELECT id, nom, adresse, ville, date_debut, date_fin, heure_arrivee, statut, dossier_id
      FROM portail.projet WHERE id = ${projetId}`);
    return projet ? { compte, projet } : null;
  });
  return r ?? null;
}

/** UNE de ses tâches (sur un projet attitré) ; null sinon. */
export async function tacheAMoi(uid: string, tacheId: string): Promise<{ compte: ComptePortail; tache: TachePortail } | null> {
  const r = await lirePortail(uid, async ({ compte, q }) => {
    const [tache] = await q<TachePortail>(sql`
      SELECT id, projet_id, nom, date_debut, date_fin, progression, jalon FROM portail.tache WHERE id = ${tacheId}`);
    return tache ? { compte, tache } : null;
  });
  return r ?? null;
}

/** UNE de SES photos (envoyée par CE compte, sur un projet attitré à attribution active) ; sinon null. */
export async function monEnvoi(
  uid: string,
  documentId: string,
): Promise<{ compte: ComptePortail; nom: string; type: string | null; chemin: string; projet_id: string } | null> {
  const r = await lirePortail(uid, async ({ compte, q }) => {
    const [d] = await q<{ nom: string; type: string | null; chemin: string; projet_id: string }>(
      sql`SELECT nom, type, chemin, projet_id FROM portail.envoi WHERE id = ${documentId}`,
    );
    return d ? { compte, ...d } : null;
  });
  return r ?? null;
}

/** Nombre de photos envoyées depuis `depuis` (plafond quotidien). */
export async function envoisDepuis(uid: string, depuis: Date): Promise<number | null> {
  return lirePortail(uid, async ({ q }) => {
    const [r] = await q<{ n: number }>(sql`SELECT count(*)::int AS n FROM portail.envoi WHERE cree_le >= ${depuis}`);
    return r?.n ?? 0;
  });
}

// ── Fiches de mesures ────────────────────────────────────────────────────────────────────────

export interface LigneFiche {
  id: string;
  projet_id: string;
  type: string;
  nom: string;
  hauteur_plafond_mm: number | null;
  hauteur_plafond_etat: string;
  mesure_le: Date | null;
}
export interface LigneMur {
  id: string;
  ordre: number;
  direction: string;
  longueur_mm: number | null;
  longueur_etat: string;
  nom: string | null;
}
export interface LigneElement {
  id: string;
  variante_id: string | null;
  type: string;
  nom: string | null;
  mur_id: string | null;
  position_mm: number | null;
  position_etat: string;
  coin: string | null;
  relation: string | null;
  reference_id: string | null;
  x_mm: number | null;
  y_mm: number | null;
  xy_etat: string;
  rotation: number | null;
  largeur_mm: number | null;
  largeur_etat: string;
  profondeur_mm: number | null;
  profondeur_etat: string;
  hauteur_mm: number | null;
  hauteur_etat: string;
  hauteur_sol_mm: number | null;
  hauteur_sol_etat: string;
}
export interface LigneVariante {
  id: string;
  nom: string;
  ordre: number;
  partir_de_zero: boolean;
  fini_armoires: string | null;
  fini_comptoir: string | null;
  fini_plancher: string | null;
}

export interface DonneesFiche {
  compte: ComptePortail;
  fiche: LigneFiche;
  projetNom: string;
  murs: LigneMur[];
  elements: LigneElement[];
  variantes: LigneVariante[];
  mursRetires: { variante_id: string; mur_id: string }[];
  elementsRetires: { variante_id: string; element_id: string }[];
}

export async function donneesFiche(uid: string, ficheId: string): Promise<DonneesFiche | null> {
  const r = await lirePortail(uid, async ({ compte, q }) => {
    const [fiche] = await q<LigneFiche>(sql`
      SELECT id, projet_id, type, nom, hauteur_plafond_mm, hauteur_plafond_etat, mesure_le FROM portail.fiche WHERE id = ${ficheId}`);
    if (!fiche) return null;
    const [[projet], murs, elements, variantes, mursRetires, elementsRetires] = await Promise.all([
      q<{ nom: string }>(sql`SELECT nom FROM portail.projet WHERE id = ${fiche.projet_id}`),
      q<LigneMur>(sql`SELECT id, ordre, direction, longueur_mm, longueur_etat, nom FROM portail.mur WHERE fiche_id = ${ficheId} ORDER BY ordre`),
      q<LigneElement>(sql`SELECT id, variante_id, type, nom, mur_id, position_mm, position_etat, coin, relation, reference_id,
                                 x_mm, y_mm, xy_etat, rotation, largeur_mm, largeur_etat, profondeur_mm, profondeur_etat,
                                 hauteur_mm, hauteur_etat, hauteur_sol_mm, hauteur_sol_etat
                          FROM portail.element WHERE fiche_id = ${ficheId} ORDER BY id`),
      q<LigneVariante>(sql`SELECT id, nom, ordre, partir_de_zero, fini_armoires, fini_comptoir, fini_plancher
                           FROM portail.variante WHERE fiche_id = ${ficheId} ORDER BY ordre`),
      q<{ variante_id: string; mur_id: string }>(sql`SELECT r.variante_id, r.mur_id FROM portail.variante_mur_retire r
                                                     JOIN portail.variante v ON v.id = r.variante_id WHERE v.fiche_id = ${ficheId}`),
      q<{ variante_id: string; element_id: string }>(sql`SELECT r.variante_id, r.element_id FROM portail.variante_element_retire r
                                                         JOIN portail.variante v ON v.id = r.variante_id WHERE v.fiche_id = ${ficheId}`),
    ]);
    return { compte, fiche, projetNom: projet?.nom ?? "", murs, elements, variantes, mursRetires, elementsRetires };
  });
  return r ?? null;
}

// ── Conformité, prix, signalements ───────────────────────────────────────────────────────────

export interface ConformitePortail {
  id: string;
  type: "RBQ" | "CNESST" | "ASSURANCE";
  numero: string | null;
  assureur: string | null;
  expire_le: Date | null;
  statut: "A_VERIFIER" | "VALIDE" | "REFUSE";
  motif_refus: string | null;
  cree_le: Date;
}

export async function mesConformites(uid: string): Promise<{ compte: ComptePortail; pieces: ConformitePortail[] } | null> {
  return lirePortail(uid, async ({ compte, q }) => ({
    compte,
    pieces: await q<ConformitePortail>(sql`SELECT id, type, numero, assureur, expire_le, statut, motif_refus, cree_le
                                           FROM portail.conformite ORDER BY cree_le DESC`),
  }));
}

export interface PrixPortail {
  id: string;
  libelle: string;
  unite: string;
  prix: number | null;
  prix_min: number | null;
  prix_max: number | null;
  note: string | null;
  statut: string;
  cree_le: Date;
}

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

export async function mesPrix(uid: string): Promise<{ compte: ComptePortail; prix: PrixPortail[] } | null> {
  return lirePortail(uid, async ({ compte, q }) => {
    const lignes = await q<PrixPortail>(sql`SELECT id, libelle, unite, prix, prix_min, prix_max, note, statut, cree_le
                                            FROM portail.prix ORDER BY cree_le DESC`);
    return { compte, prix: lignes.map((p) => ({ ...p, prix: num(p.prix), prix_min: num(p.prix_min), prix_max: num(p.prix_max) })) };
  });
}

/** Un de SES signalements (projet encore attitré) avec ses messages ; null sinon. */
export async function signalementAMoi(
  uid: string,
  signalementId: string,
): Promise<{ compte: ComptePortail; signalement: SignalementPortail; messages: MessagePortail[] } | null> {
  const r = await lirePortail(uid, async ({ compte, q }) => {
    const [signalement] = await q<SignalementPortail>(sql`
      SELECT id, projet_id, titre, statut, cree_le, resolu_le FROM portail.signalement WHERE id = ${signalementId}`);
    if (!signalement) return null;
    const messages = await q<MessagePortail>(sql`
      SELECT id, signalement_id, de_operatrice, texte, cree_le FROM portail.signalement_message
      WHERE signalement_id = ${signalementId} ORDER BY cree_le`);
    return { compte, signalement, messages };
  });
  return r ?? null;
}
