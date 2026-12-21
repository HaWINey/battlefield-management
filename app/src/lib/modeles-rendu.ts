/**
 * src/lib/modeles-rendu.ts
 *
 * Catalogue des modèles de rendu (Replicate ET OpenRouter) et logique de sélection.
 *
 * C'est le seul fichier à modifier pour changer de modèle ou en ajouter un.
 * Le champ `fournisseur` décide quel chemin la route appelle :
 *   - 'replicate'  → lib/replicate.ts (asynchrone : prédiction à sonder)
 *   - 'openrouter' → lib/openrouter-images.ts (synchrone, image en base64)
 *
 * Prix Replicate en USD, relevés sur replicate.com le 2026-09-17 (compte sans
 * moyen de paiement à ce jour : chemin conservé, inutilisé).
 * Prix OpenRouter : facturés AU JETON (relevés sur /api/v1/images/models/…/endpoints
 * le 2026-10-07). `prixParImage` n'y est qu'une ESTIMATION affichée avant le
 * lancement ; le coût réel (usage.cost) est journalisé après chaque rendu.
 */

export type TacheRendu = 'renovation' | 'remodelage' | 'vider' | 'amenagement';
export type FournisseurRendu = 'replicate' | 'openrouter';
export type QualiteRendu = 'normale' | 'haute';

export interface EntreeRendu {
  image: string; // URL publique ou data URL
  instruction?: string;
  negatif?: string; // negative_prompt, pour les modèles qui l'acceptent
}

export interface ModeleRendu {
  fournisseur: FournisseurRendu;
  id: string;
  version?: string; // requis pour les modèles communautaires (Replicate)
  /** Estimation affichée avant le lancement, en USD par image. */
  prixParImage: number;
  /** true si prixParImage a été MESURÉ sur un rendu réel (sinon calculé). */
  prixMesure?: boolean;
  /** OpenRouter : prix officiel par jeton d'image en sortie, en USD. */
  prixParJetonSortie?: number;
  description: string;
  besoinInstruction: boolean;
  /**
   * OpenRouter : cadre la demande selon le type de rendu. Reçoit les souhaits
   * saisis (pièce, style, critères) et renvoie la consigne envoyée au modèle.
   * Absent = souhaits envoyés tels quels (« renovation », inchangé).
   */
  consigne?: (souhaits: string) => string;
  /** Negative prompt par défaut, si le modèle l'accepte (sinon absent). */
  negatifDefaut?: string;
  entree: (e: EntreeRendu) => Record<string, unknown>;
}

