/**
 * Vidéothèque de l'entreprise (2026-11-30, demande de l'admin) — partie PURE (testée dans modele.test.ts).
 *
 * Pour chacun des 3 MOMENTS (avant la première rencontre ; avant le début des travaux ; après les travaux) et chacun des
 * 2 TYPES de projet (intérieur ; terrassement / extérieur), une « case » dit QUELLE vidéo part au client : un document
 * vidéo de Fichiers (servi par notre page signée, lectures comptées) ou un lien externe (YouTube…, ouvertures comptées),
 * un titre, et si la case est active. Case vide ou inactive = rien n'est envoyé pour ce cas (aucun repli sur l'autre type).
 *
 * Type inconnu → INTERIEUR (voir typeDepuis). Reprise de l'existant (plan 21) : sans vidéothèque enregistrée, la vidéo
 * « Préparer notre première rencontre » (`rencontre:video`) remplit la case « avant la rencontre » des DEUX types.
 *
 * Enregistrée en JSON dans le réglage de l'organisation `videotheque` (lib/reglages.ts) : aucune variable d'environnement.
 */

export const MOMENTS_VIDEO = ["AVANT_RENCONTRE", "AVANT_TRAVAUX", "APRES_TRAVAUX"] as const;
export type MomentVideo = (typeof MOMENTS_VIDEO)[number];
export const TYPES_PROJET_VIDEO = ["INTERIEUR", "EXTERIEUR"] as const;
export type TypeProjetVideo = (typeof TYPES_PROJET_VIDEO)[number];

export const LIBELLE_MOMENT: Record<MomentVideo, string> = {
  AVANT_RENCONTRE: "Avant la première rencontre",
  AVANT_TRAVAUX: "Avant le début des travaux",
  APRES_TRAVAUX: "Après les travaux",
};
export const LIBELLE_TYPE: Record<TypeProjetVideo, string> = {
  INTERIEUR: "Intérieur",
  EXTERIEUR: "Terrassement / extérieur",
};

export const CLE_VIDEOTHEQUE = "videotheque";
export const JOURS_AVANT_DEBUT_DEFAUT = 3;
export const JOURS_AVANT_DEBUT_MAX = 20;
/** Après les travaux : jours OUVRABLES après le passage à « Terminé » (spec VID phase 3 : 0 à 7, défaut 1). */
export const JOURS_APRES_FIN_DEFAUT = 1;
export const JOURS_APRES_FIN_MAX = 7;

export interface CaseVideo {
  /** Document vidéo de Fichiers (prioritaire sur `url`). */
  documentId: string | null;
  /** Lien externe (https://…), si aucun document. */
  url: string | null;
  /** Image d'aperçu (document image de Fichiers), facultative. */
  posterId: string | null;
  titre: string;
  actif: boolean;
  /** Instant (ISO) où la case est devenue active : borne des envois « après les travaux » (jamais d'anciens projets). */
  actifDepuis: string | null;
}

export type CleCase = `${MomentVideo}:${TypeProjetVideo}`;
export const cleCase = (m: MomentVideo, t: TypeProjetVideo): CleCase => `${m}:${t}`;

export interface Videotheque {
  cases: Partial<Record<CleCase, CaseVideo>>;
  /** Avant les travaux : jours OUVRABLES avant le début prévu du projet. */
  joursAvantDebut: number;
  /** Après les travaux : jours OUVRABLES après le passage à « Terminé ». */
  joursApresFin: number;
}

export const TITRE_DEFAUT: Record<MomentVideo, string> = {
  AVANT_RENCONTRE: "Préparer notre première rencontre",
  AVANT_TRAVAUX: "Préparer le début de vos travaux",
  APRES_TRAVAUX: "Vos travaux sont terminés",
};

export const estMoment = (v: unknown): v is MomentVideo => typeof v === "string" && (MOMENTS_VIDEO as readonly string[]).includes(v);
export const estTypeProjet = (v: unknown): v is TypeProjetVideo => typeof v === "string" && (TYPES_PROJET_VIDEO as readonly string[]).includes(v);

const texte = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
const ouNul = (v: unknown, max = 200): string | null => texte(v, max) || null;

/** Lien externe accepté : http(s) seulement (jamais javascript:, data:…). */
export function urlValide(v: unknown): string | null {
  const s = texte(v, 500);
  if (!s) return null;
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export function borneJoursApres(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v);
  if (v === undefined || v === null || v === "" || !Number.isFinite(n)) return JOURS_APRES_FIN_DEFAUT;
  return Math.max(0, Math.min(JOURS_APRES_FIN_MAX, Math.round(n)));
}

