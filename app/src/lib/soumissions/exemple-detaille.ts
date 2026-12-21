/**
 * Exemple complet du PDF détaillé : la soumission de référence du plan 25 (cuisine + 3 pièces), montée à la main le 2026-12-07, reprise ici
 * mot pour mot. Sert d'exemple dans `actions_crm` (soumission.contenuModifier, blocs_materiaux.creer) et de cas de
 * test (montants : 80 855 $ séparément, rabais 1 595 $, ensemble 79 260 $ → 91 129,19 $ taxes incluses).
 *
 * Les `ref` d'images sont des EXEMPLES : vraies valeurs = vues du configurateur (configurateur_lire → vues[].id),
 * rendus (rendus_lister → id) ou photos du dossier (fichiers_crm → id).
 */

/** Bloc « Armoires et comptoirs » (page 3 de détaillé) : arguments de blocs_materiaux.creer. */
export const BLOC_ARMOIRES_COMPTOIRS = {
  titre: "Armoires et comptoirs : les choix possibles",
  intro: "Le prix de base est en mélamine avec comptoirs en stratifié. Voici les autres choix, avec leurs avantages et leurs désavantages. L'ébéniste confirme le prix de chaque matériau après la prise de mesures.",
  tableaux: [
    {
      entete: "Armoires",
      lignes: [
        { nom: "Mélamine", sousTitre: "Panneau recouvert d'un fini uni ou imitation bois", avantages: "Le plus économique. Facile à nettoyer, résiste aux taches. Grand choix de couleurs et de finis bois.", desavantages: "Portes plates seulement. Les chants peuvent s'abîmer et laisser entrer l'eau. Se répare mal.", prix: "Inclus", inclus: true },
        { nom: "Polymère", sousTitre: "Pellicule moulée sur un panneau de MDF", avantages: "Permet les portes shaker ou moulurées sans joint. Fini uniforme, entretien facile.", desavantages: "Sensible à la chaleur près du four et des petits appareils. Moins de couleurs que la peinture. Se répare mal.", prix: "$$", inclus: false },
        { nom: "MDF laqué", sousTitre: "Portes peintes en atelier", avantages: "N'importe quelle couleur. Fini lisse haut de gamme, portes shaker minces possibles. Se retouche.", desavantages: "Plus cher. Les éclats se voient sur les coins et les arêtes.", prix: "$$$", inclus: false },
        { nom: "Placage de bois", sousTitre: "Vrai chêne ou noyer sur panneau", avantages: "Vrai grain du bois, chaleur. Peut être reteint ou reverni. C'est le fini bois montré dans la maquette.", desavantages: "Le plus cher. La teinte varie d'un panneau à l'autre. Demande plus de soin près de l'eau.", prix: "$$$$", inclus: false },
      ],
    },
    {
      entete: "Comptoirs",
      lignes: [
        { nom: "Stratifié", avantages: "Économique. Beaucoup de motifs, dont des imitations pierre. Facile d'entretien.", desavantages: "Craint la chaleur et les coupures. Joints visibles. Évier posé sur le comptoir plutôt que dessous.", prix: "Inclus", inclus: true },
        { nom: "Quartz", avantages: "Très résistant aux taches et aux rayures, sans entretien. Évier sous le comptoir. Ajoute de la valeur à la maison.", desavantages: "Plus cher. Craint les chaudrons très chauds posés directement.", prix: "Ajout", inclus: false },
      ],
    },
  ],
  conseils: [
    "On peut mélanger : mélamine pour les caissons et les portes moins visibles, un matériau plus noble pour l'îlot ou les armoires du haut",
    "Si le budget permet un seul surclassement, le quartz est celui qu'on voit et qu'on touche tous les jours",
    "Dans tous les cas, les caissons, les coulisses et les charnières à fermeture douce sont les mêmes",
  ],
};

const ajout = (parent: number, nomCourt: string, descCourte: string) => ({ parent, nomCourt, descCourte, parDefaut: false });

