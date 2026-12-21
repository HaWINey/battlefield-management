/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, phase 7 : T7.1 classements, T7.2 objectifs, compétitions, badges, fil des
 * victoires, T7.3 carte d'affaires QR) — module PUR : aucune base, aucun secret lu ici (importable par les composants
 * clients et les tests). Lecture des données : lib/pap/motivation-donnees.ts ; lien signé de porte : motivation-lien.ts.
 */
// ─── Mesures et périodes ──────────────────────────────────────────────────────

export type Mesure = "PORTES" | "CONTACTS" | "RDV" | "VENTES";
export const MESURES: readonly Mesure[] = ["PORTES", "CONTACTS", "RDV", "VENTES"];
export const LIBELLES_MESURE: Record<Mesure, string> = { PORTES: "Portes", CONTACTS: "Contacts", RDV: "RDV", VENTES: "Ventes" };

export type Periode = "JOUR" | "SEMAINE" | "MOIS";
export const PERIODES: readonly Periode[] = ["JOUR", "SEMAINE", "MOIS"];
export const LIBELLES_PERIODE: Record<Periode, string> = { JOUR: "Aujourd'hui", SEMAINE: "Cette semaine", MOIS: "Ce mois-ci" };

export const estMesure = (v: unknown): v is Mesure => typeof v === "string" && (MESURES as readonly string[]).includes(v);
export const estPeriode = (v: unknown): v is Periode => typeof v === "string" && (PERIODES as readonly string[]).includes(v);

const jourIso = (a: number, m: number, j: number) => `${a}-${String(m).padStart(2, "0")}-${String(j).padStart(2, "0")}`;

/** Date civile (AAAA-MM-JJ) à Québec d'un instant. */
export function jourQuebec(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(d);
}

