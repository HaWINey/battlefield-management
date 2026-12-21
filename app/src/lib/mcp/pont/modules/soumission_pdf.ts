/**
 * Pont MCP — PDF de soumission détaillé (format « détaillé », plan 25) : app/(app)/devis/contenu-actions.ts.
 * Module « devis » (même page /devis, même fonction du forfait). Chaque entrée porte un EXEMPLE complet (SOU-2026-0121) :
 * Claude remplit tout sans HTML et sans deviner le schéma.
 */
import { creerBlocMateriaux, listerBlocsMateriaux, lireContenuPdf, modifierBlocMateriaux, modifierContenuSoumission } from "@/app/(app)/devis/contenu-actions";
import { BLOC_ARMOIRES_COMPTOIRS, EXEMPLE_CONTENU_DETAILLE } from "@/lib/soumissions/exemple-detaille";
import { LIMITES, SOURCES_IMAGE } from "@/lib/soumissions/contenu-pdf";
import { PRIX_MATERIAU } from "@/lib/soumissions/blocs-materiaux";
import { S, str, strOu, type ActionMcp } from "../types";

const IMAGE = {
  type: "object",
  description: "Image : configurateur = vue enregistrée du configurateur 3D lié (ref = id de la vue, configurateur_lire → vues[].id ; capture sans étiquettes ni menu) ; rendu = rendu IA du dossier (ref = id, rendus_lister) ; fichier = photo du dossier (ref = id du Document, fichiers_crm).",
  properties: { source: { type: "string", enum: [...SOURCES_IMAGE] }, ref: { type: "string" }, legende: { type: "string" }, configurateurId: { type: "string", description: "source configurateur : LEQUEL (un lead en a souvent plusieurs) ; absent = le plus récent lié" } },
  required: ["source", "ref"],
};

const OPTION = {
  type: "object",
  description: "Contenu d'UNE option (champs présents seulement ; null = effacer le champ).",
  properties: {
    numero: { type: "number", description: "Numéro de l'option (« Option N » de la soumission)" },
    role: { type: "string", enum: ["BASE", "CHOIX", "AJOUT"], description: "Rôle à la signature. Sans rôle : AJOUT si parent, sinon le rôle en vigueur" },
    groupe: { type: "string", description: "CHOIX : groupe d'options exclusives (ex. « disposition »)" },
    parent: { type: "number", description: "AJOUT : numéro de la PARTIE à laquelle il s'ajoute (il la requiert). Les options sans parent sont les PARTIES" },
    parDefaut: { type: "boolean", description: "Pré-cochée sur la page de signature" },
    titrePdf: { type: "string", description: "Titre de la page de l'option (« La cuisine »)" },
    nomCourt: { type: "string", description: "Nom court (encadrés de la couverture, tableaux) : « Cuisine »" },
    intro: { type: "string", description: "1-2 lignes sous le titre" },
    descCourte: { type: "string", description: "Description grise sous le nom dans le tableau des prix / des ajouts" },
    dureeJours: { type: "number", description: "Jours de travaux (0,5 près) : « Environ 6 jours de travaux »" },
    sections: { type: "array", description: `Ce qui est inclus, ${LIMITES.sections} sections au plus`, items: { type: "object", properties: { titre: { type: "string" }, puces: { type: "array", items: { type: "string" } }, colonne: { type: "number", enum: [1, 2] } }, required: ["titre", "puces"] } },
    faitParClient: { type: "array", items: { type: "string" }, description: "Puces de « Fait par vous »" },
    images: { type: "array", items: IMAGE, description: `${LIMITES.images} images au plus, côte à côte` },
    surfaces: { type: "array", description: "Tableau de surfaces à la place des images (total calculé)", items: { type: "object", properties: { piece: { type: "string" }, pi2: { type: "number" } }, required: ["piece", "pi2"] } },
    materiauxId: { type: "string", description: "Bloc Matériaux (blocs_materiaux.lister / creer) inséré après cette option" },
    note: { type: "string", description: "Petite note grise sous les images ou le tableau de surfaces" },
  },
  required: ["numero"],
};

const SOUMISSION = {
  type: "object",
  description: "Contenu de la soumission entière (champs présents seulement ; null = effacer).",
  properties: {
    titre: { type: "string", description: "Titre de la couverture (« Cuisine et salles de bain ») ; l'en-tête des pages = titre + nom de famille" },
    sousTitre: { type: "string", description: "Sur-titre rose de la couverture" },
    rabaisNote: { type: "string", description: "Ligne grise sous le rabais (« Une seule mobilisation, moins de jours de chantier »)" },
    introEtapes: { type: "string", description: "Intro de « Prochaines étapes » (défaut généré)" },
    etapes: { type: "array", description: "Exactement 3 cartes de « Prochaines étapes » (défaut généré)", items: { type: "object", properties: { titre: { type: "string" }, texte: { type: "string" } }, required: ["titre", "texte"] } },
    photosAvant: { type: "array", items: IMAGE, description: "Annexe « Photos des pièces actuelles » (source fichier, légende = pièce), 8 au plus ; absent = photos du lead sans légende" },
    introCouverture: { type: "string", description: "Court paragraphe d'intro de la couverture (AUCUN prix)" },
    imageCouverture: IMAGE,
    rabaisEnsemble: { type: "number", description: "Rabais AVANT taxes « si on fait tout dans le même chantier » : s'applique quand TOUTES les parties (options sans parent) sont cochées, peu importe les ajouts. Même montant dans le PDF, sur la page de signature et dans le contrat. Jamais avec un forfait (remplace le forfait d'une estimation)" },
    lireCesPrix: { type: "array", items: { type: "string" }, description: "Bloc « Comment lire ces prix »" },
    nonInclus: { type: "array", items: { type: "string" }, description: "Bloc « Non inclus »" },
    conditionsExtra: { type: "array", items: { type: "string" }, description: "Conditions EN PLUS de celles générées (validité 30 jours, finis, mesures, versements, garantie)" },
  },
};

