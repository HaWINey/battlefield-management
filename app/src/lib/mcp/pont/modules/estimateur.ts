/**
 * Pont MCP — module estimateur (plan 18) : Estimateur V2 (app/(app)/estimations/…), historique et calibration,
 * bibliothèque (tâches, équipements, politique de prix, constantes). Voir modules/leads.ts pour le modèle.
 *
 * Outils MCP déjà existants (tools.ts, outils-estimation.ts, outils-catalogue.ts) : estimer, creer_estimation_brouillon,
 * modifier_estimation (opérations en lot + recalcul), calculer_estimation, detail_estimation, assemblages, taux_production,
 * historique_semblable, chercher_produits, lier_produit_materiau, enregistrer_prix_materiau, creer_materiau,
 * enregistrer_tarif_equipement. Les entrées ci-dessous appellent les actions de l'INTERFACE : plus complètes (gammes,
 * ajustements d'option, versions, soumission client, proposition IA, chat, prix web, relevés) et avec leur audit.
 */
import { CONCEPTION, GARANTIE, NOUVEAU_PROJET, PROJET_ID, choixMcp } from "@/lib/mcp/choix-soumission";
import {
  ajouterDepuisVerifications,
  ajouterLigne,
  ajouterOption,
  ajusterLigne,
  ajusterOption,
  calculerEstimation,
  chercherPrixWeb,
  confirmerLigne,
  creerEstimation,
  rattacherClient,
  supprimerEstimation,
  choisirRendus,
  choisirPlanches,
  appliquerPlanches,
  etatPrixWeb,
  genererGammes,
  genererSoumissionClient,
  majEstimation,
  majLigne,
  majOption,
  mesurerSurImage,
  motifAjustementLigne,
  nouvelleVersion,
  ouvrirVersionModifiable,
  proposerAvecIa,
  rattacherLead,
  reglerSansRecette,
  remplirDepuisReleve,
  retirerGammes,
  supprimerLigne,
  supprimerOption,
  travauxSansRecette,
} from "@/app/(app)/estimations/actions";
import { annulerTourChat, chargerChatEstimation, discuterEstimation, effacerChatEstimation } from "@/app/(app)/estimations/[id]/chat-actions";
import {
  corrigerDocumentAction,
  creerLot,
  deciderDocumentAction,
  lancerAnalyse,
  marquerVersionAction,
  relancerDocumentAction,
  reprendreAnalyse,
  validerSansAlerteAction,
} from "@/app/(app)/estimations/historique/actions";
import {
  accepterValeursAction,
  analyserHistoriqueAction,
  garderValeursAction,
  refuserValeursAction,
  retirerValeursAction,
} from "@/app/(app)/estimations/historique/actions-estimateur";
import { supprimerDocumentAction, supprimerLotAction } from "@/app/(app)/estimations/historique/actions-donnees";
import {
  ajouterPrixMateriau,
  appliquerCalibration,
  chercherProduits,
  lierProduit,
  majConstante,
  majEquipement,
  majPolitique,
  majTache,
  testerAssemblage,
} from "@/app/(app)/estimations/bibliotheque/actions";
import { prismaOrg } from "@/lib/organisation/db";
import { regenererSoumissionDevis } from "@/app/(app)/devis/actions";
import type { modifierEstimationOperations } from "@/lib/mcp/outils-estimation";
import { publicQuoteUrl, publicSignUrl } from "@/lib/public-link";
import { rendusDuDossier } from "@/lib/rendus/lister";
import type { AjustementLigne, AjustementOption } from "@/lib/estimate/types";
import type { RefImage } from "@/lib/estimate/mesure-image";
import { S, booleen, exigerRole, fd, liste, nombre, str, strOu, type ActionMcp } from "../types";

const TYPES = ["EXTERIEUR", "RENOVATION_INTERIEURE"] as const;
type Mesures = Record<string, number | string | boolean>;
const objet = <T>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;
const num = (v: unknown): string => (nombre(v) === undefined ? "" : String(nombre(v)));
const VERROU = "Refusé si l'estimation est verrouillée (soumission ENVOYÉE au client ou signée) : créer d'abord une nouvelle version (estimations.nouvelleVersion). Tant que la soumission est un BROUILLON, l'estimation reste modifiable ; refaire ensuite le PDF par regenerer_soumission (ou tout en un appel : estimations.modifierEtRegenerer).";


const CHAMPS_POLITIQUE = ["tauxHoraireCout", "repasParPersonneJour", "heuresParJour", "tailleEquipeMax", "markupMateriaux", "markupEquipement", "markupSousTraitance", "markupMainOeuvre", "margeBruteMinPct", "contingenceDefautPct", "mobilisationForfait", "prixMinimumProjet", "arrondi", "acomptePct", "rayonInclusKm", "coutKmCamion"] as const;

