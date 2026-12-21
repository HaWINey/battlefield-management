/**
 * Catalogue des corps de métier RBQ : chaque métier porte un nom clair et
 * pointe vers ses codes de sous-catégorie officiels (Régie du bâtiment du
 * Québec). Le filtre du scraper cherche par métier plutôt que par code.
 *
 * ⚠️ Certains métiers ne sont PAS soumis à une licence RBQ (peintre,
 * paysagement résidentiel, déneigement…) : ils n'apparaissent pas dans ce
 * registre et nécessitent une autre source (Google Places, à venir).
 */

export interface MetierRbq {
  /** Identifiant stable (slug). */
  id: string;
  /** Nom du métier affiché. */
  nom: string;
  /** Codes RBQ couverts (match hiérarchique avec frontière). */
  codes: string[];
  /** Groupe d'affichage. */
  groupe: string;
  /**
   * Entrée « bundle » réutilisant des codes déjà couverts par d'autres métiers
   * (ex. section Design intérieur) : sert au filtre du scrape mais est exclue du
   * reverse lookup `metiersPourCodes` pour ne pas dupliquer les noms de type.
   */
  virtuel?: boolean;
}

export const METIERS_RBQ: MetierRbq[] = [
  // ── Entrepreneur général ──────────────────────────────────────────────────
  { id: "general-batiment", nom: "Entrepreneur général (bâtiments)", codes: ["1.1.1", "1.1.2", "1.2", "1.3"], groupe: "Entrepreneur général" },
  { id: "general-genie-civil", nom: "Génie civil / routes et canalisations", codes: ["1.4", "1.5", "1.6"], groupe: "Entrepreneur général" },

  // ── Terrassement et fondations ───────────────────────────────────────────
  { id: "excavation", nom: "Excavation et terrassement", codes: ["2.5"], groupe: "Terrassement & fondations" },
  { id: "amenagement-terrain", nom: "Aménagement de terrain / pavage", codes: ["2.7"], groupe: "Terrassement & fondations" },
  { id: "pieux-fondations", nom: "Pieux et fondations spéciales", codes: ["2.6"], groupe: "Terrassement & fondations" },
  { id: "dynamitage", nom: "Dynamitage", codes: ["2.8"], groupe: "Terrassement & fondations" },
  { id: "puits-eau", nom: "Puits et captage d'eau", codes: ["2.1", "2.2", "2.3"], groupe: "Terrassement & fondations" },
  { id: "installations-septiques", nom: "Installations septiques", codes: ["2.4"], groupe: "Terrassement & fondations" },

  // ── Structure et gros œuvre ──────────────────────────────────────────────
  { id: "beton", nom: "Béton (structures et ouvrages)", codes: ["3.1", "3.2"], groupe: "Structure & gros œuvre" },
  { id: "macon", nom: "Maçon (structural)", codes: ["4.1"], groupe: "Structure & gros œuvre" },
  { id: "carreleur", nom: "Carreleur / céramique / marbre", codes: ["4.2"], groupe: "Structure & gros œuvre" },
  { id: "charpentier", nom: "Charpentier-menuisier", codes: ["6.1", "6.2"], groupe: "Structure & gros œuvre" },
  { id: "acier", nom: "Structure d'acier / métaux ouvrés", codes: ["5.1", "5.2"], groupe: "Structure & gros œuvre" },

  // ── Enveloppe du bâtiment ─────────────────────────────────────────────────
  { id: "couvreur", nom: "Couvreur / toiture / isolation / revêtement", codes: ["7"], groupe: "Enveloppe" },
  { id: "portes-fenetres", nom: "Portes et fenêtres", codes: ["8"], groupe: "Enveloppe" },

  // ── Finition ──────────────────────────────────────────────────────────────
  { id: "finition-interieure", nom: "Finition intérieure (gypse, plâtre, tuiles)", codes: ["9"], groupe: "Finition" },
  { id: "armoires", nom: "Armoires et comptoirs (ébéniste)", codes: ["12"], groupe: "Finition" },

  // ── Mécanique du bâtiment ────────────────────────────────────────────────
  { id: "plombier", nom: "Plombier", codes: ["15.5"], groupe: "Mécanique & électricité" },
  { id: "chauffage", nom: "Chauffage (air pulsé, hydronique, brûleurs)", codes: ["15.1", "15.2", "15.3", "15.4", "15.6"], groupe: "Mécanique & électricité" },
  { id: "ventilation", nom: "Ventilation", codes: ["15.7", "15.8"], groupe: "Mécanique & électricité" },
  { id: "refrigeration", nom: "Réfrigération", codes: ["15.9", "15.10"], groupe: "Mécanique & électricité" },
  { id: "electricien", nom: "Électricien", codes: ["16"], groupe: "Mécanique & électricité" },
  { id: "chauffage-solide", nom: "Chauffage à combustible solide (poêles)", codes: ["10"], groupe: "Mécanique & électricité" },

  // ── Systèmes spécialisés ─────────────────────────────────────────────────
  { id: "alarme-surveillance", nom: "Alarme incendie / télécom / surveillance", codes: ["13.2", "17.1", "17.2"], groupe: "Systèmes spécialisés" },
  { id: "extinction-incendie", nom: "Extinction d'incendie / gicleurs", codes: ["13.3", "13.4"], groupe: "Systèmes spécialisés" },
  { id: "ascenseurs", nom: "Ascenseurs et appareils de levage", codes: ["14.1", "14.2", "14.3"], groupe: "Systèmes spécialisés" },

  // ── Design & aménagement intérieur ───────────────────────────────────────
  // Le design intérieur pur (décorateurs) n'est pas licencié RBQ : on cible les
  // entrepreneurs de finition/aménagement intérieur (meilleur bassin du registre).
  // Entrées « virtuel » = réutilisent des codes déjà couverts ailleurs.
  // NB : le designer d'intérieur PUR n'a pas de licence RBQ → il s'importe par
  // site web (bouton « Importer par site » de la prospection), pas ici. Les
  // entrées ci-dessous ciblent les entrepreneurs de finition/aménagement.
  { id: "design-tout", nom: "Aménagement intérieur (tout : finition, céramique, armoires, portes)", codes: ["9", "4.2", "12", "8"], groupe: "Design & aménagement intérieur", virtuel: true },
  { id: "design-finition", nom: "Finition intérieure (gypse, plâtre, tuiles)", codes: ["9"], groupe: "Design & aménagement intérieur", virtuel: true },
  { id: "design-ceramique", nom: "Céramique / carrelage / marbre", codes: ["4.2"], groupe: "Design & aménagement intérieur", virtuel: true },
  { id: "design-armoires", nom: "Armoires, comptoirs & ébénisterie", codes: ["12"], groupe: "Design & aménagement intérieur", virtuel: true },
  { id: "design-portes-fenetres", nom: "Portes et fenêtres", codes: ["8"], groupe: "Design & aménagement intérieur", virtuel: true },
];