const BLOC = {
  titre: S.texte("Titre du bloc (unique) : « Armoires et comptoirs : les choix possibles »"),
  intro: S.texte("Paragraphe sous le titre"),
  tableaux: {
    type: "array",
    description: "Tableaux « choix possibles » (1 à 6)",
    items: {
      type: "object",
      properties: {
        entete: { type: "string", description: "« Armoires », « Comptoirs »" },
        lignes: {
          type: "array",
          items: {
            type: "object",
            properties: {
              nom: { type: "string" }, sousTitre: { type: "string" }, avantages: { type: "string" }, desavantages: { type: "string" },
              prix: { type: "string", enum: [...PRIX_MATERIAU] }, inclus: { type: "boolean", description: "Choix de base (surligné)" },
            },
            required: ["nom", "avantages", "desavantages", "prix"],
          },
        },
      },
      required: ["entete", "lignes"],
    },
  },
  conseils: S.liste("Bloc « Notre conseil »"),
};

export const ACTIONS_SOUMISSION_PDF: ActionMcp[] = [
  {
    nom: "soumission.contenuModifier",
    module: "devis",
    categorie: "interne",
    description:
      "PDF de soumission DÉTAILLÉ (format « détaillé » : couverture, une page par option, matériaux, prix, ajouts, prochaines étapes) : écrit son contenu SANS HTML. Cible : quoteId OU estimationId. Patch : seuls les champs donnés changent, null efface. PARTIES = options sans `parent` ; AJOUTS = options avec `parent` (numéro de leur partie, qu'ils requièrent). `soumission.rabaisEnsemble` (avant taxes) s'applique quand toutes les parties sont cochées, peu importe les ajouts, et se voit pareil dans le PDF, la page de signature et le contrat. Soumission d'une estimation : contenu gardé sur l'estimation (suit nouvelle version et régénérations) ; estimation verrouillée = refus (estimation_nouvelle_version d'abord). Brouillon jamais ouvert : PDF refait au même numéro et au même lien (regenerer: false pour seulement enregistrer) ; soumission envoyée ou ouverte : PDF jamais touché. MONTRER à l'admin le classement parties / ajouts avant de l'appliquer. Après : soumission_voir_pages. N'envoie rien.",
    schema: {
      type: "object",
      properties: {
        quoteId: S.id("Soumission (get_quote)"),
        estimationId: S.id("Estimation (si pas de quoteId)"),
        soumission: SOUMISSION,
        options: { type: "array", items: OPTION, description: "Une entrée par option à changer" },
        regenerer: S.bool("Défaut true : refaire le PDF d'un brouillon jamais ouvert"),
      },
    },
    exemple: EXEMPLE_CONTENU_DETAILLE,
    appeler: (a) => modifierContenuSoumission({ quoteId: strOu(a.quoteId) ?? null, estimationId: strOu(a.estimationId) ?? null, soumission: a.soumission, options: a.options, regenerer: a.regenerer === false ? false : null }),
  },
  {
    nom: "soumission.contenuLire",
    module: "devis",
    categorie: "lecture",
    description: "Contenu actuel du PDF détaillé d'une soumission ou d'une estimation (ce que soumission.contenuModifier a écrit) : { soumission, options par numéro }, et sa source (estimation ou brouillon).",
    schema: { type: "object", properties: { quoteId: S.id("Soumission"), estimationId: S.id("Estimation") } },
    appeler: (a) => lireContenuPdf({ quoteId: strOu(a.quoteId) ?? null, estimationId: strOu(a.estimationId) ?? null }),
  },
  {
    nom: "blocs_materiaux.lister",
    module: "devis",
    categorie: "lecture",
    description: "Bibliothèque des blocs « Matériaux » du PDF détaillé (tableaux de choix possibles + « Notre conseil »), réutilisables d'un client à l'autre. id à mettre dans options[].materiauxId de soumission.contenuModifier.",
    schema: { type: "object", properties: { recherche: S.texte("Mot du titre (facultatif)") } },
    appeler: (a) => listerBlocsMateriaux(strOu(a.recherche) ?? null),
  },
  {
    nom: "blocs_materiaux.creer",
    module: "devis",
    categorie: "interne",
    description: `Crée un bloc « Matériaux » (titre unique). Prix de chaque ligne : ${PRIX_MATERIAU.join(", ")} ; inclus: true = choix de base (surligné). Renvoie son id.`,
    schema: { type: "object", properties: BLOC, required: ["titre", "tableaux"] },
    exemple: BLOC_ARMOIRES_COMPTOIRS,
    appeler: (a) => creerBlocMateriaux({ titre: a.titre, intro: a.intro, tableaux: a.tableaux, conseils: a.conseils }),
  },
  {
    nom: "blocs_materiaux.modifier",
    module: "devis",
    categorie: "interne",
    description: "Modifie un bloc « Matériaux » : seuls les champs donnés changent (tableaux REMPLACE tous les tableaux). Les PDF déjà générés ne changent pas ; une régénération prend le bloc à jour.",
    schema: { type: "object", properties: { id: S.id("Bloc (blocs_materiaux.lister)"), ...BLOC }, required: ["id"] },
    exemple: { id: "<id du bloc>", conseils: BLOC_ARMOIRES_COMPTOIRS.conseils },
    appeler: (a) => {
      const champs = Object.fromEntries(["titre", "intro", "tableaux", "conseils"].filter((k) => a[k] !== undefined).map((k) => [k, a[k]]));
      return modifierBlocMateriaux(str(a.id), champs);
    },
  },
];
