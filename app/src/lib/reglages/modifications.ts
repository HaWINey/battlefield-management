/**
 * « Enregistrer tout » des Réglages (lot R3) — partie PURE du magasin des changements non enregistrés.
 * Chaque onglet « formulaire » (Entreprise, Image de marque…) inscrit ses valeurs du serveur (`initial`) et ses valeurs
 * saisies (`courant`), toutes en texte comme dans un FormData. Aucun accès React, base ou navigateur : testé seul.
 */

export type Valeurs = Record<string, string>;

export interface EntreeSection {
  /** Valeurs connues du serveur (dernier rendu ou dernier enregistrement réussi). */
  initial: Valeurs;
  /** Valeurs affichées dans le formulaire. */
  courant: Valeurs;
}

export type EtatModifications = Record<string, EntreeSection>;

/** Champs dont la valeur saisie diffère de celle du serveur. */
export function champsModifies(e: EntreeSection): string[] {
  return Object.keys(e.courant).filter((k) => e.courant[k] !== (e.initial[k] ?? ""));
}

export function estModifiee(e: EntreeSection | undefined): boolean {
  return !!e && champsModifies(e).length > 0;
}

export interface Compte {
  total: number;
  /** Nombre de champs modifiés par section (sections modifiées seulement, dans l'ordre d'inscription). */
  parSection: Record<string, number>;
}

export function compterModifications(etat: EtatModifications): Compte {
  const parSection: Record<string, number> = {};
  let total = 0;
  for (const [id, e] of Object.entries(etat)) {
    const n = champsModifies(e).length;
    if (n > 0) {
      parSection[id] = n;
      total += n;
    }
  }
  return { total, parSection };
}

/**
 * Nouvelles valeurs du serveur (rendu suivant, téléversement, enregistrement ailleurs) : les champs que l'utilisateur
 * a modifiés sont GARDÉS, les autres prennent la valeur du serveur. Un champ modifié qui vaut maintenant la valeur du
 * serveur redevient non modifié.
 */
export function rebaser(e: EntreeSection, nouvelInitial: Valeurs): EntreeSection {
  const courant: Valeurs = { ...nouvelInitial };
  for (const k of champsModifies(e)) courant[k] = e.courant[k];
  return { initial: { ...nouvelInitial }, courant };
}

/** Le formulaire d'une section s'affiche avec les valeurs du serveur : nouvelle entrée, ou valeurs saisies gardées. */
export function inscrire(etat: EtatModifications, id: string, initial: Valeurs): EtatModifications {
  const e = etat[id];
  if (!e) return { ...etat, [id]: { initial: { ...initial }, courant: { ...initial } } };
  const r = rebaser(e, initial);
  if (memesValeurs(r.initial, e.initial) && memesValeurs(r.courant, e.courant)) return etat;
  return { ...etat, [id]: r };
}

/** Saisie dans un formulaire (fusion des champs donnés dans les valeurs affichées). */
export function modifier(etat: EtatModifications, id: string, champs: Valeurs): EtatModifications {
  const e = etat[id] ?? { initial: {}, courant: {} };
  return { ...etat, [id]: { initial: e.initial, courant: { ...e.courant, ...champs } } };
}

/** « Annuler » : une section (ou toutes) revient aux valeurs du serveur. */
export function annuler(etat: EtatModifications, id?: string): EtatModifications {
  const ids = id === undefined ? Object.keys(etat) : [id];
  const suivant = { ...etat };
  for (const k of ids) {
    const e = suivant[k];
    if (e) suivant[k] = { initial: e.initial, courant: { ...e.initial } };
  }
  return suivant;
}

/**
 * Enregistrement réussi des valeurs `envoyees` : elles deviennent les valeurs du serveur. Ce qui a été saisi PENDANT
 * l'enregistrement reste modifié.
 */
export function marquerEnregistree(etat: EtatModifications, id: string, envoyees: Valeurs): EtatModifications {
  const e = etat[id];
  if (!e) return etat;
  return { ...etat, [id]: { initial: { ...e.initial, ...envoyees }, courant: e.courant } };
}

/** Sections modifiées seulement (ce qu'on garde dans l'onglet du navigateur). */
export function sectionsModifiees(etat: EtatModifications): EtatModifications {
  const r: EtatModifications = {};
  for (const [id, e] of Object.entries(etat)) if (estModifiee(e)) r[id] = e;
  return r;
}

/** Reprend des sections gardées (onglet du navigateur) : rebasées sur les valeurs du serveur déjà inscrites. */
export function restaurer(etat: EtatModifications, gardees: EtatModifications): EtatModifications {
  const suivant = { ...etat };
  for (const [id, g] of Object.entries(gardees)) {
    const actuel = suivant[id];
    if (actuel && estModifiee(actuel)) continue; // saisie de cette page : prioritaire
    suivant[id] = actuel ? rebaser(g, actuel.initial) : g;
  }
  return suivant;
}

/** Lecture prudente de ce qui a été gardé (JSON abîmé ou d'une autre version → rien). */
export function lireGardees(brut: string | null | undefined): EtatModifications {
  if (!brut) return {};
  try {
    const v: unknown = JSON.parse(brut);
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const r: EtatModifications = {};
    for (const [id, e] of Object.entries(v as Record<string, unknown>)) {
      const x = e as Partial<EntreeSection> | null;
      if (x && estValeurs(x.initial) && estValeurs(x.courant)) r[id] = { initial: x.initial, courant: x.courant };
    }
    return r;
  } catch {
    return {};
  }
}

function estValeurs(v: unknown): v is Valeurs {
  return !!v && typeof v === "object" && !Array.isArray(v) && Object.values(v as object).every((x) => typeof x === "string");
}

function memesValeurs(a: Valeurs, b: Valeurs): boolean {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
}

/** « 1 changement non enregistré » / « 3 changements non enregistrés ». */
export function libelleChangements(n: number): string {
  return n > 1 ? `${n} changements non enregistrés` : `${n} changement non enregistré`;
}