/**
 * Arguments de soumission.contenuModifier pour détaillé. `materiauxId` = id rendu par blocs_materiaux.creer (ici un
 * exemple) ; les 4 parties sont des AJOUT au choix pré-cochés, les extras sont rattachés à leur partie.
 */
export const EXEMPLE_CONTENU_DETAILLE = {
  quoteId: "<id de la soumission (get_quote)>",
  soumission: {
    titre: "Cuisine et salles de bain",
    rabaisNote: "Une seule mobilisation, moins de jours de chantier",
    introEtapes: "Dites-nous quelles parties vous retenez et envoyez-nous vos choix dans les maquettes 3D. On ajuste la soumission et on vous l'envoie à signer.",
    etapes: [
      { titre: "Vous choisissez", texte: "Les parties du projet et vos finis dans les maquettes 3D. On met les prix à jour et vous signez." },
      { titre: "On confirme et on commande", texte: "Dès la réception du premier versement de 25 %, votre date de début est réservée. On confirme les mesures sur place et les finis avec les échantillons." },
      { titre: "Les travaux", texte: "Vous faites la démolition, on réalise les travaux tels que décrits, avec un échéancier écrit. Les autres versements de 25 % suivent au début, à mi-chantier et à la fin des travaux." },
    ],
    photosAvant: [
      { source: "fichier", ref: "<id d'une photo du dossier (fichiers_crm)>", legende: "Cuisine" },
      { source: "fichier", ref: "<id d'une photo du dossier>", legende: "Salle de bain de l'étage" },
    ],
    sousTitre: "Rénovation de cuisine et de salles de bain",
    introCouverture: "Une cuisine neuve avec îlot, de la céramique neuve au rez-de-chaussée, la salle de bain de l'étage refaite et la salle de lavage rafraîchie. Les prix de base utilisent des produits de milieu de gamme et les extras sont offerts en ajout : rien n'est final, on ajuste selon vos choix.",
    imageCouverture: { source: "configurateur", configurateurId: "<configurateur de la cuisine>", ref: "cuisson", legende: "Maquette 3D de la cuisine." },
    rabaisEnsemble: 1595,
    lireCesPrix: [
      "Ils suivent la disposition des maquettes 3D, avec des produits de milieu de gamme pour garder le prix de base bas",
      "Les finis et les extras montrés dans les maquettes (quartz, zellige, laiton brossé, éclairage d'ambiance, vanité sur mesure) sont offerts en ajout",
      "Le prix des armoires et des comptoirs est confirmé par l'ébéniste après la prise de mesures",
    ],
    nonInclus: [
      "La démolition et le retrait des planchers actuels, faits par vous",
      "Les électroménagers, les tabourets, la table et les chaises",
      "Les réparations imprévues derrière les murs ou sous le plancher (pourriture, moisissure, structure) : on vous avise avant d'aller plus loin",
    ],
    conditionsExtra: [],
  },
  options: [
    {
      numero: 1, role: "AJOUT", parDefaut: true, titrePdf: "La cuisine", nomCourt: "Cuisine", dureeJours: 6,
      intro: "Des armoires jusqu'au plafond, le plus de tiroirs possible, un mur de rangement d'un bout à l'autre autour du réfrigérateur et un îlot avec un comptoir pour trois tabourets.",
      descCourte: "Armoires, comptoirs, dosseret, plomberie, électricité, plâtre et peinture",
      images: [
        { source: "configurateur", configurateurId: "<configurateur de la cuisine>", ref: "cuisine", legende: "Mur de l'évier" },
        { source: "configurateur", configurateurId: "<configurateur de la cuisine>", ref: "ensemble", legende: "Vue d'ensemble avec la salle à manger" },
      ],
      sections: [
        { titre: "Armoires sur mesure, installées", colonne: 1, puces: [
          "Armoires en mélamine, portes plates : fini chêne pâle en bas et à l'îlot, grège en haut, tiroirs partout",
          "Armoires du haut jusqu'au plafond",
          "Colonnes de rangement de chaque côté du réfrigérateur et caisson au-dessus",
          "Colonne avec micro-ondes à côté de la cuisinière, hotte intégrée dans les armoires",
          "Armoire de rangement près de la porte-patio",
          "Coin avec carrousel, lave-vaisselle habillé comme les armoires",
          "Autres matériaux d'armoires : voir la page des matériaux",
        ] },
        { titre: "Comptoirs et dosseret", colonne: 2, puces: [
          "Comptoirs en stratifié, îlot compris. Le quartz est offert en ajout",
          "Dosseret de céramique métro blanche 3 x 12, pose verticale",
        ] },
        { titre: "Plomberie et électricité", colonne: 2, puces: [
          "Évier inox et robinet, raccordés par un plombier licencié avec le lave-vaisselle",
          "Prises du comptoir, raccordement de la hotte et du micro-ondes, par un maître électricien",
          "Éclairage d'ambiance offert en ajout : encastrés, ruban DEL, suspensions",
        ] },
        { titre: "Murs et finition", colonne: 2, puces: [
          "Réparation des murs : gypse, joints et ponçage",
          "Peinture des murs et du plafond de la cuisine et de la salle à manger",
          "Nettoyage à la fin des travaux",
        ] },
      ],
      faitParClient: ["Démolition de la cuisine actuelle avant notre arrivée"],
      materiauxId: "<id rendu par blocs_materiaux.creer>",
    },
    {
      numero: 2, role: "AJOUT", parDefaut: true, titrePdf: "La céramique du rez-de-chaussée", nomCourt: "Céramique du rez-de-chaussée", dureeJours: 5,
      intro: "La même céramique 24 x 48 effet béton, fini mat, dans toutes les pièces du rez-de-chaussée, posée avant les armoires.",
      descCourte: "Cuisine, salle à manger, entrée, corridor, garde-robe et passage, environ 375 pi²",
      surfaces: [
        { piece: "Cuisine et salle à manger", pi2: 286 },
        { piece: "Entrée", pi2: 38 },
        { piece: "Corridor", pi2: 15 },
        { piece: "Garde-robe", pi2: 11 },
        { piece: "Passage", pi2: 25 },
      ],
      sections: [
        { titre: "Inclus", puces: ["Préparation de la surface", "Céramique 24 x 48, colle, coulis et scellant", "Seuils, transitions et reprise des plinthes", "Nettoyage"] },
      ],
      faitParClient: ["Retrait du plancher actuel avant notre arrivée"],
      note: "La salle de lavage (47 pi²) est comptée dans l'option 4.",
    },
    {
      numero: 3, role: "AJOUT", parDefaut: true, titrePdf: "La salle de bain de l'étage", nomCourt: "Salle de bain de l'étage", dureeJours: 7.5,
      intro: "Une grande douche en céramique de 58 x 36 po sans seuil, un bain encastré dans le coin de la fenêtre et un mur de vanité et de rangement. Produits de milieu de gamme.",
      descCourte: "Douche en céramique sans seuil, bain encastré, vanité et rangement",
      images: [
        { source: "configurateur", configurateurId: "<configurateur de la salle de bain>", ref: "ensemble", legende: "Vue d'ensemble" },
        { source: "configurateur", configurateurId: "<configurateur de la salle de bain>", ref: "bain", legende: "Bain encastré dans son podium de céramique" },
      ],
      sections: [
        { titre: "Douche en céramique 58 x 36 po", colonne: 1, puces: ["Entrée sans seuil, drain central", "Membrane d'étanchéité sur les murs et le plancher", "Murs en céramique métro blanche 3 x 12 jusqu'au plafond", "Vitre fixe de 10 mm, robinetterie de milieu de gamme, fini au choix"] },
        { titre: "Bain encastré", colonne: 1, puces: ["Bain en acrylique de 60 x 32 po à encastrer", "Podium et contour habillés de la céramique de la douche", "Robinet de bain assorti à la douche"] },
        { titre: "Plancher", colonne: 1, puces: ["Céramique 24 x 48 effet béton, 91 pi²"] },
        { titre: "Vanité et rangement", colonne: 2, puces: ["Vanité de 72 po à un lavabo, avec son comptoir et son lavabo", "Lingerie pleine hauteur près de la porte", "Armoire au-dessus de la toilette", "Robinet de lavabo, miroir et luminaire"] },
        { titre: "Plomberie, électricité et finition", colonne: 2, puces: ["Douche, bain, vanité et toilette neuve raccordés par un plombier licencié", "Électricité par un maître électricien", "Gypse, joints et peinture des murs et du plafond", "Nettoyage à la fin des travaux"] },
      ],
      faitParClient: ["Démolition de la salle de bain actuelle avant notre arrivée"],
    },
    {
      numero: 4, role: "AJOUT", parDefaut: true, titrePdf: "La salle de lavage", nomCourt: "Salle de lavage", dureeJours: 3.5,
      intro: "Un rafraîchissement : la toilette, le lavabo, la laveuse et la sécheuse restent.",
      descCourte: "Céramique neuve, armoires repeintes et peinture",
      images: [
        { source: "configurateur", configurateurId: "<configurateur de la salle de lavage>", ref: "ensemble", legende: "Vue d'ensemble" },
        { source: "configurateur", configurateurId: "<configurateur de la salle de lavage>", ref: "lavage", legende: "Armoires au-dessus de la laveuse" },
      ],
      sections: [
        { titre: "Inclus", puces: ["Céramique neuve 24 x 48, la même qu'au rez-de-chaussée", "Armoires au-dessus de la laveuse et de la sécheuse sablées et repeintes en grège", "Peinture des murs et du plafond", "On enlève et on remet la toilette et les électroménagers"] },
      ],
      faitParClient: ["Retrait du plancher actuel fait par vous"],
    },
    { numero: 5, ...ajout(1, "Comptoirs de quartz", "Quartz blanc à la place du stratifié, îlot compris : prise de gabarit, fabrication et installation") },
    { numero: 6, ...ajout(1, "Lumières encastrées au plafond", "Six lumières encastrées à DEL, posées et raccordées par un électricien") },
    { numero: 7, ...ajout(1, "Ruban DEL sous les armoires", "Ruban DEL blanc doux sous les armoires du haut, avec gradateur") },
    { numero: 8, ...ajout(1, "Suspensions au-dessus de l'îlot", "Deux suspensions, fournies, posées et raccordées") },
    { numero: 9, ...ajout(1, "Dosseret style zellige", "Carreau style zellige blanc cassé 3 x 12 à la place de la céramique métro") },
    { numero: 10, ...ajout(3, "Plancher chauffant", "Membrane et câble chauffant sous la céramique (hors douche), thermostat programmable, raccordé par un électricien") },
    { numero: 11, ...ajout(3, "Niche de douche", "Niche encastrée dans le mur de la douche, finie en céramique") },
    { numero: 12, ...ajout(3, "Drain linéaire", "Drain linéaire au fond de la douche, une seule pente, à la place du drain central") },
    { numero: 13, ...ajout(3, "Murs de douche style zellige", "Carreau style zellige blanc cassé 3 x 12 sur les murs de la douche et le podium du bain, à la place de la céramique métro") },
    { numero: 14, ...ajout(3, "Robinetterie or brossé", "Douche, bain et lavabo en fini or brossé") },
    { numero: 15, ...ajout(3, "Ruban DEL sous la vanité", "Éclairage d'ambiance sous la vanité") },
    { numero: 16, ...ajout(3, "Vanité et rangement sur mesure", "Vanité de 78 po et cabinet de rangement en chêne pâle faits par un ébéniste, comptoir de quartz blanc, à la place de la vanité de 72 po et de la lingerie") },
  ],
};