export const MODELES: Record<string, ModeleRendu> = {
  // ---------------------------------------------------------------
  // RÉNOVATION — la pièce existe et est meublée, on change les finis
  // ---------------------------------------------------------------
  // Modèle d'édition par instruction : il modifie ce qu'on lui demande
  // et préserve le reste de la photo. C'est ce qu'on veut pour montrer
  // au client SA cuisine avec de nouvelles armoires.
  //
  // DÉFAUT : Nano Banana (Gemini 2.5 Flash Image) via OpenRouter.
  // Mesuré le 2026-10-07 sur un rendu réel : 1290 jetons d'image × 30 $/M
  // + photo en entrée = 0,0392 $ US → affiché « environ 0,04 $ US ».
  // ⚠️ La sortie ne garde pas exactement le ratio de la photo (ex. entrée
  // 960×1280 → sortie 864×1184) : ne pas superposer pixel pour pixel.
  renovation: {
    fournisseur: 'openrouter',
    id: 'google/gemini-2.5-flash-image',
    prixParImage: 0.04,
    prixMesure: true,
    prixParJetonSortie: 0.00003,
    description: 'Change les finis en gardant la pièce intacte',
    besoinInstruction: true,
    // Pas de champ `entree` utile côté OpenRouter : la route envoie
    // prompt + input_references (voir openrouter-images.ts).
    entree: ({ image, instruction }) => ({ prompt: instruction, image }),
  },

  // Nano Banana 2 (Gemini 3.1 Flash Image) via OpenRouter — 60 $/M jetons
  // d'image en sortie. Coût par image NON mesuré : estimé à ~1290 jetons.
  renovation_nb2: {
    fournisseur: 'openrouter',
    id: 'google/gemini-3.1-flash-image',
    prixParImage: 0.08,
    prixParJetonSortie: 0.00006,
    description: 'Rénovation — Nano Banana 2 (plus récent, coût non mesuré)',
    besoinInstruction: true,
    entree: ({ image, instruction }) => ({ prompt: instruction, image }),
  },

  // HAUTE QUALITÉ (case « Haute qualité ») : Nano Banana Pro (Gemini 3 Pro
  // Image) via OpenRouter — 120 $/M jetons d'image en sortie.
  // Mesuré le 2026-10-07 sur un rendu réel : 1120 jetons d'image (0,1344 $)
  // + 627 jetons d'entrée (0,0013 $) = 0,1357 $ US → « environ 0,14 $ US ».
  // Plus fidèle à la géométrie que Flash (garde le nombre de marches), ratio
  // de sortie plus proche de la photo (960×1280 → 896×1200).
  renovation_pro: {
    fournisseur: 'openrouter',
    id: 'google/gemini-3-pro-image',
    prixParImage: 0.14,
    prixMesure: true,
    prixParJetonSortie: 0.00012,
    description: 'Rénovation haute qualité pour les rendus finaux',
    besoinInstruction: true,
    entree: ({ image, instruction }) => ({ prompt: instruction, image }),
  },

  // Ancien défaut, conservé : même modèle (Nano Banana) via Replicate.
  renovation_replicate: {
    fournisseur: 'replicate',
    id: 'google/nano-banana',
    prixParImage: 0.039,
    description: 'Change les finis en gardant la pièce intacte',
    besoinInstruction: true,
    entree: ({ image, instruction }) => ({
      prompt: instruction,
      image_input: [image],
    }),
  },

  // Même geste, meilleure qualité, presque 4x le prix — via Replicate.
  // Ancienne cible de la case « Haute qualité » (remplacée par renovation_pro
  // le 2026-10-07, Replicate n'ayant pas de moyen de paiement). Conservé.
  renovation_hd: {
    fournisseur: 'replicate',
    id: 'google/nano-banana-pro',
    prixParImage: 0.15,
    description: 'Rénovation haute qualité pour les rendus finaux',
    besoinInstruction: true,
    entree: ({ image, instruction }) => ({
      prompt: instruction,
      image_input: [image],
    }),
  },

  // ---------------------------------------------------------------
  // REMODELAGE, VIDER, AMÉNAGEMENT — rebranchés sur OpenRouter le 2026-11-02
  // ---------------------------------------------------------------
  // Avant : modèles communautaires Replicate (compte sans moyen de paiement →
  // « Replicate 404 » à chaque essai) :
  //   remodelage  = jschoormans/comfyui-interior-remodel (carte de profondeur :
  //                 transformation large, fenêtres/portes/plafond préservés)
  //   amenagement = adirik/interior-design (design intérieur texte + image)
  //   vider       = jschoormans/unstaging (enlève les meubles, image seule)
  // Maintenant : MÊME modèle que « renovation » ; seule la CONSIGNE change
  // (voir plus bas). Coût réel MESURÉ le 2026-11-02 sur la photo de sous-sol
  // d'Jean (3 rendus d'essai, hors CRM) : 0,0391 / 0,0391 / 0,0392 $ US,
  // 8,6-9,9 s, 1290 jetons d'image → « environ 0,04 $ US » comme la rénovation.
  remodelage: {
    fournisseur: 'openrouter',
    id: 'google/gemini-2.5-flash-image',
    prixParImage: 0.04,
    prixMesure: true,
    prixParJetonSortie: 0.00003,
    description: 'Transforme la pièce, garde murs, fenêtres et portes',
    besoinInstruction: true,
    consigne: (s) => consigneRemodelage(s),
    entree: ({ image, instruction }) => ({ prompt: instruction, image }),
  },

  amenagement: {
    fournisseur: 'openrouter',
    id: 'google/gemini-2.5-flash-image',
    prixParImage: 0.04,
    prixMesure: true,
    prixParJetonSortie: 0.00003,
    description: 'Meuble et décore la pièce sans toucher aux finis',
    besoinInstruction: true,
    consigne: (s) => consigneAmenagement(s),
    entree: ({ image, instruction }) => ({ prompt: instruction, image }),
  },

  vider: {
    fournisseur: 'openrouter',
    id: 'google/gemini-2.5-flash-image',
    prixParImage: 0.04,
    prixMesure: true,
    prixParJetonSortie: 0.00003,
    description: 'Enlève meubles et objets, garde la pièce',
    besoinInstruction: false,
    consigne: (s) => consigneVider(s),
    entree: ({ image, instruction }) => ({ prompt: instruction, image }),
  },
};

// ---------------------------------------------------------------
// Consignes des types de rendu (OpenRouter). Les souhaits viennent du
// formulaire (pièce, style, critères) ; la consigne fixe CE QUI PEUT CHANGER
// et CE QUI DOIT RESTER — c'est la seule différence entre ces types.
// ---------------------------------------------------------------
const REALISME =
  "Photo réaliste d'une vraie pièce, éclairage naturel crédible, sans texte, sans logo, sans filigrane.";
const CADRAGE = "Garde le même point de vue, la même perspective et le même cadrage que la photo.";

export function consigneRemodelage(souhaits: string): string {
  return (
    `Remodèle complètement cette pièce selon ces souhaits : ${souhaits.trim() || "remodelage moderne et lumineux"}. ` +
    "Tu peux tout changer à l'intérieur de la pièce : agencement, armoires, meubles, revêtements de plancher, de murs et de plafond, couleurs et éclairage. " +
    "Garde EXACTEMENT la structure du bâtiment : mêmes murs, même hauteur de plafond, fenêtres et portes aux mêmes endroits et de mêmes dimensions, même escalier s'il y en a un. " +
    "N'ajoute ni ne retire aucune fenêtre, porte ou ouverture. " +
    `${CADRAGE} ${REALISME}`
  );
}

