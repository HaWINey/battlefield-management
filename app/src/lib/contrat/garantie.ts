/**
 * Plan 22 — garantie choisie par contrat : code PUR (lignes suggérées, section GARANTIE générée, miroir vers le
 * brouillon de la soumission, dates du certificat). Les lignes GarantieContrat sont la SOURCE DE VÉRITÉ.
 */
import { libelleDureeGarantie, MOIS_GARANTIE_MAX, type GarantieSoumission } from "@/lib/soumission-garantie";
import { GAR } from "./garantie-textes";
import { TYPES_TRAVAUX, codesDeLigne, estTypeTravaux, ligneExterieure, type Bloc, type EtatEtiquette, type Etiquette, type LigneGarantie, type TypeTravaux } from "./types";

export const VISITES_MAX_DEFAUT = 2;
/** Durées du sélecteur (mois) : Aucune, 1 an, 2 ans, 3 ans, 5 ans ; toute autre valeur = personnalisée. */
export const DUREES_PROPOSEES = [0, 12, 24, 36, 60] as const;

export const dureeTexte = (mois: number): string => (mois > 0 ? libelleDureeGarantie(mois) : "Aucune");

export interface PreferenceGarantie { typeTravaux: string; dureeMois: number; couverture?: string | null; visitesMax?: number | null }

/**
 * Valeur SUGGÉRÉE pour un type de travaux (jamais imposée, toujours à confirmer) :
 * pavé / muret / dalles → 3 ans ; autres → dernière valeur choisie par l'équipe pour ce type ; à défaut, la durée
 * demandée à la génération de la soumission, puis 12 mois.
 */
export function ligneSuggeree(type: TypeTravaux, ordre: number, preferences: PreferenceGarantie[], dureeDefaut: number | null): LigneGarantie {
  const pref = preferences.find((p) => p.typeTravaux === type);
  const hardscape = type === "HARDSCAPE";
  const dureeMois = hardscape ? 36 : pref ? pref.dureeMois : dureeDefaut ?? 12;
  return {
    typeTravaux: type,
    libelle: TYPES_TRAVAUX[type].libelle,
    dureeMois,
    couverture: pref?.couverture?.trim() || (hardscape ? GAR.couvertureHardscape : GAR.couvertureDefaut),
    exclusions: "",
    visitesMax: pref?.visitesMax ?? VISITES_MAX_DEFAUT,
    ordre,
    confirmee: false,
  };
}

/**
 * Accorde les lignes existantes aux types de travaux de la soumission : ajoute une ligne suggérée pour chaque type
 * sans ligne (sauf ceux que l'équipe a retirés), retire les lignes dont AUCUN type n'est encore présent.
 * Les lignes gardées ne sont pas touchées (durée, confirmation). `change` : faut-il réécrire ?
 */
export function accorderLignes(existantes: LigneGarantie[], types: TypeTravaux[], preferences: PreferenceGarantie[], dureeDefaut: number | null, typesRetires: string[] = []): { lignes: LigneGarantie[]; change: boolean } {
  const presents = new Set<string>(types);
  const gardees = existantes.filter((l) => {
    const codes = codesDeLigne(l.typeTravaux);
    // Ligne personnalisée (aucun code connu) : jamais retirée automatiquement.
    return !codes.some(estTypeTravaux) || codes.some((c) => presents.has(c));
  });
  const couverts = new Set(gardees.flatMap((l) => codesDeLigne(l.typeTravaux)));
  const ajoutees = types.filter((t) => !couverts.has(t) && !typesRetires.includes(t)).map((t) => ligneSuggeree(t, 0, preferences, dureeDefaut));
  const lignes = [...gardees, ...ajoutees].sort((a, b) => a.ordre - b.ordre).map((l, i) => ({ ...l, ordre: i }));
  return { lignes, change: ajoutees.length > 0 || gardees.length !== existantes.length };
}