export function borneJours(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return JOURS_AVANT_DEBUT_DEFAUT;
  return Math.max(0, Math.min(JOURS_AVANT_DEBUT_MAX, Math.round(n)));
}

/** Case propre (valeurs bornées) ; null si l'entrée n'est pas un objet. */
export function caseValide(v: unknown, moment: MomentVideo): CaseVideo | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  return {
    documentId: ouNul(o.documentId, 60),
    url: urlValide(o.url),
    posterId: ouNul(o.posterId, 60),
    titre: texte(o.titre, 120) || TITRE_DEFAUT[moment],
    actif: o.actif === true,
    actifDepuis: typeof o.actifDepuis === "string" && !Number.isNaN(Date.parse(o.actifDepuis)) ? o.actifDepuis : null,
  };
}

/**
 * Lit le JSON enregistré. `ancienne` : vidéo du plan 21 (`rencontre:video` / `rencontre:poster`), utilisée seulement
 * quand aucune vidéothèque n'a encore été enregistrée (reprise sans régression).
 */
export function lireVideotheque(json: string | null | undefined, ancienne: { videoId: string | null; posterId: string | null } = { videoId: null, posterId: null }): Videotheque {
  let brut: unknown = null;
  try {
    brut = json ? JSON.parse(json) : null;
  } catch {
    brut = null;
  }
  if (!brut || typeof brut !== "object") {
    const cases: Videotheque["cases"] = {};
    if (ancienne.videoId) {
      for (const t of TYPES_PROJET_VIDEO) {
        cases[cleCase("AVANT_RENCONTRE", t)] = { documentId: ancienne.videoId, url: null, posterId: ancienne.posterId, titre: TITRE_DEFAUT.AVANT_RENCONTRE, actif: true, actifDepuis: null };
      }
    }
    return { cases, joursAvantDebut: JOURS_AVANT_DEBUT_DEFAUT, joursApresFin: JOURS_APRES_FIN_DEFAUT };
  }
  const o = brut as { cases?: Record<string, unknown>; joursAvantDebut?: unknown; joursApresFin?: unknown };
  const cases: Videotheque["cases"] = {};
  for (const m of MOMENTS_VIDEO)
    for (const t of TYPES_PROJET_VIDEO) {
      const c = caseValide(o.cases?.[cleCase(m, t)], m);
      if (c) cases[cleCase(m, t)] = c;
    }
  return { cases, joursAvantDebut: o.joursAvantDebut === undefined ? JOURS_AVANT_DEBUT_DEFAUT : borneJours(o.joursAvantDebut), joursApresFin: borneJoursApres(o.joursApresFin) };
}

/** Case modifiée : `actifDepuis` posé quand elle devient active, gardé tant qu'elle le reste, retiré sinon. */
export function remplacerCase(vt: Videotheque, moment: MomentVideo, type: TypeProjetVideo, entree: Omit<CaseVideo, "actifDepuis">, maintenant = new Date()): Videotheque {
  const avant = vt.cases[cleCase(moment, type)];
  const c = caseValide({ ...entree, actifDepuis: null }, moment) as CaseVideo;
  const servable = !!(c.documentId || c.url);
  c.actif = c.actif && servable;
  c.actifDepuis = c.actif ? (avant?.actif && avant.actifDepuis ? avant.actifDepuis : maintenant.toISOString()) : null;
  return { ...vt, cases: { ...vt.cases, [cleCase(moment, type)]: c } };
}

/** Une case envoyable : active et avec une vidéo (document ou lien). */
export const caseEnvoyable = (c: CaseVideo | null | undefined): c is CaseVideo => !!c && c.actif && !!(c.documentId || c.url);

/**
 * Vidéo à envoyer pour ce moment et ce type. Type inconnu (null) → INTERIEUR. Case vide ou inactive → null (rien).
 */
export function choisirCase(vt: Videotheque, moment: MomentVideo, type: TypeProjetVideo | null): { type: TypeProjetVideo; case: CaseVideo } | null {
  const t: TypeProjetVideo = type ?? "INTERIEUR";
  const c = vt.cases[cleCase(moment, t)];
  return caseEnvoyable(c) ? { type: t, case: c } : null;
}

// --- Intérieur ou terrassement ----------------------------------------------------------------------------------

