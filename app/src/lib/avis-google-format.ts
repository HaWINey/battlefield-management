/** Partie PURE de la note Google (types, formatage) : importable par le gabarit de soumission. Lecture : lib/avis-google.ts. */
export interface AvisGoogle {
  /** Note sur 5 (ex. 4.9). */
  note: number;
  nombre: number;
  /** Fiche Google Maps (avis visibles) : le client vérifie lui-même. */
  lien: string;
}

export const NOTE_MINIMALE = 4.0;

/** « 10421569233367769578 » depuis un lien Google (…ludocid=… ou …?cid=…). */
export function cidDepuisLien(lien: string | null | undefined): string | null {
  const m = /(?:ludocid|[?&]cid)=(\d{6,})/.exec(lien ?? "");
  return m ? m[1] : null;
}

/** Lien propre de la fiche (sans les paramètres de suivi de l'API). */
export function lienFiche(googleMapsUri: string | null | undefined): string | null {
  const cid = cidDepuisLien(googleMapsUri);
  return cid ? `https://maps.google.com/?cid=${cid}` : googleMapsUri || null;
}

/** Affichable seulement si la note est réelle et assez bonne. */
export function avisAffichable(a: AvisGoogle | null | undefined): a is AvisGoogle {
  return !!a && Number.isFinite(a.note) && a.nombre > 0 && a.note >= NOTE_MINIMALE && !!a.lien;
}

/** « 4,9 » */
export const noteTexte = (n: number) => n.toFixed(1).replace(".", ",");