/** Vérifie une ligne saisie (écran ou connecteur) ; message d'erreur ou null. */
export function erreurLigne(l: Partial<LigneGarantie>): string | null {
  if (!l.libelle?.trim()) return "Chaque ligne de garantie a besoin d'un libellé de travaux.";
  if (!Number.isInteger(l.dureeMois) || l.dureeMois! < 0 || l.dureeMois! > MOIS_GARANTIE_MAX) return `Durée de garantie invalide : 0 (aucune) à ${MOIS_GARANTIE_MAX} mois.`;
  if (l.dureeMois! > 0 && !l.couverture?.trim()) return `Garantie « ${l.libelle} » : la couverture est requise.`;
  if (!Number.isInteger(l.visitesMax) || l.visitesMax! < 0 || l.visitesMax! > 20) return "Nombre maximal de visites invalide : 0 à 20.";
  return null;
}

const exclusionsPerso = (l: LigneGarantie): string[] => l.exclusions.split("\n").map((x) => x.trim().replace(/[.;]$/, "")).filter(Boolean);

/** « a, b et c » */
export const enumerer = (items: string[]): string => (items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} et ${items[items.length - 1]}`);

/** Exclusions du modèle selon les étiquettes + exclusions personnalisées des lignes (sans doublon). */
export function exclusionsGarantie(lignes: LigneGarantie[], etiquettes: Record<Etiquette, EtatEtiquette>): string[] {
  const actives = lignes.filter((l) => l.dureeMois > 0);
  const liste = [
    ...(etiquettes.PAVE.active ? GAR.exclusionsPave : []),
    ...GAR.exclusionsBase,
    ...(etiquettes.EXT.active ? GAR.exclusionsExt : []),
    ...actives.flatMap(exclusionsPerso),
  ];
  return liste.filter((x, i) => liste.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i);
}

/** Exclusions d'UNE ligne, pour l'encadré « Votre garantie » de la page de signature. */
export function exclusionsDeLigne(l: LigneGarantie): string[] {
  if (l.dureeMois <= 0) return [];
  const codes = codesDeLigne(l.typeTravaux);
  return [
    ...(codes.includes("HARDSCAPE") ? GAR.exclusionsPave : []),
    ...GAR.exclusionsBase,
    ...(ligneExterieure(l.typeTravaux) ? GAR.exclusionsExt : []),
    ...exclusionsPerso(l),
  ];
}

/**
 * Section GARANTIE du contrat, générée depuis les lignes : une phrase par ligne, exclusions, gel-dégel (travaux
 * extérieurs), délai d'exécution, visites max., puis TOUJOURS les garanties légales (et le plan des bâtiments neufs).
 */
export function sectionGarantie(lignes: LigneGarantie[], etiquettes: Record<Etiquette, EtatEtiquette>): Bloc[] {
  const tri = [...lignes].sort((a, b) => a.ordre - b.ordre);
  const actives = tri.filter((l) => l.dureeMois > 0);
  const blocs: Bloc[] = [{ type: "section", titre: "GARANTIE" }];
  const neuf: Bloc[] = etiquettes.NEUF.active ? [{ type: "p", texte: GAR.neuf }] : [];
  if (!actives.length) {
    return [...blocs, { type: "p", texte: GAR.aucune }, { type: "p", texte: GAR.legaleSeule }, ...neuf];
  }
  for (const l of actives) blocs.push({ type: "p", texte: GAR.ligne(l.libelle.trim(), dureeTexte(l.dureeMois), l.couverture.trim()) });
  blocs.push({ type: "p", texte: GAR.exclusions(enumerer(exclusionsGarantie(tri, etiquettes))) });
  if ((etiquettes.EXT.active || etiquettes.PAVE.active) && actives.some((l) => ligneExterieure(l.typeTravaux))) blocs.push({ type: "p", texte: GAR.gelDegel });
  blocs.push({ type: "p", texte: GAR.delai });
  const visites = new Set(actives.map((l) => l.visitesMax));
  if (visites.size === 1) blocs.push({ type: "p", texte: GAR.visites(actives[0].visitesMax) });
  else for (const l of actives) blocs.push({ type: "p", texte: GAR.visitesLigne(l.libelle.trim(), l.visitesMax) });
  blocs.push({ type: "p", texte: GAR.legale }, ...neuf);
  return blocs;
}

/**
 * MIROIR vers le brouillon de la soumission (aiDraft.draft.garantie) : ce que le PDF de soumission imprime.
 * Une seule durée = phrase habituelle ; durées différentes = une phrase qui les énumère.
 */
export function miroirSoumission(lignes: LigneGarantie[]): GarantieSoumission {
  const actives = [...lignes].sort((a, b) => a.ordre - b.ordre).filter((l) => l.dureeMois > 0);
  if (!actives.length) return { active: false, dureeMois: 24, texte: null };
  const durees = [...new Set(actives.map((l) => l.dureeMois))];
  if (durees.length === 1) return { active: true, dureeMois: durees[0], texte: null };
  const detail = enumerer(actives.map((l) => `${dureeTexte(l.dureeMois)} pour ${l.libelle.trim().toLowerCase()}`));
  const min = Math.min(...durees), max = Math.max(...durees);
  return {
    active: true,
    dureeMois: max,
    texte: `Les travaux décrits sont couverts par une garantie sur la main-d'œuvre (défauts d'installation), à compter de la fin des travaux : ${detail}.`.slice(0, 600),
    mention: `Garantie de ${libelleDureeGarantie(min).replace(/ ans?$/, "")} à ${libelleDureeGarantie(max)} sur la main-d'œuvre, selon les travaux`,
  };
}