/**
 * Correspondance EXPLICITE (phase 3 du spec VID) entre ce que le CRM sait d'un dossier et le type de vidéo. Testée
 * valeur par valeur dans modele.test.ts. Un code absent de ces tables = inconnu (→ INTERIEUR + tâche « Type de projet
 * inconnu »), sauf s'il contient un mot de terrain de MOTS_EXTERIEUR (catégories personnalisées d'une autre entreprise).
 */
export const TYPE_PAR_CATEGORIE: Readonly<Record<string, TypeProjetVideo>> = {
  TERRASSEMENT: "EXTERIEUR",
  CUISINE: "INTERIEUR",
  SALLE_DE_BAIN: "INTERIEUR",
  AUTRE_INTERIEUR: "INTERIEUR",
};
export const TYPE_PAR_SOUMISSION: Readonly<Record<string, TypeProjetVideo>> = {
  EXTERIEUR: "EXTERIEUR",
  RENOVATION_INTERIEURE: "INTERIEUR",
};
/** Secteur du projet (enum ProjectSecteur) : CONSTRUCTION et AUTRE ne disent rien → on regarde plus loin. */
export const TYPE_PAR_SECTEUR: Readonly<Record<string, TypeProjetVideo>> = {
  PAYSAGEMENT: "EXTERIEUR",
  EXCAVATION: "EXTERIEUR",
  PAVAGE: "EXTERIEUR",
};
/** Terrassement, excavation, pavé uni, muret, drainage, asphalte, aménagement paysager → EXTERIEUR. */
export const MOTS_EXTERIEUR = ["TERRASS", "EXCAV", "PAVE", "PAVAGE", "MURET", "DRAIN", "ASPHALT", "PAYSAG"] as const;

const sansAccents = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();

/** Type d'un code de catégorie (table, puis mots de terrain) ; null = inconnu. */
export function typeDeCategorie(code: string | null | undefined): TypeProjetVideo | null {
  if (!code) return null;
  if (TYPE_PAR_CATEGORIE[code]) return TYPE_PAR_CATEGORIE[code];
  const c = sansAccents(code);
  return MOTS_EXTERIEUR.some((m) => c.includes(m)) ? "EXTERIEUR" : null;
}

export interface EntreesType {
  /** Type imposé sur la fiche (Project / Lead .typeVideoForce). */
  typeForce?: string | null;
  /** typeSoumission de l'estimation ou de la soumission (signée d'abord). */
  typeSoumission?: string | null;
  /** Secteur du projet. */
  secteur?: string | null;
  /** Code de la catégorie de travaux du lead. */
  categorieCode?: string | null;
}

/**
 * Type d'un dossier et la source qui l'a décidé, dans cet ordre (spec VID, É12) :
 *  1. type imposé sur la fiche (`typeVideoForce`) ;
 *  2. `typeSoumission` (choisi par l'équipe en faisant le prix ; null = soumission d'avant le 2026-10-15, ignoré) ;
 *  3. secteur du projet ;
 *  4. catégorie de travaux du lead (seule source avant la première rencontre) ;
 *  sinon inconnu (null) : INTERIEUR au moment de choisir, et une tâche « Type de projet inconnu » pour l'admin.
 */
export function typeExplique(s: EntreesType): { type: TypeProjetVideo | null; raison: string } {
  if (estTypeProjet(s.typeForce)) return { type: s.typeForce, raison: `type imposé sur la fiche (${s.typeForce})` };
  if (s.typeSoumission && TYPE_PAR_SOUMISSION[s.typeSoumission]) return { type: TYPE_PAR_SOUMISSION[s.typeSoumission], raison: `type de la soumission (${s.typeSoumission})` };
  if (s.secteur && TYPE_PAR_SECTEUR[s.secteur]) return { type: TYPE_PAR_SECTEUR[s.secteur], raison: `secteur du projet (${s.secteur})` };
  const cat = typeDeCategorie(s.categorieCode);
  if (cat) return { type: cat, raison: `type de travaux du lead (${s.categorieCode})` };
  return { type: null, raison: "aucune source (type imposé, soumission, secteur ou type de travaux du lead) : INTERIEUR par défaut" };
}

export const typeDepuis = (s: EntreesType): TypeProjetVideo | null => typeExplique(s).type;

// --- Quand partent les vidéos de projet -------------------------------------------------------------------------

/** Plage d'envoi des vidéos automatiques de projet (heure de Québec) : 9 h à 20 h, jours ouvrables. */
export const HEURE_DEBUT_ENVOI = 9;
export const HEURE_FIN_ENVOI = 20;

/**
 * Avant les travaux : vrai à partir du jour d'envoi (début décalé de `jours` jours ouvrables vers le passé, calculé par
 * l'appelant avec le calendrier de l'entreprise) et tant que le début n'est pas atteint.
 */