export const ACTIONS_ESTIMATEUR: ActionMcp[] = [
  // ── Estimation : fiche, options, lignes ────────────────────────────────────
  {
    nom: "estimations.creer",
    module: "estimateur",
    categorie: "interne",
    description: "Crée une estimation V2 VIDE (une « Option 1 » sans ligne), reliée ou non à un lead et/ou à un client (fiche client sans lead : le client fournit les coordonnées de la soumission) ; renvoie son lien (/estimations/<id>). Pour créer avec options et lignes d'un coup : outil creer_estimation_brouillon.",
    schema: { type: "object", properties: { titre: S.texte("Titre (défaut « Nouvelle estimation »)"), typeSoumission: S.choix(TYPES, "Type (défaut EXTERIEUR)"), leadId: S.id("Lead"), clientId: S.id("Client"), plancheId: S.id("Planche de matériaux du même dossier : ses rendus sont joints, ses matériaux repris (puis estimations.appliquerPlanches après l'ajout des lignes)") }, required: [] },
    appeler: (a) => creerEstimation(fd({ titre: str(a.titre), typeSoumission: str(a.typeSoumission) || "EXTERIEUR", leadId: str(a.leadId), clientId: str(a.clientId), plancheId: str(a.plancheId) })),
  },
  {
    nom: "estimations.modifier",
    module: "estimateur",
    categorie: "interne",
    description: `Modifie l'en-tête d'une estimation : titre, facteurs (REMPLACE l'objet, ex. {"ACCES":"difficile"}), contingence %, distance km, temps de trajet, adresse. Seuls les champs fournis changent. Ne recalcule pas (calculer_estimation). ${VERROU}`,
    schema: {
      type: "object",
      properties: {
        id: S.id("Estimation"),
        titre: S.texte("Titre"),
        facteurs: S.objet("Facteurs (remplace tout l'objet)"),
        contingencePct: S.nombre("Contingence %"),
        distanceKm: S.nombre("Distance (km)"),
        tempsTrajetMin: S.nombre("Temps de trajet (min)"),
        adresse: S.texte("Adresse du chantier"),
      },
      required: ["id"],
    },
    appeler: (a) => {
      const p: Parameters<typeof majEstimation>[1] = {};
      if (a.titre !== undefined) p.titre = str(a.titre);
      if (a.facteurs !== undefined) p.facteurs = objet<Record<string, string>>(a.facteurs) ?? {};
      if (a.contingencePct !== undefined) p.contingencePct = nombre(a.contingencePct) ?? null;
      if (a.distanceKm !== undefined) p.distanceKm = nombre(a.distanceKm) ?? null;
      if (a.tempsTrajetMin !== undefined) p.tempsTrajetMin = nombre(a.tempsTrajetMin) == null ? null : Math.round(nombre(a.tempsTrajetMin)!);
      if (a.adresse !== undefined) p.adresse = strOu(a.adresse) ?? null;
      return majEstimation(str(a.id), p);
    },
  },
  {
    nom: "estimations.rattacherLead",
    module: "estimateur",
    categorie: "interne",
    description: `Rattache l'estimation à un lead (vide = détacher). Un lead OU un client (estimation créée depuis une fiche client) est requis pour générer la soumission client. ${VERROU}`,
    schema: { type: "object", properties: { id: S.id("Estimation"), leadId: S.id("Lead (vide = aucun)") }, required: ["id"] },
    appeler: (a) => rattacherLead(str(a.id), strOu(a.leadId) ?? null),
  },
  {
    nom: "estimations.rattacherClient",
    outil: "estimation_rattacher_client",
    module: "estimateur",
    categorie: "interne",
    description: `Rattache l'estimation à une fiche CLIENT (vide = détacher) : sert quand elle a été créée sans client ni lead, ou pour un nouveau projet d'un client déjà servi. ${VERROU}`,
    schema: { type: "object", properties: { id: S.id("Estimation"), clientId: S.id("Client (vide = aucun)") }, required: ["id"] },
    appeler: (a) => rattacherClient(str(a.id), strOu(a.clientId) ?? null),
  },
  {
    nom: "estimations.supprimer",
    outil: "estimation_supprimer",
    module: "estimateur",
    categorie: "suppression",
    description: "Supprime DÉFINITIVEMENT une estimation de travail (ses options et ses lignes). Refusé si elle est verrouillée, si sa soumission est envoyée ou signée, si son brouillon de soumission existe encore (l'annuler d'abord : devis_annuler_brouillon) ou si elle a des demandes de prix. Une soumission annulée ou refusée reste au dossier.",
    schema: { type: "object", properties: { id: S.id("Estimation") }, required: ["id"] },
    appeler: (a) => supprimerEstimation(str(a.id)),
  },
  {
    nom: "estimations.rendusDossier",
    module: "estimateur",
    categorie: "lecture",
    description: "Rendus IA du dossier d'une estimation (son lead, son client et les leads de ce client) : id, nom, date, et ceux déjà joints à la soumission (renduIds, dans l'ordre du PDF).",
    schema: { type: "object", properties: { id: S.id("Estimation") }, required: ["id"] },
    appeler: async (a) => {
      const db = (await prismaOrg()).db;
      const e = await db.estimate.findUnique({ where: { id: str(a.id) }, select: { leadId: true, clientId: true, renduIds: true } });
      if (!e) return { ok: false, error: "Estimation introuvable." };
      const clientId = e.clientId ?? (e.leadId ? (await db.lead.findUnique({ where: { id: e.leadId }, select: { clientId: true } }))?.clientId ?? null : null);
      return { ok: true, rendus: await rendusDuDossier({ leadId: e.leadId, clientId }), renduIds: e.renduIds };
    },
  },
  {
    nom: "estimations.choisirRendus",
    module: "estimateur",
    categorie: "interne",
    description: `Choisit les rendus IA joints à la soumission (page « Votre projet en images » du PDF et du Word, avec la mention « image d'inspiration IA »). Liste ORDONNÉE d'ids de rendus du dossier (voir estimations.rendusDossier), 4 au plus ; liste vide = aucun. ${VERROU}`,
    schema: { type: "object", properties: { id: S.id("Estimation"), ids: S.liste("Ids des rendus (Document), dans l'ordre du PDF") }, required: ["id", "ids"] },
    appeler: (a) => choisirRendus(str(a.id), liste(a.ids)),
  },
  {
    nom: "estimations.choisirPlanches",
    module: "estimateur",
    categorie: "interne",
    description: `Planches de matériaux reprises par l'estimation (liste COMPLÈTE d'ids, voir planches_lister ; vide = aucune). Les rendus des planches ajoutées sont joints (4 au plus), leurs matériaux du catalogue sont placés dans les paramètres « materiau » des lignes (options ordinaires et gamme Standard) et la soumission reçoit la section « Vos choix de matériaux ». Renvoie appliques et aRelier (à chiffrer à la main). ${VERROU}`,
    schema: { type: "object", properties: { id: S.id("Estimation"), ids: S.liste("Ids des planches (PlancheMateriaux)") }, required: ["id", "ids"] },
    appeler: (a) => choisirPlanches(str(a.id), liste(a.ids)),
  },
  {
    nom: "estimations.appliquerPlanches",
    module: "estimateur",
    categorie: "interne",
    description: `Réapplique les matériaux des planches de l'estimation à ses lignes (après l'ajout de lignes ou un changement de planche). Renvoie maj, appliques et aRelier. ${VERROU}`,
    schema: { type: "object", properties: { id: S.id("Estimation") }, required: ["id"] },
    appeler: (a) => appliquerPlanches(str(a.id)),
  },
  {
    nom: "estimations.ajouterOption",
    module: "estimateur",
    categorie: "interne",
    description: `Ajoute une option vide (« Option N ») à l'estimation ; renvoie son id. ${VERROU}`,
    schema: { type: "object", properties: { estimateId: S.id("Estimation") }, required: ["estimateId"] },
    appeler: (a) => ajouterOption(str(a.estimateId)),
  },
  {
    nom: "estimations.modifierOption",
    module: "estimateur",
    categorie: "interne",
    description: `Modifie une option : titre, description, incluse dans le forfait, étapes « Travaux inclus » imprimées. Seuls les champs fournis changent. \`etapesClient\` (liste de textes, dans l'ordre réel du chantier) REMPLACE les étapes des recettes dans le PDF ; null ou [] = revenir aux étapes automatiques (fusion des recettes sans doublon). ${VERROU}`,
    schema: { type: "object", properties: { optionId: S.id("Option"), titre: S.texte("Titre"), description: S.texte("Description (vide = aucune)"), inclusDansForfait: S.bool("Comptée dans le forfait"), etapesClient: { type: ["array", "null"], items: { type: "string" }, description: "Étapes « Travaux inclus » écrites à la main, dans l'ordre (null = automatique)" } }, required: ["optionId"] },
    appeler: (a) =>
      majOption(str(a.optionId), {
        ...(a.etapesClient !== undefined ? { etapesClientPerso: Array.isArray(a.etapesClient) ? a.etapesClient.map(String) : null } : {}),
        ...(a.titre !== undefined ? { titre: str(a.titre) } : {}),
        ...(a.description !== undefined ? { description: strOu(a.description) ?? null } : {}),
        ...(a.inclusDansForfait !== undefined ? { inclusDansForfait: booleen(a.inclusDansForfait) } : {}),
      }),
  },
  {
    nom: "estimations.supprimerOption",
    module: "estimateur",
    // Même règle que modifier_estimation (op supprimer_option) : interne tant que l'estimation n'est pas verrouillée
    // (soumission jamais envoyée) ; envoyée = verrouillée, refusé par l'action. Dire à l'admin avant de supprimer.
    categorie: "interne",
    description: `Supprime une option et ses lignes (les options suivantes sont renumérotées) d'une estimation encore modifiable ; le dire à l'admin avant. ${VERROU}`,
    schema: { type: "object", properties: { optionId: S.id("Option") }, required: ["optionId"] },
    appeler: (a) => supprimerOption(str(a.optionId)),
  },
  {
    nom: "estimations.ajouterLigne",
    module: "estimateur",
    categorie: "interne",
    description: `Ajoute à une option une ligne de travail (assemblage/recette ACTIF, dernière version) sans mesures ; renvoie l'id de la ligne (mesures ensuite par estimations.modifierLigne). Codes : outil assemblages. ${VERROU}`,
    schema: { type: "object", properties: { optionId: S.id("Option"), assemblyCode: S.texte("Code de l'assemblage") }, required: ["optionId", "assemblyCode"] },
    appeler: (a) => ajouterLigne(str(a.optionId), str(a.assemblyCode)),
  },
  {
    nom: "estimations.ajouterDepuisVerifications",
    module: "estimateur",
    categorie: "interne",
    description: `Ajoute à une option les lignes proposées par les VÉRIFICATIONS d'une fiche de relevé (fiches.verificationsLire) : AUTONIVELANT (plancher hors niveau), AJUSTEMENT_ARMOIRES (cales et temps), REDRESSEMENT_MUR (fourrures, ragréage). Une ligne déjà venue du même relevé est mise à jour, pas doublée. Les fileurs d'armoires ne deviennent jamais une ligne : ils se commandent chez le fabricant (Milmonde). Renvoie ajoutees, majs, fileurs, sansRecette (à reprendre à la main). ${VERROU}`,
    schema: { type: "object", properties: { optionId: S.id("Option"), ficheId: S.id("Fiche de relevé") }, required: ["optionId", "ficheId"] },
    appeler: (a) => ajouterDepuisVerifications(str(a.optionId), str(a.ficheId)),
  },
  {
    nom: "estimations.modifierLigne",
    module: "estimateur",
    categorie: "interne",
    description: `Modifie une ligne : \`mesures\` REMPLACE l'objet des mesures (relire detail_estimation et fusionner), \`facteursLigne\` (null = retirer). La source de la mesure suit la règle de l'écran (saisie). ${VERROU}`,
    schema: { type: "object", properties: { ligneId: S.id("Ligne"), mesures: S.objet("Mesures complètes {param: valeur}"), facteursLigne: S.objet("Facteurs propres à la ligne (null = aucun)") }, required: ["ligneId"] },
    appeler: (a) =>
      majLigne(str(a.ligneId), {
        ...(a.mesures !== undefined ? { mesures: objet<Mesures>(a.mesures) ?? {} } : {}),
        ...(a.facteursLigne !== undefined ? { facteursLigne: a.facteursLigne === null ? null : objet<Record<string, string>>(a.facteursLigne) } : {}),
      }),
  },
  {
    nom: "estimations.confirmerLigne",
    module: "estimateur",
    categorie: "interne",
    description: `Confirme les mesures d'une ligne proposée par l'IA (« à confirmer » → saisie), sans les changer. À faire seulement quand l'admin a validé les mesures. ${VERROU}`,
    schema: { type: "object", properties: { ligneId: S.id("Ligne") }, required: ["ligneId"] },
    appeler: (a) => confirmerLigne(str(a.ligneId)),
  },
  {
    nom: "estimations.supprimerLigne",
    module: "estimateur",
    // Même règle que modifier_estimation (op supprimer_ligne) : voir estimations.supprimerOption.
    categorie: "interne",
    description: `Supprime une ligne d'une estimation encore modifiable ; le dire à l'admin avant. ${VERROU}`,
    schema: { type: "object", properties: { ligneId: S.id("Ligne") }, required: ["ligneId"] },
    appeler: (a) => supprimerLigne(str(a.ligneId)),
  },
  {
    nom: "estimations.ajusterLigne",
    module: "estimateur",
    categorie: "interne",
    description: `Ajustement manuel d'une ligne, tracé : TACHE (ref = code tâche, heures-personne), MATERIAU (ref = code matériau, champ quantite ou prixUnitaire), PRIX (montant + ou − de la ligne). valeur null = retirer l'ajustement. Motif conseillé. ${VERROU}`,
    schema: {
      type: "object",
      properties: {
        ligneId: S.id("Ligne"),
        type: S.choix(["TACHE", "MATERIAU", "PRIX"], "Type d'ajustement"),
        ref: S.texte("Code de la tâche ou du matériau (PRIX : ignoré)"),
        champ: S.choix(["heures", "quantite", "prixUnitaire", "montant"], "Champ (MATERIAU : quantite ou prixUnitaire)"),
        valeur: { type: ["number", "null"], description: "Nouvelle valeur ; null = retirer" },
        motif: S.texte("Pourquoi"),
      },
      required: ["ligneId", "type"],
    },
    appeler: (a) =>
      ajusterLigne(str(a.ligneId), {
        type: str(a.type) as AjustementLigne["type"],
        ref: str(a.ref),
        champ: (strOu(a.champ) as AjustementLigne["champ"]) ?? undefined,
        valeur: a.valeur === null || a.valeur === undefined ? null : nombre(a.valeur) ?? NaN,
        motif: strOu(a.motif),
      }),
  },
  {
    nom: "estimations.motifAjustement",
    module: "estimateur",
    categorie: "interne",
    description: `Change seulement le motif d'un ajustement de ligne existant. ${VERROU}`,
    schema: {
      type: "object",
      properties: { ligneId: S.id("Ligne"), type: S.choix(["TACHE", "MATERIAU", "PRIX"], "Type"), ref: S.texte("Code visé (PRIX : LIGNE)"), champ: S.choix(["heures", "quantite", "prixUnitaire", "montant"], "Champ"), motif: S.texte("Nouveau motif") },
      required: ["ligneId", "type", "ref", "champ", "motif"],
    },
    appeler: (a) => motifAjustementLigne(str(a.ligneId), { type: str(a.type) as AjustementLigne["type"], ref: str(a.ref), champ: str(a.champ) as AjustementLigne["champ"], motif: str(a.motif) }),
  },
  {
    nom: "estimations.ajusterOption",
    module: "estimateur",
    categorie: "interne",
    description: `Ajustement au niveau d'une OPTION (absent de modifier_estimation) : PRIX_CIBLE (prix de vente visé), EQUIPE (1 à 20 personnes), EQUIPEMENT (ref = code, champ jours ou cout), SOUS_TRAITANCE (ref = sous-traitant, cout). valeur null = retour au calcul. ${VERROU}`,
    schema: {
      type: "object",
      properties: {
        optionId: S.id("Option"),
        type: S.choix(["PRIX_CIBLE", "EQUIPE", "EQUIPEMENT", "SOUS_TRAITANCE"], "Type"),
        ref: S.texte("Code de l'équipement ou référence du sous-traitant"),
        champ: S.choix(["jours", "cout"], "EQUIPEMENT : jours ou cout"),
        valeur: { type: ["number", "null"], description: "Valeur ; null = retirer" },
        motif: S.texte("Pourquoi"),
      },
      required: ["optionId", "type"],
    },
    appeler: (a) =>
      ajusterOption(str(a.optionId), {
        type: str(a.type) as AjustementOption["type"],
        ref: strOu(a.ref),
        champ: str(a.champ) === "jours" ? "jours" : str(a.champ) === "cout" ? "cout" : undefined,
        valeur: a.valeur === null || a.valeur === undefined ? null : nombre(a.valeur) ?? NaN,
        motif: strOu(a.motif),
      }),
  },
  {
    nom: "estimations.genererGammes",
    module: "estimateur",
    categorie: "interne",
    description: `3 gammes : l'option devient « Standard » et deux copies sont créées (« Économique », « Haut de gamme ») avec les matériaux choisis par ligne et paramètre (\`choix\` : { ligneId, cle (paramètre matériau), eco, haut } = codes de matériaux). Les 3 options sont au choix du client, hors forfait ; les choix sont gardés pour la prochaine fois. ${VERROU}`,
    schema: {
      type: "object",
      properties: {
        optionId: S.id("Option d'origine"),
        choix: { type: "array", items: { type: "object", properties: { ligneId: { type: "string" }, cle: { type: "string" }, eco: { type: "string" }, haut: { type: "string" } }, required: ["ligneId", "cle"] } },
      },
      required: ["optionId", "choix"],
    },
    appeler: (a) =>
      genererGammes(
        str(a.optionId),
        (Array.isArray(a.choix) ? a.choix : []).map((c: Record<string, unknown>) => ({ ligneId: str(c.ligneId), cle: str(c.cle), eco: str(c.eco), haut: str(c.haut) })),
      ),
  },
  {
    nom: "estimations.retirerGammes",
    module: "estimateur",
    categorie: "suppression",
    description: `Retire un groupe de gammes : garde l'option donnée (redevient ordinaire) et SUPPRIME les deux autres gammes. ${VERROU}`,
    schema: { type: "object", properties: { optionId: S.id("Option à garder") }, required: ["optionId"] },
    appeler: (a) => retirerGammes(str(a.optionId)),
  },
  {
    nom: "estimations.remplirDepuisReleve",
    module: "estimateur",
    categorie: "interne",
    description: `Remplit les mesures d'une ligne depuis une fiche de relevé de pièce (module fiches) ; renvoie les mesures manquantes et estimées. Travaux reliés : planchers, céramique, gypse et peinture, comptoir, et depuis 2026-12-15 DEMOLITION_INTERIEURE (murs à démolir, plancher à arracher), CERAMIQUE_DOUCHE (zones murales relevées), PLAFOND_GYPSE. ${VERROU}`,
    schema: { type: "object", properties: { ligneId: S.id("Ligne"), ficheId: S.id("Fiche de relevé") }, required: ["ligneId", "ficheId"] },
    appeler: (a) => remplirDepuisReleve(str(a.ligneId), str(a.ficheId)),
  },
  {
    nom: "estimations.proposerIa",
    module: "estimateur",
    categorie: "interne",
    description: `L'IA (payante) propose des options et lignes (assemblages existants + mesures « à confirmer ») depuis la demande du client, plus questions et hypothèses ; remplace l'option vide d'une estimation neuve, sinon ajoute à la suite. Travaux sans recette gardés comme bloquants. Aucun prix inventé. ${VERROU}`,
    schema: { type: "object", properties: { id: S.id("Estimation"), demande: S.texte("Demande du client (au moins une phrase)") }, required: ["id", "demande"] },
    appeler: (a) => proposerAvecIa(str(a.id), str(a.demande)),
  },
  {
    nom: "estimations.reglerSansRecette",
    module: "estimateur",
    categorie: "interne",
    description: `Marque « réglé » un travail sans recette (ajouté à la main ou pas à faire) : il ne bloque plus la soumission. Texte exact : estimateur.travauxSansRecette. ${VERROU}`,
    schema: { type: "object", properties: { id: S.id("Estimation"), texte: S.texte("Texte exact du travail sans recette") }, required: ["id", "texte"] },
    appeler: (a) => reglerSansRecette(str(a.id), str(a.texte)),
  },
  {
    nom: "estimations.chercherPrixWeb",
    module: "estimateur",
    operateurSeulement: true,
    categorie: "interne",
    description: `Lance la recherche sur le web des prix de matériaux manquants (service Claude Code du poste local, en arrière-plan), même si déjà cherchés cette semaine. Prix trouvés = non bloquants, à vérifier. État : estimations.etatPrixWeb. ${VERROU}`,
    schema: { type: "object", properties: { id: S.id("Estimation") }, required: ["id"] },
    appeler: (a) => chercherPrixWeb(str(a.id)),
  },
  {
    nom: "estimations.etatPrixWeb",
    module: "estimateur",
    categorie: "lecture",
    description: "État de la recherche de prix sur le web d'une estimation (service actif, recherche en cours).",
    schema: { type: "object", properties: { id: S.id("Estimation") }, required: ["id"] },
    appeler: (a) => etatPrixWeb(str(a.id)),
  },
  {
    nom: "estimations.genererSoumission",
    module: "estimateur",
    outil: "estimation_generer_soumission",
    categorie: "interne",
    description:
      "Génère la soumission CLIENT depuis l'estimation recalculée (même PDF, page de signature et forfait que la Soumission IA) : crée le devis en BROUILLON (PDF + DOCX en Documents). L'estimation reste MODIFIABLE tant que la soumission est un brouillon (verrouillée à l'envoi) : après une correction, refaire le PDF par regenerer_soumission (même numéro, même lien) au lieu de générer de nouveau. Exige un lead ou un client rattaché et aucun bloquant. N'ENVOIE RIEN au client : renvoie quoteId, numéro et le texte du courriel avec lien de signature ; l'envoi se fait ensuite par send_quote (approbation). `gammesEnvoyees` : numéros des options-gammes à proposer (toutes par défaut). Choix faits AVANT de générer : `versements` = modalités de paiement en % (2 à 4, total 100 : [20,80], [30,70], [30,30,40]…), `garantie` = { active, dureeMois, texte? } (ex. { active: true, dureeMois: 12 } → « Garantie de 1 an sur la main-d'œuvre » ; texte libre = remplace la phrase ; défaut : celui de l'entreprise), `garantie2ans` (ancien choix, true = 24 mois), `recommandee` (numéro de l'option mise de l'avant « Notre recommandation » ; aucune par défaut), `dateValidite` AAAA-MM-JJ (« Prix garanti jusqu'au … » ; défaut : validité habituelle), `conception` (section « Votre conception » du configurateur 3D lié : vues 3D, image réaliste, récapitulatif des choix ; défaut : incluse s'il y en a un ; false = l'écarter). `projetId` = « Ajout au projet » : à la SIGNATURE, la soumission s'ajoute au plan de ce projet ACTIF du même client (remerciement simple, sans nouveau dépôt) au lieu d'ouvrir un nouveau projet ; `nouveauProjet: true` = nouveau projet (défaut). Sans choix : avertissement si le client a déjà un projet actif.",
    schema: {
      type: "object",
      properties: {
        id: S.id("Estimation"),
        gammesEnvoyees: { type: "array", items: { type: "number" }, description: "Numéros des gammes à envoyer (défaut : toutes)" },
        versements: { type: "array", items: { type: "number" }, description: "Modalités de paiement en %, ex. [30, 30, 40] (défaut : acompte de la politique de prix)" },
        garantie: GARANTIE,
        conception: CONCEPTION,
        garantie2ans: { type: "boolean", description: "Ancien choix : garantie de 2 ans imprimée (garantie a priorité)" },
        recommandee: { type: "number", description: "Numéro de l'option mise de l'avant (défaut : aucune)" },
        dateValidite: S.date("Date de validité AAAA-MM-JJ imprimée « Prix garanti jusqu'au … »"),
        projetId: PROJET_ID,
        nouveauProjet: NOUVEAU_PROJET,
      },
      required: ["id"],
    },
    appeler: (a) =>
      genererSoumissionClient(str(a.id), Array.isArray(a.gammesEnvoyees) ? a.gammesEnvoyees.map(Number).filter(Number.isFinite) : undefined, choixMcp(a)),
  },
  {
    nom: "estimations.calculer",
    module: "estimateur",
    categorie: "interne",
    description: "Recalcule une estimation avec le catalogue et les prix à jour et garde le résultat sur l'estimation (statut CALCULE) ; renvoie le résultat COMPLET du moteur (volumineux). Résumé compact : outil calculer_estimation.",
    schema: { type: "object", properties: { id: S.id("Estimation") }, required: ["id"] },
    appeler: (a) => calculerEstimation(str(a.id)),
  },
  {
    nom: "estimations.mesurerSurImage",
    module: "estimateur",
    categorie: "interne",
    description: `Écrit une mesure (paramètre NOMBRE de la recette, arrondi au dixième) prise sur la carte satellite (CARTE) ou sur un plan (PLAN), avec ses formes dessinées facultatives (points [lat,lng] ou [x,y]). ${VERROU}`,
    schema: {
      type: "object",
      properties: {
        ligneId: S.id("Ligne"),
        param: S.texte("Clé du paramètre (ex. surface_pi2)"),
        valeur: S.nombre("Valeur mesurée (> 0)"),
        source: S.choix(["CARTE", "PLAN"], "Où la mesure a été prise"),
        formes: { type: "array", description: "Formes : { type: longueur|surface, points: [[a,b],…] }", items: { type: "object" } },
        piParPx: S.nombre("PLAN : pieds par pixel"),
      },
      required: ["ligneId", "param", "valeur", "source"],
    },
    appeler: (a) =>
      mesurerSurImage(str(a.ligneId), str(a.param), nombre(a.valeur) ?? NaN, {
        source: str(a.source) === "PLAN" ? "PLAN" : "CARTE",
        params: [str(a.param)],
        formes: (Array.isArray(a.formes) ? a.formes : []) as RefImage["formes"],
        piParPx: nombre(a.piParPx) ?? null,
      }),
  },
  {
    nom: "estimations.nouvelleVersion",
    outil: "estimation_nouvelle_version",
    module: "estimateur",
    categorie: "interne",
    description: "Crée une nouvelle version modifiable (version + 1) d'une estimation (options, lignes, ajustements, gammes copiés) ; l'ancienne reste consultable. Renvoie l'id de la copie.",
    schema: { type: "object", properties: { id: S.id("Estimation") }, required: ["id"] },
    appeler: (a) => nouvelleVersion(str(a.id)),
  },
  {
    nom: "estimations.modifierEtRegenerer",
    outil: "soumission_modifier_regenerer",
    module: "estimateur",
    categorie: "interne",
    description:
      "EN UN APPEL : applique des `operations` (mêmes opérations que l'outil modifier_estimation) à l'estimation d'origine d'une soumission BROUILLON, la recalcule, puis refait son PDF (MÊME numéro SOU, MÊME lien de signature). Refusé AVANT toute modification si la soumission est envoyée, signée, annulée ou déjà ouverte par le client. Si une opération échoue, le PDF n'est PAS refait (corriger puis rappeler). Choix facultatifs comme regenerer_soumission (versements, garantie, recommandee, dateValidite, conception ; non fournis = ceux en vigueur, voir get_quote → choix). `operations` vide = regénérer seulement. N'envoie rien.",
    schema: {
      type: "object",
      properties: {
        quoteId: S.id("Devis (id ou numéro SOU-…) en BROUILLON, tiré d'une estimation"),
        operations: { type: "array", items: { type: "object" }, description: "Opérations de modifier_estimation, dans l'ordre (ajouter_option, modifier_option, supprimer_option, ajouter_ligne, modifier_ligne, supprimer_ligne, ajuster, modifier_estimation)" },
        versements: { type: "array", items: { type: "number" }, description: "Modalités de paiement en %, ex. [30, 70]" },
        garantie: GARANTIE,
        conception: CONCEPTION,
        garantie2ans: S.bool("Ancien choix : garantie de 2 ans"),
        dateValidite: S.date("Date de validité AAAA-MM-JJ (posée aussi sur le devis)"),
        recommandee: S.nombre("Numéro de l'option mise de l'avant"),
      },
      required: ["quoteId"],
    },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const cle = str(a.quoteId);
      const { db } = await prismaOrg();
      const q = await db.quote.findFirst({ where: { OR: [{ id: cle }, { numero: cle }] }, select: { id: true, numero: true, status: true, signedAt: true, brouillonAnnuleLe: true, _count: { select: { vues: true } } } });
      if (!q) return { ok: false, error: "Soumission introuvable." };
      // Verrou à l'envoi vérifié AVANT de toucher à l'estimation (sinon elle changerait sans PDF refait).
      const { refusRegeneration } = await import("@/lib/estimate/generer-soumission");
      const refus = refusRegeneration({ ...q, vues: q._count.vues });
      if (refus) return { ok: false, error: refus };
      const e = await db.estimate.findFirst({ where: { quoteId: q.id }, orderBy: { version: "desc" }, select: { id: true } });
      if (!e) return { ok: false, error: "Cette soumission ne vient pas d'une estimation : devis.lireBrouillonIa → devis.iaModifierSoumission → devis.iaRegenererSoumission, ou devis.modifierLigne." };
      let modification: Awaited<ReturnType<typeof modifierEstimationOperations>> | null = null;
      if (Array.isArray(a.operations) && a.operations.length) {
        modification = await (await import("@/lib/mcp/outils-estimation")).modifierEstimationOperations(e.id, a.operations);
        if ("error" in modification) return { ok: false, error: modification.error };
        if (modification.erreurs.length) return { ok: false, error: "Une ou plusieurs opérations ont échoué : PDF PAS refait (les autres opérations sont appliquées).", modification };
      }
      const r = await regenererSoumissionDevis(q.id, choixMcp(a));
      return {
        ...r,
        estimationId: e.id,
        ...(modification ? { faits: modification.faits, calcul: modification.calcul } : {}),
        ...(r.ok ? { lienSignature: publicSignUrl(q.id), lienPdf: publicQuoteUrl(q.id), suite: "Relire le PDF (lienPdf) ; envoyer : send_quote (approbation)." } : {}),
      };
    },
  },
  {
    nom: "estimations.ouvrirVersionModifiable",
    module: "estimateur",
    categorie: "interne",
    description: "Depuis un devis tiré d'une estimation : renvoie l'id de l'estimation à modifier (la plus récente version encore modifiable, sinon en crée une nouvelle version).",
    schema: { type: "object", properties: { quoteId: S.id("Devis") }, required: ["quoteId"] },
    appeler: (a) => ouvrirVersionModifiable(str(a.quoteId)),
  },

  // ── Chat de l'estimation (Claude dans l'écran) ─────────────────────────────
  {
    nom: "estimations.chat",
    module: "estimateur",
    outil: "estimation_discuter",
    categorie: "interne",
    description: `Envoie un message au chat de l'estimation (IA payante) : Claude MODIFIE l'estimation par ses outils puis répond ; renvoie le fil et les changements faits (annulables par estimations.chatAnnuler). Images facultatives (data:image/jpeg|png|webp;base64, 4 au plus, 4 Mo chacune). ${VERROU}`,
    schema: { type: "object", properties: { id: S.id("Estimation"), message: S.texte("Message"), images: S.liste("Images en data URL base64 (facultatif)") }, required: ["id", "message"] },
    appeler: (a) => discuterEstimation(str(a.id), str(a.message), liste(a.images)),
  },
  {
    nom: "estimations.chatLire",
    module: "estimateur",
    categorie: "lecture",
    description: "Fil du chat de l'estimation (messages de l'admin et de Claude).",
    schema: { type: "object", properties: { id: S.id("Estimation") }, required: ["id"] },
    appeler: (a) => chargerChatEstimation(str(a.id)),
  },
  {
    nom: "estimations.chatAnnuler",
    module: "estimateur",
    categorie: "interne",
    description: "Annule le dernier tour de Claude dans le chat (l'estimation revient à l'état d'avant ce tour).",
    schema: { type: "object", properties: { id: S.id("Estimation") }, required: ["id"] },
    appeler: (a) => annulerTourChat(str(a.id)),
  },
  {
    nom: "estimations.chatEffacer",
    module: "estimateur",
    categorie: "suppression",
    description: "Efface tout le fil du chat de l'estimation (l'estimation elle-même ne change pas).",
    schema: { type: "object", properties: { id: S.id("Estimation") }, required: ["id"] },
    appeler: (a) => effacerChatEstimation(str(a.id)),
  },

  // ── Historique et calibration (import de l'historique de soumissions) ──────
  {
    nom: "historique.creer",
    module: "estimateur",
    categorie: "interne",
    description: "Crée un lot d'import de l'historique (vide) ; renvoie la redirection vers sa page. Les fichiers se déposent ensuite dans l'interface (téléversement).",
    schema: { type: "object", properties: { nom: S.texte("Nom du lot (défaut « Import du <date> »)") }, required: [] },
    appeler: (a) => creerLot(fd({ nom: str(a.nom) })),
  },
  {
    nom: "historique.lancer",
    module: "estimateur",
    categorie: "interne",
    description: "Lance l'analyse IA d'un lot OUVERT (= accepte son devis de pages et de coût IA, prélevé sur l'enveloppe d'import) ; un seul lot en analyse à la fois. Planifie l'extraction en arrière-plan.",
    schema: { type: "object", properties: { importId: S.id("Lot") }, required: ["importId"] },
    appeler: (a) => lancerAnalyse(str(a.importId)),
  },
  {
    nom: "historique.reprendre",
    module: "estimateur",
    categorie: "interne",
    description: "Reprend l'analyse d'un lot en pause (enveloppe rechargée) ou sans job actif.",
    schema: { type: "object", properties: { importId: S.id("Lot") }, required: ["importId"] },
    appeler: (a) => reprendreAnalyse(str(a.importId)),
  },
  {
    nom: "historique.relancer",
    module: "estimateur",
    categorie: "interne",
    description: "Relance l'extraction IA d'un document (échec, ignoré ou à réviser) ; ses pages sont recomptées sur l'enveloppe.",
    schema: { type: "object", properties: { documentId: S.id("Document de l'historique") }, required: ["documentId"] },
    appeler: (a) => relancerDocumentAction(str(a.documentId)),
  },
  {
    nom: "historique.decider",
    module: "estimateur",
    categorie: "interne",
    description: "Révision d'un document extrait : VALIDE (ses données comptent pour l'estimateur), REJETE (rien ne compte) ou A_REVOIR (rouvre, avec note).",
    schema: { type: "object", properties: { documentId: S.id("Document"), decision: S.choix(["VALIDE", "REJETE", "A_REVOIR"], "Décision"), note: S.texte("Note") }, required: ["documentId", "decision"] },
    appeler: (a) => deciderDocumentAction(str(a.documentId), str(a.decision) as "VALIDE" | "REJETE" | "A_REVOIR", strOu(a.note) ?? null),
  },
  {
    nom: "historique.corriger",
    module: "estimateur",
    categorie: "interne",
    description:
      "Enregistre les corrections d'un document à réviser (format de l'éditeur de révision, lib/historique/revision.ts correctionSchema) : { documentId, version (updatedAt ISO du document lu), pieces: [{ id, typeDocument, date AAAA-MM-JJ|null, numero, ville, region (3 car. du code postal), typeSoumission, categorie, sousTotal, tps, tvq, total, acompte, issue, fournisseur, lignes:[…] }], observations: [{ id, tache, quantite, unite, heuresPersonne, date }] }. Remplace les pièces et observations du document ; refusé si quelqu'un l'a modifié entre-temps. Renvoie le nombre d'alertes.",
    schema: { type: "object", properties: { correction: S.objet("Correction complète (voir la description)") }, required: ["correction"] },
    appeler: (a) => corrigerDocumentAction(objet<unknown>(a.correction)),
  },
  {
    nom: "historique.validerLot",
    module: "estimateur",
    categorie: "interne",
    description: "Valide en bloc tous les documents à réviser SANS alerte (filtres facultatifs : type de pièce, lot).",
    schema: { type: "object", properties: { type: S.texte("Type de document (ex. SOUMISSION, FACTURE_FOURNISSEUR)"), lot: S.id("Lot") }, required: [] },
    appeler: (a) => validerSansAlerteAction(strOu(a.type) ?? null, strOu(a.lot) ?? null),
  },
  {
    nom: "historique.version",
    module: "estimateur",
    categorie: "interne",
    description: "Marque un document comme ANCIENNE version d'un autre (il ne compte plus) ; versionDeId vide = il compte de nouveau.",
    schema: { type: "object", properties: { documentId: S.id("Document"), versionDeId: S.id("Document plus récent (vide = aucun)") }, required: ["documentId"] },
    appeler: (a) => marquerVersionAction(str(a.documentId), strOu(a.versionDeId) ?? null),
  },
  {
    nom: "historique.analyser",
    module: "estimateur",
    categorie: "interne",
    description: "Analyse tout l'historique VALIDÉ (IA) : postes, repères et nouvelle version de la proposition d'estimateur (valeurs proposées au catalogue, rien n'est écrit au catalogue avant acceptation).",
    schema: { type: "object", properties: {} },
    appeler: () => analyserHistoriqueAction(),
  },
  {
    nom: "historique.accepter",
    module: "estimateur",
    categorie: "interne",
    description: "ADMIN : accepte des valeurs proposées (ids) ou tout ce qui est acceptable (\"tout\") : elles sont ÉCRITES au catalogue de l'estimateur (politiques de prix, matériaux, tâches, postes types, textes de soumission). Retrait possible par historique.retirer.",
    schema: { type: "object", properties: { propositionId: S.id("Proposition d'estimateur (version)"), ids: S.liste("Ids des valeurs à accepter"), tout: S.bool("Tout accepter") }, required: ["propositionId"] },
    appeler: (a) => accepterValeursAction(str(a.propositionId), a.tout === true ? "tout" : liste(a.ids)),
  },
  {
    nom: "historique.refuser",
    module: "estimateur",
    categorie: "interne",
    description: "ADMIN : refuse des valeurs proposées (rien n'est écrit au catalogue).",
    schema: { type: "object", properties: { propositionId: S.id("Proposition d'estimateur"), ids: S.liste("Ids des valeurs") }, required: ["propositionId", "ids"] },
    appeler: (a) => refuserValeursAction(str(a.propositionId), liste(a.ids)),
  },
  {
    nom: "historique.garder",
    module: "estimateur",
    categorie: "interne",
    description: "ADMIN : « garder » des valeurs À REVOIR : elles restent au catalogue telles quelles.",
    schema: { type: "object", properties: { ids: S.liste("Ids des valeurs à revoir") }, required: ["ids"] },
    appeler: (a) => garderValeursAction(liste(a.ids)),
  },
  {
    nom: "historique.retirer",
    module: "estimateur",
    categorie: "suppression",
    description: "ADMIN : retire du catalogue de l'estimateur des valeurs à revoir (ce qu'elles avaient écrit est retiré, provenance effacée).",
    schema: { type: "object", properties: { ids: S.liste("Ids des valeurs") }, required: ["ids"] },
    appeler: (a) => retirerValeursAction(liste(a.ids)),
  },
  {
    nom: "historique_donnees.supprimerDocument",
    module: "estimateur",
    categorie: "suppression",
    description: "Supprime DÉFINITIVEMENT un document de l'historique : original stocké, extraction, lignes et observations.",
    schema: { type: "object", properties: { documentId: S.id("Document") }, required: ["documentId"] },
    appeler: (a) => supprimerDocumentAction(str(a.documentId)),
  },
  {
    nom: "historique_donnees.supprimerLot",
    module: "estimateur",
    categorie: "suppression",
    description: "ADMIN : supprime DÉFINITIVEMENT un lot d'import, ses originaux et ses lignes extraites.",
    schema: { type: "object", properties: { importId: S.id("Lot") }, required: ["importId"] },
    appeler: (a) => supprimerLotAction(str(a.importId)),
  },

  // ── Bibliothèque de l'estimateur ───────────────────────────────────────────
  {
    nom: "estimateur.majTache",
    module: "estimateur",
    categorie: "interne",
    description: "Modifie une tâche type : taux de production (devient MANUEL s'il change), équipe optimale, heures minimum, temps de séchage. Seuls les champs fournis changent. Codes : outil taux_production.",
    schema: {
      type: "object",
      properties: { code: S.texte("Code de la tâche"), tauxProduction: S.nombre("Unités par heure-personne"), equipeOptimale: S.nombre("Personnes"), heuresMinimum: S.nombre("Heures minimum"), tempsSechageH: { type: ["number", "null"], description: "Temps de séchage (h) ; null = aucun" } },
      required: ["code"],
    },
    appeler: async (a) => {
      const { db, orgId } = await prismaOrg();
      const t = await db.workTask.findUnique({ where: { organizationId_code: { organizationId: orgId, code: str(a.code) } } });
      if (!t) return { ok: false, error: "Tâche introuvable." };
      const sechage = a.tempsSechageH !== undefined ? (a.tempsSechageH === null ? "" : num(a.tempsSechageH)) : t.tempsSechageH == null ? "" : String(Number(t.tempsSechageH));
      return majTache(fd({ id: t.id, tauxProduction: num(a.tauxProduction), equipeOptimale: num(a.equipeOptimale), heuresMinimum: num(a.heuresMinimum), tempsSechageH: sechage }));
    },
  },
  {
    nom: "estimateur.appliquerCalibration",
    module: "estimateur",
    categorie: "interne",
    description: "Applique à une tâche le taux proposé par la calibration (mesures réelles des chantiers) : source CALIBRE ; l'ancien taux reste dans le journal. Sans proposition possible, rien ne change.",
    schema: { type: "object", properties: { code: S.texte("Code de la tâche") }, required: ["code"] },
    appeler: (a) => appliquerCalibration(fd({ code: str(a.code) })),
  },
  {
    nom: "estimateur.majEquipement",
    module: "estimateur",
    categorie: "interne",
    description: "Modifie un équipement EXISTANT : location jour / semaine / mois, taux interne par jour, possédé, petit outil. Seuls les champs fournis changent. (L'outil enregistrer_tarif_equipement crée l'équipement au besoin et exige une provenance.)",
    schema: {
      type: "object",
      properties: {
        code: S.texte("Code de l'équipement"),
        locationJour: { type: ["number", "null"] }, locationSemaine: { type: ["number", "null"] }, locationMois: { type: ["number", "null"] }, tauxInterneJour: { type: ["number", "null"] },
        possede: S.bool("Possédé par l'entreprise"), petitOutil: S.bool("Petit outil (frais fixes)"),
      },
      required: ["code"],
    },
    appeler: async (a) => {
      const { db, orgId } = await prismaOrg();
      const e = await db.equipmentType.findUnique({ where: { organizationId_code: { organizationId: orgId, code: str(a.code) } } });
      if (!e) return { ok: false, error: "Équipement introuvable." };
      const v = (k: "locationJour" | "locationSemaine" | "locationMois" | "tauxInterneJour") => (a[k] !== undefined ? (a[k] === null ? "" : num(a[k])) : e[k] == null ? "" : String(Number(e[k])));
      return majEquipement(fd({
        id: e.id, locationJour: v("locationJour"), locationSemaine: v("locationSemaine"), locationMois: v("locationMois"), tauxInterneJour: v("tauxInterneJour"),
        possede: a.possede !== undefined ? booleen(a.possede) : e.possede, petitOutil: a.petitOutil !== undefined ? booleen(a.petitOutil) : e.petitOutil,
      }));
    },
  },
  {
    nom: "estimateur.majPolitique",
    module: "estimateur",
    categorie: "interne",
    description: `ADMIN : modifie la politique de prix (id : estimateur.parametresEstimateur). Champs fournis seulement : ${CHAMPS_POLITIQUE.join(", ")}. Change le prix de TOUTES les prochaines estimations.`,
    schema: { type: "object", properties: { id: S.id("Politique de prix"), ...Object.fromEntries(CHAMPS_POLITIQUE.map((c) => [c, S.nombre(c)])) }, required: ["id"] },
    appeler: (a) => majPolitique(fd({ id: str(a.id), ...Object.fromEntries(CHAMPS_POLITIQUE.filter((c) => a[c] !== undefined).map((c) => [c, num(a[c])])) })),
  },
  {
    nom: "estimateur.majConstante",
    module: "estimateur",
    categorie: "interne",
    description: "ADMIN : change la valeur d'une constante de l'estimateur (id : estimateur.parametresEstimateur).",
    schema: { type: "object", properties: { id: S.id("Constante"), valeur: S.nombre("Nouvelle valeur") }, required: ["id", "valeur"] },
    appeler: (a) => majConstante(fd({ id: str(a.id), valeur: num(a.valeur) })),
  },
  {
    nom: "estimateur.ajouterPrixMateriau",
    module: "estimateur",
    categorie: "interne",
    description: "Ajoute un prix daté à un matériau (l'ancien reste dans l'historique), par l'id du matériau et du fournisseur. Préférer l'outil enregistrer_prix_materiau (par code, provenance obligatoire). Jamais un prix deviné.",
    schema: {
      type: "object",
      properties: { materialId: S.id("Matériau"), prix: S.nombre("Coût unitaire avant taxes, par unité du matériau"), source: S.choix(["FACTURE", "LISTE_FOURNISSEUR", "IMPORT_COMPTE_PRO", "WEB_PUBLIC", "MANUEL"], "Source"), vendorId: S.id("Fournisseur"), note: S.texte("Provenance") },
      required: ["materialId", "prix", "source"],
    },
    appeler: (a) => ajouterPrixMateriau(fd({ materialId: str(a.materialId), prix: num(a.prix), source: str(a.source), vendorId: str(a.vendorId), note: str(a.note) })),
  },
  {
    nom: "estimateur.lierProduit",
    module: "estimateur",
    operateurSeulement: true,
    categorie: "interne",
    description: "Relie un produit du catalogue des fournisseurs à un matériau avec le facteur de conversion (unités du matériau par unité vendue), ou le DÉLIE (materialId vide). (L'outil lier_produit_materiau fait la liaison par code.)",
    schema: { type: "object", properties: { listingId: S.id("Produit fournisseur"), materialId: S.id("Matériau (vide = délier)"), facteur: S.nombre("Facteur de conversion") }, required: ["listingId"] },
    appeler: (a) => lierProduit(str(a.listingId), strOu(a.materialId) ?? null, nombre(a.facteur) ?? null),
  },

  // ── Lectures ───────────────────────────────────────────────────────────────
  {
    nom: "estimateur.testerAssemblage",
    module: "estimateur",
    categorie: "lecture",
    description: "Teste un assemblage avec ses valeurs par défaut (100 pour une mesure requise sans défaut) : prix avant taxes, jours, heures, marge, bloquants. N'enregistre rien.",
    schema: { type: "object", properties: { code: S.texte("Code de l'assemblage") }, required: ["code"] },
    appeler: (a) => testerAssemblage(str(a.code)),
  },
  {
    nom: "estimateur.chercherProduits",
    module: "estimateur",
    operateurSeulement: true,
    categorie: "lecture",
    description: "Candidats du catalogue commun des fournisseurs pour un matériau (par id), classés par ressemblance, avec le facteur de conversion suggéré (10 au plus). Catalogue commun de Exemple : opératrice seulement. Par code : outil chercher_produits.",
    schema: { type: "object", properties: { materialId: S.id("Matériau"), q: S.texte("Mots cherchés (défaut : nom du matériau)") }, required: ["materialId"] },
    appeler: (a) => chercherProduits(str(a.materialId), str(a.q)),
  },
  {
    nom: "estimateur.listerEstimations",
    module: "estimateur",
    categorie: "lecture",
    description: "Liste les estimations V2 (50 au plus, plus récentes d'abord) : id, titre, type, version, statut, lead, devis généré. Filtres : lead, statut, texte du titre. Détail : outil detail_estimation.",
    schema: { type: "object", properties: { leadId: S.id("Lead"), statut: S.choix(["BROUILLON", "CALCULE", "VERROUILLE"], "Statut"), q: S.texte("Texte dans le titre") }, required: [] },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const rows = await (await prismaOrg()).db.estimate.findMany({
        where: { ...(strOu(a.leadId) ? { leadId: str(a.leadId) } : {}), ...(strOu(a.statut) ? { statut: str(a.statut) } : {}), ...(strOu(a.q) ? { titre: { contains: str(a.q), mode: "insensitive" as const } } : {}) },
        orderBy: { updatedAt: "desc" },
        take: 50,
        select: { id: true, titre: true, typeSoumission: true, version: true, statut: true, leadId: true, quoteId: true, calculeLe: true, updatedAt: true },
      });
      return rows.map((e) => ({ ...e, lien: `/estimations/${e.id}` }));
    },
  },
  {
    nom: "estimateur.travauxSansRecette",
    module: "estimateur",
    categorie: "lecture",
    description: "Travaux demandés que l'IA n'a reliés à aucune recette (bloquants de la soumission) pour une estimation.",
    schema: { type: "object", properties: { id: S.id("Estimation") }, required: ["id"] },
    appeler: async (a) => ({ travaux: await travauxSansRecette(str(a.id)) }),
  },
  {
    nom: "estimateur.parametresEstimateur",
    module: "estimateur",
    categorie: "lecture",
    description: "Politiques de prix (par type de soumission), constantes et équipements de l'estimateur, avec leurs ids (pour estimateur.majPolitique / majConstante / majEquipement).",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await exigerRole("ADMIN", "OFFICE");
      const { db } = await prismaOrg();
      const [politiques, constantes, equipements] = await Promise.all([
        db.pricingPolicy.findMany({ where: { actif: true }, orderBy: { valideDu: "desc" }, take: 10 }),
        db.estimateConstant.findMany({ orderBy: { cle: "asc" }, take: 50 }),
        db.equipmentType.findMany({ where: { actif: true }, orderBy: { code: "asc" }, take: 50 }),
      ]);
      return {
        politiques: politiques.map((p) => ({ id: p.id, typeSoumission: p.typeSoumission, valideDu: p.valideDu, ...Object.fromEntries(CHAMPS_POLITIQUE.map((c) => [c, Number(p[c])])) })),
        constantes: constantes.map((c) => ({ id: c.id, cle: c.cle, valeur: Number(c.valeur), unite: c.unite, note: c.note })),
        equipements: equipements.map((e) => ({
          code: e.code, nom: e.nom, possede: e.possede, petitOutil: e.petitOutil,
          locationJour: e.locationJour == null ? null : Number(e.locationJour), locationSemaine: e.locationSemaine == null ? null : Number(e.locationSemaine),
          locationMois: e.locationMois == null ? null : Number(e.locationMois), tauxInterneJour: e.tauxInterneJour == null ? null : Number(e.tauxInterneJour),
        })),
      };
    },
  },
  {
    nom: "estimateur.historiqueLots",
    module: "estimateur",
    categorie: "lecture",
    description: "Lots d'import de l'historique (30 derniers) : statut, fichiers, pages pour l'IA, coût estimé et réel (US$), raison de pause.",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await exigerRole("ADMIN", "OFFICE");
      const rows = await (await prismaOrg()).db.importHistorique.findMany({
        orderBy: { createdAt: "desc" },
        take: 30,
        select: { id: true, nom: true, statut: true, nbFichiers: true, nbDoublons: true, nbRefuses: true, pagesTotal: true, pagesIa: true, coutEstimeUsd: true, coutReelUsd: true, raisonPause: true, lanceLe: true, createdAt: true },
      });
      return rows.map((l) => ({ ...l, coutEstimeUsd: l.coutEstimeUsd == null ? null : Number(l.coutEstimeUsd), coutReelUsd: Number(l.coutReelUsd) }));
    },
  },
  {
    nom: "estimateur.historiqueDocuments",
    module: "estimateur",
    categorie: "lecture",
    description: "Documents de l'historique (50 au plus) filtrés par lot et/ou statut (RECU, LU, EN_ANALYSE, A_REVISER, VALIDE, REJETE, ECHEC, IGNORE, DOUBLON) : nom, type détecté, confiance, alertes, à revoir. Sans le texte extrait.",
    schema: { type: "object", properties: { importId: S.id("Lot"), statut: S.texte("Statut") }, required: [] },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      return (await prismaOrg()).db.documentHistorique.findMany({
        where: { ...(strOu(a.importId) ? { importId: str(a.importId) } : {}), ...(strOu(a.statut) ? { statut: str(a.statut) as never } : {}) },
        orderBy: { createdAt: "desc" },
        take: 50,
        select: { id: true, importId: true, nom: true, chemin: true, statut: true, raison: true, typeDetecte: true, pages: true, confiance: true, nbAlertes: true, aRevoir: true, noteRevision: true, versionDeId: true, revuLe: true },
      });
    },
  },
  {
    nom: "estimateur.historiquePropositions",
    module: "estimateur",
    categorie: "lecture",
    description: "Dernière proposition d'estimateur tirée de l'historique et ses valeurs proposées (50 au plus, filtre de statut PROPOSEE / ACCEPTEE / REFUSEE / A_REVOIR) : ids pour historique.accepter / refuser / garder / retirer.",
    schema: { type: "object", properties: { statut: S.choix(["PROPOSEE", "ACCEPTEE", "REFUSEE", "A_REVOIR"], "Statut des valeurs (défaut PROPOSEE)") }, required: [] },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const { db } = await prismaOrg();
      const p = await db.propositionEstimateur.findFirst({ orderBy: { version: "desc" }, select: { id: true, version: true, mode: true, statut: true, nbDocuments: true, documentsJusquau: true, createdAt: true } });
      const statut = (strOu(a.statut) ?? "PROPOSEE") as "PROPOSEE" | "ACCEPTEE" | "REFUSEE" | "A_REVOIR";
      const valeurs = await db.propositionHistorique.findMany({
        where: { statut, ...(statut === "PROPOSEE" && p ? { propositionEstimateurId: p.id } : {}) },
        orderBy: [{ section: "asc" }, { ordre: "asc" }],
        take: 50,
        select: { id: true, section: true, titre: true, cibleType: true, champ: true, valeurActuelle: true, valeurProposee: true, origine: true, confiance: true, nbSources: true, indicative: true, explication: true, statut: true, raisonRevoir: true },
      });
      return { proposition: p, valeurs: valeurs.map((v) => ({ ...v, explication: v.explication?.slice(0, 300) ?? null })) };
    },
  },
];
