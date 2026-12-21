/**
 * Rapport d'accident de véhicule (module Camions et santé-sécurité, étape c, 2026-12-11) : règles PURES, sans base ni
 * session (testées par accident-regles.test.ts, importables par un composant client).
 * - Qui lit quoi : un employé ne voit QUE ses rapports (créés par lui ou dont il est le conducteur) ; les responsables
 *   (estResponsableFlotte : SUPERADMIN, ADMIN, OFFICE) voient tout.
 * - Texte de l'avis envoyé à la soumission : camion + lien, JAMAIS le détail des blessures ni la description.
 * - Normalisation du brouillon reçu du téléphone (champs bornés, types sûrs).
 */
import type { Role } from "@prisma/client";
/**
 * Même règle que estResponsableFlotte (lib/flotte/acces.ts), recopiée ici : acces.ts importe lib/session (serveur), et ce
 * fichier est aussi importé par des composants client.
 */
const estResponsableFlotte = (role: Role): boolean => role === "SUPERADMIN" || role === "ADMIN" || role === "OFFICE";

// ── Accès ────────────────────────────────────────────────────────────────────

export interface Lecteur { id: string; role: Role }
export interface ProprietaireAccident { creeParId: string | null; conducteurId: string | null }

/** true si `u` peut lire ce rapport : responsable, ou son auteur / son conducteur. */
export function peutLireAccident(u: Lecteur, a: ProprietaireAccident): boolean {
  if (estResponsableFlotte(u.role)) return true;
  return a.creeParId === u.id || a.conducteurId === u.id;
}

/** Garde seulement les rapports que `u` peut lire (liste déjà chargée). */
export function filtrerAccidentsVisibles<T extends ProprietaireAccident>(u: Lecteur, liste: T[]): T[] {
  return liste.filter((a) => peutLireAccident(u, a));
}

/** Filtre Prisma équivalent (requêtes) : rien pour un responsable, sinon ses propres rapports. */
export function whereAccidentsVisibles(u: Lecteur): { OR?: ({ creeParId: string } | { conducteurId: string })[] } {
  if (estResponsableFlotte(u.role)) return {};
  return { OR: [{ creeParId: u.id }, { conducteurId: u.id }] };
}

/** Modifiable : brouillon seulement, par son auteur ou un responsable. */
export function peutModifierAccident(u: Lecteur, a: ProprietaireAccident & { statut: string }): boolean {
  if (a.statut !== "BROUILLON") return false;
  return estResponsableFlotte(u.role) || a.creeParId === u.id;
}

// ── Avis de soumission ───────────────────────────────────────────────────────

/** Libellé court d'un camion : numéro d'unité, sinon nom, avec la plaque si connue. */
export function libelleCamion(v: { nom?: string | null; numeroUnite?: string | null; plaque?: string | null } | null | undefined): string | null {
  if (!v) return null;
  const nom = (v.numeroUnite || v.nom || "").trim();
  if (!nom) return v.plaque?.trim() || null;
  return v.plaque ? `${nom}, ${v.plaque.trim()}` : nom;
}

/**
 * Texte du texto envoyé aux contacts d'urgence et aux administrateurs. Volontairement MINIMAL : le camion et le lien.
 * Aucun détail de blessure, aucune description, aucun nom (renseignements de santé : on les lit dans Battlefield).
 */
export function texteAvisAccident(camion: string | null, lien: string): string {
  return `Accident de véhicule déclaré (camion ${camion ?? "non précisé"}), ouvre Battlefield : ${lien}`;
}

/** Avis d'un rapport complet : seul le camion est lu (garantit qu'aucun autre champ ne peut fuiter dans le texto). */
export function avisDeAccident(a: { vehicle?: { nom?: string | null; numeroUnite?: string | null; plaque?: string | null } | null }, lien: string): string {
  return texteAvisAccident(libelleCamion(a.vehicle), lien);
}

// ── Photos ───────────────────────────────────────────────────────────────────

export const CATEGORIES_PHOTOS = ["VEHICULES", "PLAQUES", "DOMMAGES", "LIEUX", "CONSTAT", "CROQUIS"] as const;
export type CategoriePhoto = (typeof CATEGORIES_PHOTOS)[number];
export const LIBELLE_CATEGORIE_PHOTO: Record<CategoriePhoto, string> = {
  VEHICULES: "Véhicules",
  PLAQUES: "Plaques",
  DOMMAGES: "Dommages",
  LIEUX: "Lieux",
  CONSTAT: "Constat amiable",
  CROQUIS: "Croquis",
};
/** Note posée sur le Document (Fichiers) : sert aussi à retrouver la catégorie de la photo. */
export const noteDePhoto = (c: CategoriePhoto) => `Accident de véhicule : ${LIBELLE_CATEGORIE_PHOTO[c]}`;
export function categorieDeNote(note: string | null | undefined): CategoriePhoto {
  const t = (note ?? "").trim();
  return CATEGORIES_PHOTOS.find((c) => t === noteDePhoto(c)) ?? "DOMMAGES";
}