export function avantTravauxDu(aujourdhui: string, jourEnvoi: string, debut: string): boolean {
  return aujourdhui >= jourEnvoi && aujourdhui < debut;
}

/**
 * Après les travaux (phase 3 VID) : le projet est passé à « Terminé » (`termineLe`, posé par la base) APRÈS l'activation
 * de la case (jamais d'anciens projets), il y a moins de 60 jours, et le jour d'envoi (`termineLe` + délai en jours
 * ouvrables, calculé par l'appelant) est atteint. Les déficiences ouvertes font attendre (voir l'appelant).
 */
export function apresTravauxPret(p: { termineLe: Date | null }, actifDepuis: string | null, aujourdhui: string, jourEnvoi: string, maintenant = new Date()): boolean {
  if (!p.termineLe || !actifDepuis) return false;
  const depuis = Date.parse(actifDepuis);
  if (Number.isNaN(depuis) || p.termineLe.getTime() < depuis) return false;
  if (maintenant.getTime() - p.termineLe.getTime() > 60 * 86_400_000) return false;
  return aujourdhui >= jourEnvoi;
}

/** Attente des déficiences au-delà de laquelle l'admin reçoit une tâche. */
export const ATTENTE_DEFICIENCES_JOURS = 14;

/** Clé d'idempotence de la vidéo « avant la rencontre » d'un lead (jointe au rappel de 24 h) : une seule fois. */
export const cleAutoLead = (leadId: string, moment: MomentVideo): string => `lead:${leadId}:${moment}`;

/** Clé d'idempotence d'un envoi automatique de projet : une seule fois par projet et par moment. */
export const cleAutoProjet = (projectId: string, moment: MomentVideo): string => `projet:${projectId}:${moment}`;

// --- Historique des cases (phase 2 du spec VID, 2026-12-01) -----------------------------------------------------

/**
 * Versions précédentes des cases, gardées dans le réglage `videotheque:historique` (JSON, aucune migration) : à chaque
 * placement, remplacement ou retrait, l'ANCIENNE valeur de la case y est ajoutée (qui, quand). `restaurer` remet une
 * version. 20 versions gardées par case, les plus récentes d'abord.
 */
export const CLE_HISTORIQUE_VIDEOTHEQUE = "videotheque:historique";
export const VERSIONS_GARDEES = 20;

export interface VersionCase {
  /** Identifiant stable de la version (horodatage + compteur), passé à `restaurer`. */
  id: string;
  /** Quand la case a été remplacée (ISO). */
  le: string;
  /** Qui l'a remplacée. */
  par: string;
  /** Valeur de la case AVANT ce remplacement (null = case vide). */
  avant: CaseVideo | null;
}

export type HistoriqueVideotheque = Partial<Record<CleCase, VersionCase[]>>;

export function lireHistorique(json: string | null | undefined): HistoriqueVideotheque {
  let brut: unknown = null;
  try {
    brut = json ? JSON.parse(json) : null;
  } catch {
    brut = null;
  }
  const out: HistoriqueVideotheque = {};
  if (!brut || typeof brut !== "object") return out;
  for (const m of MOMENTS_VIDEO)
    for (const t of TYPES_PROJET_VIDEO) {
      const liste = (brut as Record<string, unknown>)[cleCase(m, t)];
      if (!Array.isArray(liste)) continue;
      const versions: VersionCase[] = [];
      for (const v of liste) {
        if (!v || typeof v !== "object") continue;
        const o = v as Record<string, unknown>;
        if (typeof o.id !== "string" || typeof o.le !== "string") continue;
        versions.push({ id: o.id.slice(0, 40), le: o.le, par: texte(o.par, 120) || "?", avant: o.avant ? caseValide(o.avant, m) : null });
      }
      if (versions.length) out[cleCase(m, t)] = versions.slice(0, VERSIONS_GARDEES);
    }
  return out;
}

/** Même contenu (ce que voit le client) : on n'empile pas une version identique. */
export function memeCase(a: CaseVideo | null | undefined, b: CaseVideo | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return a.documentId === b.documentId && a.url === b.url && a.posterId === b.posterId && a.titre === b.titre && a.actif === b.actif;
}