/** Décale une date civile AAAA-MM-JJ de n jours (calendrier pur, sans fuseau). */
export function decalerJour(jour: string, n: number): string {
  const [a, m, j] = jour.split("-").map(Number);
  const d = new Date(Date.UTC(a, m - 1, j + n));
  return jourIso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** Bornes (AAAA-MM-JJ, fin incluse) d'une période qui contient `maintenant` (heure de Québec). Semaine : lundi → dimanche. */
export function bornesPeriode(p: Periode, maintenant: Date): { debut: string; fin: string } {
  const jour = jourQuebec(maintenant);
  if (p === "JOUR") return { debut: jour, fin: jour };
  const [a, m, j] = jour.split("-").map(Number);
  if (p === "SEMAINE") {
    const dow = new Date(Date.UTC(a, m - 1, j)).getUTCDay(); // 0 = dimanche
    const lundi = decalerJour(jour, dow === 0 ? -6 : 1 - dow);
    return { debut: lundi, fin: decalerJour(lundi, 6) };
  }
  const dernier = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return { debut: jourIso(a, m, 1), fin: jourIso(a, m, dernier) };
}

// ─── Classements ──────────────────────────────────────────────────────────────

/** Chiffres d'un vendeur sur une période (sous-ensemble du Kpi de lib/pap/stats.ts). */
export interface ChiffresVendeur { portes: number; contacts: number; rdv: number; ventes: number }
export const CHIFFRES_VIDES: ChiffresVendeur = { portes: 0, contacts: 0, rdv: 0, ventes: 0 };

export function valeurMesure(c: ChiffresVendeur, m: Mesure): number {
  return m === "PORTES" ? c.portes : m === "CONTACTS" ? c.contacts : m === "RDV" ? c.rdv : c.ventes;
}

export interface LigneClassement { vendeurId: string; nom: string; valeur: number; rang: number }

/**
 * Classement (pur) d'une mesure : tous les vendeurs listés (0 s'ils n'ont rien fait), valeur décroissante, ex æquo au
 * même rang (1, 1, 3), puis par nom.
 */
export function classer(vendeurs: { id: string; nom: string }[], chiffres: Map<string, ChiffresVendeur>, m: Mesure): LigneClassement[] {
  const lignes = vendeurs
    .map((v) => ({ vendeurId: v.id, nom: v.nom, valeur: valeurMesure(chiffres.get(v.id) ?? CHIFFRES_VIDES, m), rang: 0 }))
    .sort((a, b) => b.valeur - a.valeur || a.nom.localeCompare(b.nom, "fr"));
  lignes.forEach((l, i) => {
    l.rang = i > 0 && lignes[i - 1].valeur === l.valeur ? lignes[i - 1].rang : i + 1;
  });
  return lignes;
}

/** Rang d'un vendeur dans un classement (null s'il n'y figure pas). */
export function rangDe(classement: LigneClassement[], vendeurId: string): number | null {
  return classement.find((l) => l.vendeurId === vendeurId)?.rang ?? null;
}

// ─── Objectifs ────────────────────────────────────────────────────────────────

export interface Progression { valeur: number; cible: number; pourcentage: number; atteint: boolean; reste: number }

/** Progression (pure) vers une cible : pourcentage arrondi, plafonné à 100 ; cible ≤ 0 = atteinte d'office. */
export function progression(valeur: number, cible: number): Progression {
  const v = Math.max(0, Math.round(valeur));
  const c = Math.max(0, Math.round(cible));
  if (c === 0) return { valeur: v, cible: c, pourcentage: 100, atteint: true, reste: 0 };
  return { valeur: v, cible: c, pourcentage: Math.min(100, Math.floor((v / c) * 100)), atteint: v >= c, reste: Math.max(0, c - v) };
}

/** Valeur d'un objectif : celle du vendeur, ou la somme de l'équipe (vendeurId null). */
export function valeurObjectif(o: { vendeurId: string | null; mesure: Mesure }, chiffres: Map<string, ChiffresVendeur>): number {
  if (o.vendeurId) return valeurMesure(chiffres.get(o.vendeurId) ?? CHIFFRES_VIDES, o.mesure);
  let s = 0;
  for (const c of chiffres.values()) s += valeurMesure(c, o.mesure);
  return s;
}

export interface EntreeObjectif { vendeurId: string | null; mesure: string; periode: string; cible: number }

/** Validation (pure) d'un objectif saisi : message ou null. */
export function validerObjectif(e: Partial<EntreeObjectif>): string | null {
  if (!estMesure(e.mesure)) return "Mesure invalide.";
  if (!estPeriode(e.periode)) return "Période invalide.";
  if (!Number.isInteger(e.cible) || (e.cible as number) < 1 || (e.cible as number) > 100_000) return "Cible invalide (nombre entier de 1 à 100 000).";
  if (e.vendeurId != null && (typeof e.vendeurId !== "string" || !e.vendeurId)) return "Vendeur invalide.";
  return null;
}

export interface EntreeCompetition { nom: string; mesure: string; debut: string; fin: string; prix?: string | null }

/** Validation (pure) d'une compétition : dates AAAA-MM-JJ (fin incluse), 1 à 92 jours. */
export function validerCompetition(e: Partial<EntreeCompetition>): string | null {
  if (!e.nom?.trim() || e.nom.trim().length > 80) return "Nom requis (80 caractères au plus).";
  if (!estMesure(e.mesure)) return "Mesure invalide.";
  const j = /^\d{4}-\d{2}-\d{2}$/;
  if (!j.test(e.debut ?? "") || !j.test(e.fin ?? "")) return "Dates invalides (AAAA-MM-JJ).";
  if (e.debut! > e.fin!) return "La fin précède le début.";
  const duree = (Date.parse(`${e.fin}T00:00:00Z`) - Date.parse(`${e.debut}T00:00:00Z`)) / 86_400_000;
  if (!Number.isFinite(duree) || duree > 92) return "Une compétition dure 3 mois au plus.";
  if (e.prix && e.prix.length > 200) return "Prix : 200 caractères au plus.";
  return null;
}

/** État d'une compétition à une date (AAAA-MM-JJ). */
export function etatCompetition(c: { debut: string; fin: string }, aujourdhui: string): "A_VENIR" | "EN_COURS" | "TERMINEE" {
  return aujourdhui < c.debut ? "A_VENIR" : aujourdhui > c.fin ? "TERMINEE" : "EN_COURS";
}

// ─── Badges (calculés à la volée, jamais stockés) ─────────────────────────────

/** Bilan cumulé d'un vendeur (depuis ses débuts), base des badges. */
export interface BilanVendeur {
  /** Portes cognées (somme des portes distinctes de chaque jour). */
  portes: number;
  contacts: number;
  rdv: number;
  ventes: number;
  /** Par jour (AAAA-MM-JJ, Québec) : portes et RDV. */
  jours: { jour: string; portes: number; rdv: number }[];
}

export interface Badge { code: string; libelle: string; description: string; icone: string }

export const BADGES: readonly (Badge & { obtenu: (b: BilanVendeur) => boolean })[] = [
  { code: "PREMIERE_PORTE", libelle: "Premier pas", description: "Une première porte cognée", icone: "🚪", obtenu: (b) => b.portes >= 1 },
  { code: "PORTES_100", libelle: "100 portes", description: "100 portes cognées", icone: "💯", obtenu: (b) => b.portes >= 100 },
  { code: "PORTES_500", libelle: "500 portes", description: "500 portes cognées", icone: "🏅", obtenu: (b) => b.portes >= 500 },
  { code: "PORTES_1000", libelle: "1 000 portes", description: "1 000 portes cognées", icone: "🏆", obtenu: (b) => b.portes >= 1000 },
  { code: "JOURNEE_50", libelle: "Journée de feu", description: "50 portes ou plus en une journée", icone: "🔥", obtenu: (b) => b.jours.some((j) => j.portes >= 50) },
  { code: "PREMIER_RDV", libelle: "Premier RDV", description: "Un premier rendez-vous d'estimation", icone: "📅", obtenu: (b) => b.rdv >= 1 },
  { code: "RDV_10", libelle: "10 RDV", description: "10 rendez-vous d'estimation", icone: "🎯", obtenu: (b) => b.rdv >= 10 },
  { code: "TRIPLE_RDV", libelle: "Tour du chapeau", description: "3 RDV ou plus en une journée", icone: "🎩", obtenu: (b) => b.jours.some((j) => j.rdv >= 3) },
  { code: "PREMIERE_VENTE", libelle: "1re vente", description: "Un premier contrat signé", icone: "🤝", obtenu: (b) => b.ventes >= 1 },
  { code: "VENTES_10", libelle: "10 ventes", description: "10 contrats signés", icone: "💎", obtenu: (b) => b.ventes >= 10 },
  { code: "SEMAINE_PARFAITE", libelle: "Semaine parfaite", description: "Du lundi au vendredi sur le terrain, et au moins un RDV dans la semaine", icone: "⭐", obtenu: (b) => semaineParfaite(b.jours) },
];

/**
 * Semaine parfaite (pure) : une semaine (lundi → dimanche) où le vendeur a cogné CHAQUE jour du lundi au vendredi,
 * et a pris au moins un RDV dans la semaine.
 */
export function semaineParfaite(jours: { jour: string; portes: number; rdv: number }[]): boolean {
  const parSemaine = new Map<string, { joursOuvres: Set<string>; rdv: number }>();
  for (const j of jours) {
    const [a, m, d] = j.jour.split("-").map(Number);
    const dow = new Date(Date.UTC(a, m - 1, d)).getUTCDay();
    const lundi = decalerJour(j.jour, dow === 0 ? -6 : 1 - dow);
    const s = parSemaine.get(lundi) ?? { joursOuvres: new Set<string>(), rdv: 0 };
    if (dow >= 1 && dow <= 5 && j.portes > 0) s.joursOuvres.add(j.jour);
    s.rdv += j.rdv;
    parSemaine.set(lundi, s);
  }
  for (const s of parSemaine.values()) if (s.joursOuvres.size === 5 && s.rdv > 0) return true;
  return false;
}

/** Badges obtenus (purs), dans l'ordre de BADGES. */
export function badgesDe(b: BilanVendeur): Badge[] {
  return BADGES.filter((x) => x.obtenu(b)).map(({ code, libelle, description, icone }) => ({ code, libelle, description, icone }));
}

// ─── Fil des victoires ────────────────────────────────────────────────────────

export interface Victoire { id: string; type: "RDV" | "VENTE"; vendeurId: string; vendeur: string; ville: string | null; le: string }

/** Prénom seulement (affiché en mode TV) : « Jean-Philippe Tremblay » → « Jean-Philippe ». */
export function prenom(nom: string): string {
  return nom.trim().split(/\s+/)[0] || nom;
}

/** Phrase d'une victoire (aucun montant, aucun nom de client). */
export function texteVictoire(v: Victoire): string {
  const ou = v.ville ? ` à ${v.ville}` : "";
  return v.type === "VENTE" ? `${prenom(v.vendeur)} a conclu une vente${ou}` : `${prenom(v.vendeur)} a décroché un RDV${ou}`;
}

/** Fusion (pure) des victoires, les plus récentes d'abord, `max` au plus. */
export function trierVictoires(v: Victoire[], max = 30): Victoire[] {
  return [...v].sort((a, b) => b.le.localeCompare(a.le)).slice(0, max);
}

// ─── Carte d'affaires QR (/v/<slug>) ──────────────────────────────────────────

/** Types de travaux proposés sur la carte (code de CategorieTravaux, lib/leads/categorie-regles.ts). */
export const TYPES_TRAVAUX_CARTE: readonly { code: string; libelle: string }[] = [
  { code: "TERRASSEMENT", libelle: "Terrassement, pavé, muret, asphalte" },
  { code: "CUISINE", libelle: "Cuisine" },
  { code: "SALLE_DE_BAIN", libelle: "Salle de bain" },
  { code: "AUTRE_INTERIEUR", libelle: "Autre projet intérieur" },
];

export const TEXTE_CONSENTEMENT_CARTE =
  "J'accepte que l'entreprise garde mon nom, mon téléphone et mon courriel pour me rappeler et préparer mon estimation. Je peux demander leur effacement en tout temps.";

/** Délai minimal entre l'affichage du formulaire et l'envoi (comme le formulaire du site). */
export const DELAI_MIN_FORMULAIRE_MS = 3000;

export interface DemandeCarte {
  nom: string;
  telephone: string;
  courriel: string | null;
  typeCode: string;
  message: string | null;
}

export type VerdictDemande = { type: "ok"; demande: DemandeCarte } | { type: "faux-succes"; raison: string } | { type: "refus"; message: string };

/**
 * Validation (pure) du formulaire « Je veux une estimation » : pièges à robots d'abord (champ caché rempli, envoi en
 * moins de 3 s → faux succès, rien de créé), puis les champs. `telephoneE164` : normaliseur (lib/securite/intake-site).
 */
export function validerDemandeCarte(c: Record<string, unknown>, telephoneE164: (t: unknown) => string | null): VerdictDemande {
  if (typeof c.website === "string" && c.website.trim() !== "") return { type: "faux-succes", raison: "piege" };
  const duree = typeof c.dureeMs === "number" && Number.isFinite(c.dureeMs) ? c.dureeMs : null;
  if (duree === null || duree < DELAI_MIN_FORMULAIRE_MS) return { type: "faux-succes", raison: "trop-rapide" };
  const txt = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, max) : "");
  const nom = txt(c.nom, 100);
  if (nom.length < 2) return { type: "refus", message: "Votre nom, s'il vous plaît." };
  const telephone = telephoneE164(c.telephone);
  if (!telephone) return { type: "refus", message: "Un numéro de téléphone à 10 chiffres, s'il vous plaît." };
  const courriel = txt(c.courriel, 120) || null;
  if (courriel && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(courriel)) return { type: "refus", message: "Ce courriel ne semble pas valide." };
  const typeCode = TYPES_TRAVAUX_CARTE.some((t) => t.code === c.typeCode) ? (c.typeCode as string) : "TERRASSEMENT";
  if (c.consentement !== true) return { type: "refus", message: "Il faut accepter que l'on garde vos coordonnées pour vous rappeler." };
  return { type: "ok", demande: { nom, telephone, courriel, typeCode, message: txt(c.message, 1000) || null } };
}