/** Deux garanties de soumission impriment-elles la même chose ? */
export function memeGarantieImprimee(a: GarantieSoumission | null | undefined, b: GarantieSoumission | null | undefined): boolean {
  const n = (g: GarantieSoumission | null | undefined) => (g?.active ? `${g.dureeMois}|${g.texte ?? ""}|${g.mention ?? ""}` : "aucune");
  return n(a) === n(b);
}

export interface LigneCertificat { travaux: string; duree: string; debut: string; expiration: string; visitesMax: string }

const dateLongue = (d: Date) => new Intl.DateTimeFormat("fr-CA", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" }).format(d);

/** Date + N mois (fin de mois respectée : 31 janvier + 1 mois = 28 février), en UTC (dates sans heure). */
export function ajouterMois(d: Date, mois: number): Date {
  const r = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + mois, 1));
  const dernier = new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + 1, 0)).getUTCDate();
  r.setUTCDate(Math.min(d.getUTCDate(), dernier));
  return r;
}

/** Lignes du certificat : « À compter de la fin des travaux » sans date de fin ; dates réelles après. */
export function lignesCertificat(lignes: LigneGarantie[], finTravaux: Date | null, enAttente: string): LigneCertificat[] {
  return [...lignes].sort((a, b) => a.ordre - b.ordre).map((l) => {
    const aucune = l.dureeMois <= 0;
    return {
      travaux: l.libelle.trim(),
      duree: dureeTexte(l.dureeMois),
      debut: aucune ? "—" : finTravaux ? dateLongue(finTravaux) : enAttente,
      expiration: aucune ? "—" : finTravaux ? dateLongue(ajouterMois(finTravaux, l.dureeMois)) : enAttente,
      visitesMax: aucune ? "—" : String(l.visitesMax),
    };
  });
}

/** Garanties en vigueur à une date (appels de service) : expiration calculée depuis la fin des travaux. */
export function etatGaranties(lignes: LigneGarantie[], finTravaux: Date | null, aujourdhui: Date) {
  return [...lignes].sort((a, b) => a.ordre - b.ordre).map((l) => {
    const expiration = finTravaux && l.dureeMois > 0 ? ajouterMois(finTravaux, l.dureeMois) : null;
    const etat = l.dureeMois <= 0 ? "AUCUNE" : !finTravaux ? "EN_ATTENTE_FIN_TRAVAUX" : expiration! >= aujourdhui ? "EN_VIGUEUR" : "EXPIREE";
    return { travaux: l.libelle, dureeMois: l.dureeMois, debut: l.dureeMois > 0 && finTravaux ? finTravaux.toISOString().slice(0, 10) : null, expiration: expiration ? expiration.toISOString().slice(0, 10) : null, visitesMax: l.visitesMax, etat };
  });
}