/** Ajoute l'ancienne valeur d'une case à son historique (rien si elle n'a pas changé). */
export function empilerVersion(h: HistoriqueVideotheque, moment: MomentVideo, type: TypeProjetVideo, avant: CaseVideo | null | undefined, apres: CaseVideo | null | undefined, par: string, maintenant = new Date()): HistoriqueVideotheque {
  if (memeCase(avant ?? null, apres ?? null)) return h;
  const cle = cleCase(moment, type);
  const existantes = h[cle] ?? [];
  const id = `${maintenant.getTime().toString(36)}-${existantes.length.toString(36)}`;
  const v: VersionCase = { id, le: maintenant.toISOString(), par: par.slice(0, 120) || "?", avant: avant ?? null };
  return { ...h, [cle]: [v, ...existantes].slice(0, VERSIONS_GARDEES) };
}

/** Statistiques d'envoi d'une case (90 derniers jours) : envois réussis et visionnement moyen (%). */
export interface StatsCase {
  envois: number;
  vus: number;
  progressionMoyenne: number;
}

export function statsCase(lignes: { statut: string; vues: number; progression: number }[]): StatsCase {
  const partis = lignes.filter((l) => l.statut === "ENVOYE");
  const vus = partis.filter((l) => l.vues > 0).length;
  const moyenne = partis.length ? Math.round(partis.reduce((s, l) => s + Math.max(0, Math.min(100, l.progression)), 0) / partis.length) : 0;
  return { envois: partis.length, vus, progressionMoyenne: moyenne };
}


// --- Textes modifiables (phase 3 VID) ---------------------------------------------------------------------------

/**
 * Textes des vidéos de PROJET (avant / après les travaux), modifiables (réglage `videotheque:messages`,
 * videotheque_messages). `{prenom}` = prénom du client, `{lien}` = page de lecture suivie (obligatoire),
 * `{signature}` = signature de l'entreprise (« Exemple »). « Avant la rencontre » garde le texte actuel (non modifiable ici).
 * Le courriel reprend le même texte, avec l'image d'aperçu cliquable.
 */
export const CLE_MESSAGES_VIDEOTHEQUE = "videotheque:messages";
export const MOMENTS_MESSAGES = ["AVANT_TRAVAUX", "APRES_TRAVAUX"] as const;
export type MomentMessage = (typeof MOMENTS_MESSAGES)[number];
export const estMomentMessage = (v: unknown): v is MomentMessage => typeof v === "string" && (MOMENTS_MESSAGES as readonly string[]).includes(v);
export const MESSAGE_MAX = 480;

export const MESSAGES_DEFAUT: Record<MomentMessage, string> = {
  AVANT_TRAVAUX: "Bonjour {prenom}, vos travaux commencent bientôt. Voici une courte vidéo pour savoir comment ça va se passer et comment vous préparer : {lien} {signature}",
  APRES_TRAVAUX: "Bonjour {prenom}, merci encore de votre confiance. Voici une courte vidéo avec nos conseils d'entretien et la suite : {lien} {signature}",
};

export type MessagesVideotheque = Record<MomentMessage, string>;

/** Erreur si le texte est refusé (vide, trop long, sans {lien}, ou avec un montant) ; null s'il est bon. */
export function erreurMessage(t: string, contientMontant: (s: string) => boolean): string | null {
  const s = t.trim();
  if (!s) return "Texte vide.";
  if (s.length > MESSAGE_MAX) return `Texte trop long (${s.length} caractères, ${MESSAGE_MAX} au plus).`;
  if (!s.includes("{lien}")) return "Le texte doit contenir {lien} (la page de la vidéo).";
  if (contientMontant(s) || /\$/.test(s)) return "Refusé : le texte contient un montant (jamais de prix dans un texto ou un courriel).";
  return null;
}

export function lireMessages(json: string | null | undefined): MessagesVideotheque {
  let brut: unknown = null;
  try {
    brut = json ? JSON.parse(json) : null;
  } catch {
    brut = null;
  }
  const o = (brut && typeof brut === "object" ? brut : {}) as Record<string, unknown>;
  const out = { ...MESSAGES_DEFAUT };
  for (const m of MOMENTS_MESSAGES) if (typeof o[m] === "string" && (o[m] as string).includes("{lien}")) out[m] = (o[m] as string).trim().slice(0, MESSAGE_MAX);
  return out;
}

/** Remplit un gabarit ; un prénom absent donne « Bonjour, … » proprement. */
export function remplirMessage(gabarit: string, v: { prenom: string; lien: string; signature: string }): string {
  const prenom = v.prenom.trim();
  return gabarit
    .replace(/\s*\{prenom\}/g, prenom ? ` ${prenom}` : "")
    .replace(/\{lien\}/g, v.lien)
    .replace(/\{signature\}/g, v.signature)
    .replace(/\s+,/g, ",")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}