// ── Brouillon ────────────────────────────────────────────────────────────────

export interface Temoin { nom: string; telephone: string }
export interface PhotoAccident { id: string; categorie: CategoriePhoto }

/** Données saisies au téléphone (brouillon) : tout est facultatif tant que le rapport n'est pas soumis. */
export interface DonneesAccident {
  vehicleId: string | null;
  /** AAAA-MM-JJ (jour à Québec). */
  date: string | null;
  /** HH:MM. */
  heure: string | null;
  lieu: string | null;
  conducteurNom: string | null;
  passagers: string | null;
  meteoChaussee: string | null;
  remorqueAttelee: boolean;
  autreConducteur: string | null;
  autreTelephone: string | null;
  autrePermis: string | null;
  autreProprietaire: string | null;
  autreVehicule: string | null;
  autrePlaque: string | null;
  autreAssureur: string | null;
  autrePolice: string | null;
  policeSurPlace: boolean;
  numeroEvenement: string | null;
  agent: string | null;
  blesses: boolean;
  blessesDetail: string | null;
  temoins: Temoin[];
  description: string | null;
  dommages: string | null;
  constatRempli: boolean;
  camionRemorque: boolean;
  photos: PhotoAccident[];
}

export const DONNEES_VIDES: DonneesAccident = {
  vehicleId: null, date: null, heure: null, lieu: null, conducteurNom: null, passagers: null, meteoChaussee: null,
  remorqueAttelee: false, autreConducteur: null, autreTelephone: null, autrePermis: null, autreProprietaire: null,
  autreVehicule: null, autrePlaque: null, autreAssureur: null, autrePolice: null, policeSurPlace: false,
  numeroEvenement: null, agent: null, blesses: false, blessesDetail: null, temoins: [], description: null, dommages: null,
  constatRempli: false, camionRemorque: false, photos: [],
};

const CHAMPS_TEXTE = [
  "lieu", "conducteurNom", "passagers", "meteoChaussee", "autreConducteur", "autreTelephone", "autrePermis", "autreProprietaire",
  "autreVehicule", "autrePlaque", "autreAssureur", "autrePolice", "numeroEvenement", "agent", "blessesDetail", "description", "dommages",
] as const;
const CHAMPS_BOOL = ["remorqueAttelee", "policeSurPlace", "blesses", "constatRempli", "camionRemorque"] as const;
const LONGS = new Set(["description", "dommages", "blessesDetail", "passagers"]);

const texte = (v: unknown, max: number): string | null => {
  if (typeof v !== "string" && typeof v !== "number") return null;
  const t = String(v).trim().slice(0, max);
  return t ? t : null;
};
const vrai = (v: unknown): boolean => v === true || v === "true" || v === "on" || v === 1;

/** Normalise ce que le téléphone (ou le MCP) envoie : types sûrs, longueurs bornées, inconnus ignorés. */
export function normaliserDonnees(brut: unknown): DonneesAccident {
  const b = (brut && typeof brut === "object" ? brut : {}) as Record<string, unknown>;
  const d: DonneesAccident = { ...DONNEES_VIDES, temoins: [], photos: [] };
  for (const k of CHAMPS_TEXTE) d[k] = texte(b[k], LONGS.has(k) ? 5000 : 300);
  for (const k of CHAMPS_BOOL) d[k] = vrai(b[k]);
  d.vehicleId = texte(b.vehicleId, 60);
  const date = texte(b.date, 10);
  d.date = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
  const heure = texte(b.heure, 5);
  d.heure = heure && /^\d{1,2}:\d{2}$/.test(heure) ? heure.padStart(5, "0") : null;
  if (Array.isArray(b.temoins)) {
    d.temoins = b.temoins
      .slice(0, 20)
      .map((t) => {
        const o = (t && typeof t === "object" ? t : {}) as Record<string, unknown>;
        return { nom: texte(o.nom, 200) ?? "", telephone: texte(o.telephone, 40) ?? "" };
      })
      .filter((t) => t.nom || t.telephone);
  }
  if (Array.isArray(b.photos)) {
    const vus = new Set<string>();
    d.photos = b.photos
      .slice(0, 200)
      .map((p) => {
        const o = (p && typeof p === "object" ? p : {}) as Record<string, unknown>;
        const id = texte(o.id, 60) ?? "";
        const cat = CATEGORIES_PHOTOS.find((c) => c === o.categorie) ?? "DOMMAGES";
        return { id, categorie: cat };
      })
      .filter((p) => p.id && !vus.has(p.id) && (vus.add(p.id), true));
  }
  if (!d.blesses) d.blessesDetail = null;
  return d;
}

/** Ce qui manque pour soumettre (vide = prêt). */
export function manquantsPourSoumettre(d: DonneesAccident): string[] {
  const m: string[] = [];
  if (!d.date) m.push("la date");
  if (!d.lieu) m.push("le lieu");
  if (!d.description) m.push("la description de l'accident");
  if (d.blesses && !d.blessesDetail) m.push("le détail des blessés");
  return m;
}