/** Métiers regroupés pour l'affichage. */
export function metiersParGroupe(): { groupe: string; metiers: MetierRbq[] }[] {
  const ordre: string[] = [];
  const map = new Map<string, MetierRbq[]>();
  for (const m of METIERS_RBQ) {
    if (!map.has(m.groupe)) {
      map.set(m.groupe, []);
      ordre.push(m.groupe);
    }
    map.get(m.groupe)!.push(m);
  }
  return ordre.map((g) => ({ groupe: g, metiers: map.get(g)! }));
}

/** Codes RBQ pour une liste d'ids de métiers. */
export function codesPourMetiers(ids: string[]): string[] {
  const set = new Set<string>();
  for (const m of METIERS_RBQ) if (ids.includes(m.id)) m.codes.forEach((c) => set.add(c));
  return Array.from(set);
}

/**
 * Noms de métiers (types d'entreprise) correspondant aux sous-catégories RBQ
 * détenues par une entreprise. Match hiérarchique avec frontière, comme le
 * scraper (`sc === v || sc.startsWith(v + ".")`). Retourne des noms distincts.
 */
export function metiersPourCodes(sousCategories: string[]): string[] {
  const match = (sc: string, v: string) => sc === v || sc.startsWith(`${v}.`);
  const noms: string[] = [];
  for (const m of METIERS_RBQ) {
    if (m.virtuel) continue; // les bundles (Design intérieur…) ne servent qu'au filtre
    if (m.codes.some((v) => sousCategories.some((sc) => match(sc, v)))) noms.push(m.nom);
  }
  return noms;
}