export function consigneAmenagement(souhaits: string): string {
  return (
    `Aménage et décore cette pièce selon ces souhaits : ${souhaits.trim() || "aménagement chaleureux et fonctionnel"}. ` +
    "Meuble-la de façon cohérente avec sa fonction et sa taille : mobilier à l'échelle, tapis, luminaires d'appoint, rideaux, cadres, plantes et accessoires. " +
    "Garde la pièce telle quelle : mêmes murs, plafond, plancher, fenêtres, portes et finis ; n'en modifie pas l'architecture. " +
    `${CADRAGE} ${REALISME}`
  );
}

export function consigneVider(souhaits: string): string {
  const precisions = souhaits.trim() ? ` Précisions : ${souhaits.trim()}.` : "";
  return (
    "Vide cette pièce : enlève tous les meubles, objets, matériaux entreposés, boîtes, outils, décorations, tapis, rideaux, effets personnels et personnes. " +
    "Garde tout ce qui fait partie du bâtiment : murs, plafond, plancher, fenêtres, portes, moulures, escalier, colonnes, conduits, luminaires fixes, armoires et comptoirs intégrés, appareils encastrés. " +
    "Ne change ni les finis, ni les couleurs, ni l'éclairage. " +
    "Reconstitue de façon crédible le plancher et les murs qui étaient cachés derrière les objets enlevés. " +
    `${CADRAGE}${precisions} ${REALISME}`
  );
}

/**
 * Replicate : compte SANS moyen de paiement — tout appel échoue (« Replicate 404 »).
 * Un modèle `fournisseur: 'replicate'` est refusé par /api/ai/rendu et grisé dans
 * la page Rendus IA. Le code Replicate (status, save) reste en place, inutilisé.
 */
export const MESSAGE_REPLICATE_INDISPONIBLE =
  "Ce type de rendu est indisponible : il passe par Replicate, dont le compte n'a aucun moyen de paiement. Utilisez « Rénovation ».";

/** Modèle utilisé quand rien n'est précisé. */
export const TACHE_PAR_DEFAUT: TacheRendu = 'renovation';

/** Modèle de la case « Haute qualité » (n'existe que pour la rénovation). */
export const CLE_HAUTE_QUALITE = 'renovation_pro';

export interface ChoixModele {
  cle: string;
  modele: ModeleRendu;
}

/**
 * Choisit le modèle à appeler pour une demande de rendu.
 * Lève une erreur explicite si la tâche est inconnue.
 */
export function choisirModele(options?: {
  tache?: TacheRendu;
  qualite?: QualiteRendu;
}): ChoixModele {
  const tache = options?.tache ?? TACHE_PAR_DEFAUT;
  const qualite = options?.qualite ?? 'normale';

  // La haute qualité n'existe que pour la rénovation.
  const cle = tache === 'renovation' && qualite === 'haute'
    ? CLE_HAUTE_QUALITE
    : tache;

  const modele = MODELES[cle];

  if (!modele) {
    throw new Error(
      `Tâche de rendu inconnue : "${tache}". ` +
        `Tâches disponibles : ${Object.keys(MODELES).join(', ')}`
    );
  }

  return { cle, modele };
}

/**
 * Identifiant à passer à replicate.run().
 * Les modèles officiels s'appellent par leur nom.
 * Les modèles communautaires exigent une version épinglée, sinon 404.
 */
export function identifiantComplet(modele: ModeleRendu): string {
  return modele.version ? `${modele.id}:${modele.version}` : modele.id;
}

/**
 * Liste destinée au front : de quoi construire un menu de choix.
 */
export function listerModeles() {
  return Object.entries(MODELES).map(([cle, m]) => ({
    cle,
    fournisseur: m.fournisseur,
    description: m.description,
    prixParImage: m.prixParImage,
    prixMesure: m.prixMesure ?? false,
    besoinInstruction: m.besoinInstruction,
  }));
}

/**
 * NOTE — Épingler les versions des modèles communautaires
 *
 * Les modèles `jschoormans/...` et `adirik/...` ne répondent pas à un appel
 * par nom seul : il faut une version. Pour la trouver :
 *
 *   curl -s -H "Authorization: Bearer $REPLICATE_API_TOKEN" \
 *     https://api.replicate.com/v1/models/adirik/interior-design \
 *     | jq -r '.latest_version.id'
 *
 * Colle le résultat dans le champ `version` du modèle correspondant.
 * Épingler est une bonne chose : si l'auteur change son modèle, tes rendus
 * ne changent pas du jour au lendemain sans que tu le saches.
 *
 * `google/nano-banana` est un modèle officiel : pas de version à épingler.
 */
