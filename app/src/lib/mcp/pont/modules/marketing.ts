/**
 * Pont MCP — module marketing (plan 18) : page Marketing (synchro des pubs, calendrier de contenu, profil de marque)
 * et image de marque de l'organisation (parametres/marque). Voir modules/leads.ts pour le modèle.
 *
 * Déjà couvert par les outils MCP de lib/mcp/outils-marketing.ts (donc PAS catalogué ici) : créer / modifier un
 * contenu du calendrier et son statut (enregistrer_script), le lire (idees_contenu), envoyer un fichier à Postiz
 * (fichier_vers_postiz), publier (planifier_publication), statistiques (stats_reseaux, tableau_marketing…).
 */
import { deleteContentPost, saveBrandAction, syncAdsAction } from "@/app/(app)/marketing/actions";
import { analyserGuideMarque, enregistrerMarque, retirerFichierMarque } from "@/app/(app)/parametres/marque/actions";
import { getBrandProfile } from "@/lib/marketing/brand";
import { lireBrandKit } from "@/lib/marque/brandkit";
import { FICHIERS_MARQUE } from "@/lib/marque/serveur";
import { getOrgId } from "@/lib/organisation/contexte";
import { S, exigerRole, fd, liste, str, type ActionMcp } from "../types";
import { rattraperCapiAction } from "@/app/(app)/pubs/actions";
import { leadsParPub, lirePeriodePubs, performancePubs, statutCapi } from "@/lib/marketing/performance-pubs";
import { coutParEtape, periodeQuebec } from "@/lib/marketing/cout-par-lead";
import { detailCampagne, listeCampagnes } from "@/server/campagnes-pub";
import { etatSynchroPubs } from "@/lib/marketing/etat-synchro";
import { touchesDuLead } from "@/lib/marketing/touches";
import { lireNumerosInternesAction, reglerNumerosInternes } from "@/app/(app)/marketing/numeros-internes-actions";

const PERIODE_PUBS = { type: "number", enum: [7, 30, 90, 365], description: "Période en jours civils de Québec : 7, 30, 90 ou 365 (défaut 30)" };

const CHAMPS_PROFIL = {
  nomAffichage: S.texte("Nom affiché"),
  slogan: S.texte("Slogan"),
  couleurs: S.liste("Couleurs hex (la première = principale, 6 max) — REMPLACE la liste"),
  polices: S.texte("Polices"),
  tonVoix: S.texte("Ton de voix"),
  valeurs: S.texte("Valeurs"),
  publicCible: S.texte("Public cible"),
  interdits: S.texte("À ne jamais faire (ex. jamais de prix dans un post)"),
};

const CHAMPS_MARQUE = {
  couleurPrimaire: S.texte("Couleur primaire #RRGGBB"),
  couleurSecondaire: S.texte("Couleur secondaire #RRGGBB (vide = aucune)"),
  couleurAccent: S.texte("Couleur d'accent #RRGGBB (vide = aucune)"),
  couleurTexteSurPrimaire: S.texte("Texte sur la couleur primaire : auto, #ffffff ou #000000"),
  policeTitres: S.texte("Police des titres (Google Fonts permise, ou « fichier:<id> » déjà déposé ; vide = défaut)"),
  policeTexte: S.texte("Police du texte (idem)"),
  rayonBordure: S.texte("Rayon des coins (ex. 0.5rem ou 8px)"),
  tonCommunication: S.texte("Consigne de ton pour les textes générés par l'IA (600 car.)"),
  signatureCourriel: S.texte("Signature des communications (remplace « Exemple »)"),
};

