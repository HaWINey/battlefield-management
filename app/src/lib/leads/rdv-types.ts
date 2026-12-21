/**
 * Types et libellés des rendez-vous de lead (L2A-12). Module NEUTRE : sans base ni réseau, importable par un composant
 * client (fenêtres de RDV de la fiche) comme par le serveur (lib/leads/rdv.ts).
 */

export type TypeRdv = "visite" | "appel";

/** D'où vient le rendez-vous (journal, titre Google). */
export type SourceRdv = "fiche" | "calendrier" | "ia_textos" | "agent_messagerie" | "porte_a_porte" | "en_ligne" | "claude";

/** Type inscrit sur le rendez-vous (Appointment.type) et sur la fiche (Lead.rdvType). */
export const TYPE_APPT: Record<TypeRdv, string> = { visite: "VISITE_SOUMISSION", appel: "Appel" };

/** Durée par défaut (minutes). */
export const DUREE_DEFAUT: Record<TypeRdv, number> = { visite: 30, appel: 15 };

/**
 * Genres proposés dans les fenêtres de RDV de la fiche (dialogue « Ajouter un rendez-vous » et passage à « RDV booké »).
 * Une seule liste pour les deux ; « Appel » d'abord (objectif des leads = appels, décision de l'admin du 2026-11-27).
 */
export const GENRES_RDV = ["Appel", "Visite"] as const;
export type GenreRdv = (typeof GENRES_RDV)[number];

/**
 * « Appel », « Appel téléphonique », « Appel découverte — visualiseur », « VISITE_SOUMISSION », « Visite / estimation »,
 * « Prise de mesures »… → appel ou visite. Tout ce qui parle d'appel est un appel ; le reste (et vide) est une visite,
 * comme les rappels (lib/jobs/rappels-delais.ts, estTypeAppel).
 */
export function typeRdvDe(texte: string | null | undefined): TypeRdv {
  return /appel/i.test(texte ?? "") ? "appel" : "visite";
}

/** Genre à présélectionner dans une fenêtre de RDV d'après le type enregistré (vide = « Appel »). */
export function genreRdvDe(texte: string | null | undefined): GenreRdv {
  if (!texte?.trim()) return "Appel";
  return typeRdvDe(texte) === "appel" ? "Appel" : "Visite";
}

const SUFFIXE_SOURCE: Partial<Record<SourceRdv, string>> = {
  porte_a_porte: " (porte-à-porte)",
  en_ligne: " (réservé en ligne)",
};

/** Titre unique de l'événement (Google, calendrier) : « 📞 Appel — X » / « 📍 Visite — X », source en suffixe si utile. */
export function libelleRdv(type: TypeRdv, titreLead: string, source?: SourceRdv): string {
  const base = type === "appel" ? "📞 Appel" : "📍 Visite";
  return `${base}${(source && SUFFIXE_SOURCE[source]) || ""} — ${titreLead}`;
}

/**
 * Le rendez-vous [debut, debut + dureeMin] tient-il dans les créneaux libres ? Les créneaux de proposeSlots sont une
 * grille (pas de dureeMin) : un RDV hors grille (10 h 15) tient si les créneaux contigus qui le couvrent sont tous libres.
 */
export function creneauCouvert(slots: { start: Date; end: Date }[], debut: Date, dureeMin: number): boolean {
  const a = debut.getTime();
  const b = a + dureeMin * 60_000;
  const tries = [...slots].sort((x, y) => x.start.getTime() - y.start.getTime());
  let couvertJusqua: number | null = null;
  for (const s of tries) {
    const d = s.start.getTime();
    const f = s.end.getTime();
    if (couvertJusqua === null) {
      if (d <= a && f > a) couvertJusqua = f;
    } else if (d <= couvertJusqua) {
      couvertJusqua = Math.max(couvertJusqua, f);
    } else {
      // Trou dans la couverture : on recommence si ce créneau couvre le début.
      couvertJusqua = d <= a && f > a ? f : null;
    }
    if (couvertJusqua !== null && couvertJusqua >= b) return true;
  }
  return false;
}