export const ACTIONS_MARKETING: ActionMcp[] = [
  // ── Pubs Meta (page /pubs) : LECTURE SEULE — aucune de ces entrées ne touche aux pubs chez Meta (budget, pause,
  //    publication) ; seul le rattrapage met des événements en file pour la Conversions API.
  {
    nom: "pubs.performance",
    module: "marketing",
    categorie: "lecture",
    outil: "performance_pubs",
    description:
      "Performance RÉELLE de chaque pub Meta (page Pubs du CRM) sur 7, 30, 90 ou 365 jours civils de Québec : dépense, impressions, clics, leads (CRM et comptés par Meta), RDV bookés, soumissions, contrats gagnés, perdus, et coût par lead / RDV / soumission / contrat + taux lead → RDV. Leads attribués par contact (LeadTouche, dernier contact) : un lead déjà connu revenu par une pub dans la période compte pour cette pub ; anciens leads sans touche : la pub de leur formulaire instantané. coutUnifie = LE coût par lead du CRM pour la source Facebook / Instagram (pub) (même calcul que /marketing et tableau_marketing : dépense ÷ leads CRM attribués, aussi par RDV et par contrat) : c'est le chiffre de l'en-tête de la page. Lecture seule : ne modifie aucune pub.",
    schema: { type: "object", properties: { periode: PERIODE_PUBS } },
    appeler: async (a) => {
      await exigerRole("SUPERADMIN", "ADMIN", "OFFICE");
      const jours = lirePeriodePubs(a.periode);
      const [perf, coutUnifie] = await Promise.all([performancePubs(jours), coutParEtape({ ...periodeQuebec(jours), source: "Facebook / Instagram (pub)" })]);
      return { ...perf, coutUnifie };
    },
  },
  // L2A-40 : état de la synchro des pubs (bandeau « données en retard » de /pubs et /marketing).
  {
    nom: "marketing.etatSynchroPubs",
    module: "marketing",
    categorie: "lecture",
    description:
      "État de la synchronisation automatique des pubs (toutes les 3 h) par plateforme (meta, google) : échecs consécutifs, dernière réussite, premier échec, dernier message d'erreur, enRetard (2 échecs de suite ou plus de 12 h sans réussite : les chiffres de dépense sont incomplets, l'admin est prévenu). Lecture seule.",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await exigerRole("SUPERADMIN", "ADMIN", "OFFICE");
      return etatSynchroPubs(await getOrgId());
    },
  },
  // Plan 16, phase 5 (2026-12-13) : la section Publicité de /marketing-analyse et la page de détail d'une campagne.
  {
    nom: "pubs.campagnes",
    module: "marketing",
    categorie: "lecture",
    description:
      "Campagnes de publicité Meta et Google Ads (section Publicité de /marketing-analyse) sur 7, 30 ou 90 jours : statut, budget (jour / total), dépense, impressions, clics, leads, coût par lead, comparaison avec la période d'avant, et ALERTES (budget total presque épuisé, coût par lead doublé, active sans dépense depuis 2 jours). principales = campagnes actives ou qui ont dépensé ; autres = en pause ou terminées. Lecture seule.",
    schema: { type: "object", properties: { jours: S.choix(["7", "30", "90"], "Période (défaut 30)") } },
    appeler: async (a) => {
      await exigerRole("SUPERADMIN", "ADMIN", "OFFICE");
      const j = Number(str(a.jours)) || 30;
      return listeCampagnes([7, 30, 90].includes(j) ? j : 30);
    },
  },
  {
    nom: "pubs.detailCampagne",
    module: "marketing",
    categorie: "lecture",
    description:
      "Détail d'UNE campagne de publicité (page /marketing-analyse/campagnes/<plateforme>/<id>) : où on en est (budget, dates), variantes (ensembles et pubs) avec dépense, leads, coût par lead et alerte, courbe, liens directs vers le Gestionnaire. plateforme = META ou GOOGLE ; id = id de la campagne (voir pubs.campagnes). Lecture seule.",
    schema: { type: "object", properties: { plateforme: S.choix(["META", "GOOGLE"]), id: S.id("ID de la campagne"), jours: S.choix(["7", "30", "90"], "Période (défaut 30)") }, required: ["plateforme", "id"] },
    appeler: async (a) => {
      await exigerRole("SUPERADMIN", "ADMIN", "OFFICE");
      const j = Number(str(a.jours)) || 30;
      const d = await detailCampagne(str(a.plateforme) === "GOOGLE" ? "GOOGLE" : "META", str(a.id), [7, 30, 90].includes(j) ? j : 30);
      return d ?? { erreur: "Campagne introuvable." };
    },
  },
  {
    nom: "pubs.leadsParPub",
    module: "marketing",
    categorie: "lecture",
    outil: "leads_par_pub",
    description:
      "Leads attribués à UNE pub Meta par leur dernière touche de la période (ad_id de performance_pubs ; vide = leads Meta sans pub connue ; historique d'un lead : marketing.touchesLead) sur 7, 30, 90 ou 365 jours civils de Québec : nom, étape, date d'arrivée, RDV, ville, formulaire, réponses au formulaire instantané, et événements envoyés à Meta. Lecture seule.",
    schema: { type: "object", properties: { ad_id: S.texte("ID de la pub Meta (adId)"), periode: PERIODE_PUBS }, required: ["ad_id"] },
    appeler: async (a) => {
      await exigerRole("SUPERADMIN", "ADMIN", "OFFICE");
      return { leads: await leadsParPub(str(a.ad_id), lirePeriodePubs(a.periode)) };
    },
  },
  {
    nom: "marketing.touchesLead",
    module: "marketing",
    categorie: "lecture",
    description:
      "Historique des contacts (« touches ») d'UN lead, du plus ancien au plus récent : date, source (WEB, PUBLICITE, TELEPHONE, SOUMISSION_RENOVATION, PORTE_A_PORTE, VISUALISEUR_IA, RESEAU_SOCIAL…), canal, pub et campagne Meta, gclid, utm. Sert à l'attribution des pubs (dernier contact par défaut). Lecture seule.",
    schema: { type: "object", properties: { leadId: S.texte("ID du lead") }, required: ["leadId"] },
    appeler: async (a) => {
      await exigerRole("SUPERADMIN", "ADMIN", "OFFICE");
      return { touches: await touchesDuLead(str(a.leadId)) };
    },
  },
  {
    nom: "pubs.statutCapi",
    module: "marketing",
    categorie: "lecture",
    outil: "statut_capi",
    operateurSeulement: true,
    description:
      "État de la Conversions API pour le CRM (Battlefield → Meta, qualité des leads) : actif / coupé / mode test, dataset, libellé envoyé pour chaque étape, nombre d'envois par statut (ENVOYE, TEST, EN_ATTENTE, ECHEC, IGNORE), 30 derniers envois et 10 dernières erreurs avec la réponse de Meta. Jamais le jeton. Lecture seule.",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await exigerRole("SUPERADMIN", "ADMIN", "OFFICE");
      return statutCapi(30);
    },
  },
  {
    nom: "pubs.rattraperCapi",
    module: "marketing",
    categorie: "sortant",
    operateurSeulement: true,
    description:
      "Rattrapage unique de la Conversions API pour le CRM : met en file, pour Meta, « Lead » et l'étape actuelle de chaque lead Meta des 90 derniers jours (Meta ignore plus de 7 jours), remet en file les envois de test. Données envoyées à Meta → approbation de l'admin.",
    schema: { type: "object", properties: {} },
    appeler: () => rattraperCapiAction(),
  },
  {
    nom: "marketing.syncAdsAction",
    module: "marketing",
    categorie: "interne",
    description:
      "Synchronise MAINTENANT les statistiques de publicité Meta Ads et Google Ads (lecture des API, comme le bouton de la page Marketing ; tolère qu'une seule soit branchée). Ne modifie aucune campagne, n'envoie rien. Meta est en accès development : à ne pas répéter (quota d'appels).",
    schema: { type: "object", properties: {} },
    appeler: () => syncAdsAction(),
  },
  {
    nom: "marketing.deleteContentPost",
    module: "marketing",
    categorie: "suppression",
    description: "Supprime DÉFINITIVEMENT un contenu du calendrier de contenu du CRM (idée, script, contenu planifié ; id de idees_contenu). Ne touche pas aux publications Postiz.",
    schema: { type: "object", properties: { id: S.id("Contenu (ContentPost)") }, required: ["id"] },
    appeler: (a) => deleteContentPost(str(a.id)),
  },
  {
    nom: "marketing.saveBrandAction",
    module: "marketing",
    categorie: "interne",
    description:
      "Modifie le profil de marque marketing (nom affiché, slogan, couleurs, ton de voix, valeurs, public cible, interdits) injecté dans les assistants marketing. Seuls les champs fournis changent (les autres sont relus et gardés).",
    schema: { type: "object", properties: CHAMPS_PROFIL },
    appeler: async (a) => {
      const p = await getBrandProfile();
      const t = (k: keyof typeof p) => (a[k] !== undefined ? str(a[k]) : (p[k] as string));
      return saveBrandAction({
        nomAffichage: t("nomAffichage"), slogan: t("slogan"), polices: t("polices"), tonVoix: t("tonVoix"), valeurs: t("valeurs"),
        publicCible: t("publicCible"), interdits: t("interdits"), couleurs: a.couleurs !== undefined ? liste(a.couleurs) : p.couleurs,
      });
    },
  },
  {
    nom: "marque.analyser",
    // Image de marque = réglage de BASE de l'entreprise (/parametres/marque), pas une action du module marketing
    // (fonction publications_sociales) : rangée sous « entreprise » pour qu'actions_crm(module: "marketing") ne la montre
    // pas à une entreprise sans marketing (audit 2e organisation, ISO-MCP-LISTE-06).
    module: "entreprise",
    categorie: "interne",
    description:
      "Analyse l'image de marque à partir de l'ADRESSE DU SITE web (lecture du site + IA payante) et enregistre une PROPOSITION (couleurs, polices, ton) sur la page Image de marque ; rien n'est appliqué tant que marque.enregistrer n'est pas appelé. (Le dépôt d'un guide PDF / image exige un fichier : pas par le MCP.)",
    schema: { type: "object", properties: { url: S.texte("Adresse du site (https://…)") }, required: ["url"] },
    appeler: (a) => analyserGuideMarque(fd({ url: str(a.url) })),
  },
  {
    nom: "marque.enregistrer",
    module: "entreprise", // image de marque : voir marque.analyser
    categorie: "interne",
    description:
      "Valide et applique l'image de marque de l'organisation (couleurs, polices, rayon, ton de l'IA, signature des communications) : change l'apparence du CRM, des PDF et des courriels. Seuls les champs fournis changent (les autres sont relus et gardés).",
    schema: { type: "object", properties: CHAMPS_MARQUE },
    appeler: async (a) => {
      const kit = await lireBrandKit(await getOrgId());
      const base: Record<string, unknown> = kit ? { ...kit, couleurTexteSurPrimaire: kit.couleurTexteSurPrimaire } : { couleurTexteSurPrimaire: "auto" };
      const champs: Record<string, string> = {};
      for (const k of Object.keys(CHAMPS_MARQUE)) {
        const v = a[k] !== undefined ? a[k] : base[k];
        champs[k] = v == null ? "" : str(v);
      }
      if (!champs.couleurPrimaire) return { ok: false, error: "couleurPrimaire requise (aucune image de marque enregistrée)." };
      return enregistrerMarque(fd(champs));
    },
  },
  {
    nom: "marque.retirerFichier",
    module: "entreprise", // image de marque : voir marque.analyser
    categorie: "interne",
    description: "Retire de l'image de marque un logo, le logo pour fond sombre, l'icône ou une police téléversée (le fichier reste dans les Fichiers ; on peut le redéposer).",
    schema: { type: "object", properties: { sorte: S.choix(FICHIERS_MARQUE, "Élément à retirer") }, required: ["sorte"] },
    appeler: (a) => retirerFichierMarque(str(a.sorte)),
  },
  // ── Lectures ──
  {
    nom: "marketing.profilMarque",
    module: "marketing",
    categorie: "lecture",
    description: "Profil de marque marketing (nom affiché, slogan, couleurs, polices, ton de voix, valeurs, public cible, interdits), celui que lisent les assistants marketing.",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await exigerRole("ADMIN", "OFFICE");
      return getBrandProfile();
    },
  },
  {
    nom: "marque.lire",
    module: "entreprise", // image de marque : voir marque.analyser
    categorie: "lecture",
    description:
      "Image de marque de l'organisation (page Image de marque) : couleurs, polices, rayon, ton de l'IA, signature, logos déposés (id de fichiers), date de validation et dernière proposition de l'analyse IA.",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await exigerRole("ADMIN");
      const k = await lireBrandKit(await getOrgId());
      if (!k) return { ok: true, imageDeMarque: null, note: "Aucune image de marque enregistrée : couleurs par défaut." };
      const ex = (k.extractionIa ?? null) as { le?: string; url?: string | null; proposition?: unknown; erreurIa?: string | null } | null;
      return {
        couleurPrimaire: k.couleurPrimaire, couleurSecondaire: k.couleurSecondaire, couleurAccent: k.couleurAccent, couleurTexteSurPrimaire: k.couleurTexteSurPrimaire,
        policeTitres: k.policeTitres, policeTexte: k.policeTexte, rayonBordure: k.rayonBordure, tonCommunication: k.tonCommunication, signatureCourriel: k.signatureCourriel,
        logoDocumentId: k.logoDocumentId, logoSombreDocumentId: k.logoSombreDocumentId, iconeDocumentId: k.iconeDocumentId, valideLe: k.valideLe,
        derniereAnalyse: ex ? { le: ex.le, url: ex.url, proposition: ex.proposition, erreurIa: ex.erreurIa } : null,
      };
    },
  },
  // L2A-34 : numéros internes des textos entrants (jamais traités comme des clients).
  {
    nom: "marketing.numerosInternesLire",
    module: "marketing",
    categorie: "lecture",
    description: "Numéros internes des textos entrants (L'admin, bureau…) : un texto venu d'un de ces numéros n'est jamais traité comme un client. Défaut : les 4 numéros de Exemple. Les employés (cellulaire de la fiche Équipe), sous-traitants et fournisseurs sont reconnus d'office (tâche « Texto de … », jamais de lead).",
    schema: { type: "object", properties: {} },
    appeler: () => lireNumerosInternesAction(),
  },
  {
    nom: "marketing.numerosInternesRegler",
    module: "marketing",
    categorie: "interne",
    description: "Remplace la liste des numéros internes des textos entrants (ADMIN). Donner la liste COMPLÈTE (lire d'abord) ; un numéro illisible refuse tout.",
    schema: { type: "object", properties: { numeros: S.liste("Numéros (10 chiffres, ex. 418 555-1234) — REMPLACE la liste") }, required: ["numeros"] },
    appeler: (a) => reglerNumerosInternes(liste(a.numeros)),
  },
];
