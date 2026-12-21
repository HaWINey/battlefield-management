/**
 * Pont MCP — avec le client et l'argent du projet (app/(app)/projets/client-actions.ts). Voir modules/leads.ts pour le modèle.
 * - Suivi du client (lot 7.1) : lien de la page publique /suivi/<projet>/<sig>, aperçu de ce que le client voit, photos
 *   « visibles au client ». L'envoi du lien au client = `sortant` (approbation de l'admin automatique) ; le nom
 *   suivi-client.envoyerLien est aussi celui des demandes créées par l'interface : ne pas le renommer.
 * - Versements (lot 8.1) : plan des versements de la soumission acceptée, facture d'un versement préparée en BROUILLON
 *   (`argent` : approbation de l'admin automatique ; rien n'est comptabilisé ni envoyé). L6-07 : échéancier unique (avenants
 *   facturés à part, retenue de garantie et sa libération).
 */
import {
  demanderEnvoiLienSuivi,
  envoyerLienSuiviClient,
  libererRetenueAction,
  lienSuiviClient,
  photoAvisClient,
  photoVisibleClient,
  planVersementsProjet,
  preparerFactureVersementAction,
  retenueProjetAction,
} from "@/app/(app)/projets/client-actions";
import { lireSuiviClient } from "@/lib/projects/suivi-client";
import { exigerProjetVisible } from "@/lib/securite/acces-projet";
import { rolesPour } from "@/lib/securite/permissions";
import { S, booleen, exigerRole, nombre, str, type ActionMcp } from "../types";

const projet = S.id("Projet");

export const ACTIONS_CLIENT_PROJET: ActionMcp[] = [
  // ── Suivi du client ─────────────────────────────────────────────────────────────────────────────────────────────
  {
    nom: "suivi-client.lien",
    module: "client_projet",
    categorie: "lecture",
    description:
      "Lien de la page de SUIVI du projet pour le client (lecture seule, sans compte) : étape, jalons, dates prévues, déroulement, photos cochées « visibles au client », ce qu'il doit préparer, dépôt reçu / attendu et lien vers sa soumission signée. Pour le lui envoyer : suivi-client.envoyerLien (approbation de l'admin).",
    schema: { type: "object", properties: { projectId: projet }, required: ["projectId"] },
    appeler: (a) => lienSuiviClient(str(a.projectId)),
  },
  {
    nom: "suivi-client.apercu",
    module: "client_projet",
    categorie: "lecture",
    description: "Ce que le client voit sur sa page de suivi (mêmes données que la page publique : jamais de coût, d'heures, de fournisseur ni de sous-traitant).",
    schema: { type: "object", properties: { projectId: projet }, required: ["projectId"] },
    appeler: async (a) => {
      const projectId = str(a.projectId);
      const user = await exigerRole(...rolesPour("projets", "lire"));
      await exigerProjetVisible(user, projectId);
      const d = await lireSuiviClient(projectId);
      return d ? { ok: true, ...d } : { ok: false, error: "Projet introuvable." };
    },
  },
  {
    nom: "suivi-client.photoAvis",
    module: "client_projet",
    categorie: "interne",
    description: "Propose une photo du projet au client pour son avis Google : moment AVANT ou APRES (vide = la retirer). Les photos choisies paraissent sur la page d'avis du client (lien joint à la demande d'avis, projets.sendReviewRequest), où il les enregistre pour les publier avec son avis. 12 au plus.",
    schema: { type: "object", properties: { documentId: S.id("Photo (Document)"), moment: S.choix(["AVANT", "APRES"], "Avant ou après les travaux (vide = retirer)") }, required: ["documentId"] },
    appeler: (a) => photoAvisClient(str(a.documentId), str(a.moment) === "AVANT" ? "AVANT" : str(a.moment) === "APRES" ? "APRES" : null),
  },
  {
    nom: "suivi-client.photoVisible",
    module: "client_projet",
    categorie: "interne",
    description: "Montre (visible=true) ou retire (visible=false) une photo du projet de la page de suivi du client. Seulement une image rattachée au projet (documentId : fichiers_crm).",
    schema: { type: "object", properties: { documentId: S.id("Photo (Document)"), visible: S.bool("true = visible au client ; false = retirée") }, required: ["documentId", "visible"] },
    appeler: (a) => photoVisibleClient(str(a.documentId), booleen(a.visible)),
  },
  {
    nom: "suivi-client.demanderEnvoi",
    module: "client_projet",
    categorie: "interne",
    description: "Crée la demande d'approbation de l'envoi du lien de suivi au client (courriel sans montant). Rien ne part : L'admin approuve dans le CRM. Équivaut à suivi-client.envoyerLien.",
    schema: { type: "object", properties: { projectId: projet }, required: ["projectId"] },
    appeler: (a) => demanderEnvoiLienSuivi(str(a.projectId)),
  },
  {
    nom: "suivi-client.envoyerLien",
    module: "client_projet",
    categorie: "sortant",
    description: "Envoie au client le courriel avec le lien de sa page de suivi (aucun montant, signé par l'entreprise). Approbation de l'admin.",
    schema: { type: "object", properties: { projectId: projet }, required: ["projectId"] },
    appeler: (a) => envoyerLienSuiviClient(str(a.projectId)),
  },
  // ── Versements ──────────────────────────────────────────────────────────────────────────────────────────────────
  {
    nom: "versements.plan",
    module: "client_projet",
    outil: "versements_projet",
    categorie: "lecture",
    description:
      "ÉCHÉANCIER de facturation du projet (le seul « payé ») : versements des soumissions acceptées (modalités 20/80, 30/30/40…) avec rang (dans le projet), rangSoumission, numéro de la soumission, libellé, %, montant TTC et HT, retenue de garantie et montant à facturer (aFacturerHT/TTC), date prévue, état (a_facturer / facture / paye) et facture liée ; lignesAvenants (chaque avenant accepté : mode « dernier » = compris dans le dernier versement de la 1re soumission, « a_part » = sa propre facture) ; retenuePct et retenues (par soumission, facture de libération) ; encaissement (total, facturé, encaissé, hors comptabilité, reste, paye). Préparer une facture : versements.preparerFacture (versement ou avenant), versements.libererRetenue ; régler la retenue : versements.retenue.",
    schema: { type: "object", properties: { projectId: projet }, required: ["projectId"] },
    appeler: (a) => planVersementsProjet(str(a.projectId)),
  },
  {
    nom: "versements.preparerFacture",
    module: "client_projet",
    categorie: "argent",
    description:
      "Prépare la facture client en BROUILLON d'un versement (une ligne « Versement r de n (p %) — soumission SOU-… », compte de produit et taxes habituels, rattachée au projet). Idempotent : retrouve la facture déjà préparée. Ne comptabilise ni n'envoie rien : l'admin la relit et la comptabilise dans la comptabilité.",
    schema: {
      type: "object",
      properties: {
        projectId: projet,
        rang: S.nombre("Rang du versement dans le projet (1 = dépôt à la signature de la 1re soumission) : champ rang de versements_projet"),
        changeOrderId: S.id("Avenant ACCEPTÉ à facturer À PART (champ lignesAvenants[].id de versements_projet) ; rang ignoré. Refusé si l'avenant est déjà dans la facture du dernier versement"),
      },
      required: ["projectId"],
    },
    appeler: (a) => preparerFactureVersementAction(str(a.projectId), nombre(a.rang) ?? 0, str(a.changeOrderId) || null),
  },
  {
    nom: "versements.libererRetenue",
    module: "client_projet",
    categorie: "argent",
    description:
      "Prépare la facture client en BROUILLON de libération de la retenue de garantie d'une soumission du projet (« Libération de la retenue de garantie (p %) — soumission SOU-… »), à la réception des travaux : refusée tant qu'un de ses versements n'est pas facturé. Idempotent. Ne comptabilise ni n'envoie rien.",
    schema: { type: "object", properties: { projectId: projet, quoteId: S.id("Soumission (défaut : celle du plan du projet) : champ retenues[].quoteId de versements_projet") }, required: ["projectId"] },
    appeler: (a) => libererRetenueAction(str(a.projectId), str(a.quoteId) || null),
  },
  {
    nom: "versements.retenue",
    module: "client_projet",
    categorie: "argent",
    description:
      "Règle la retenue de garantie du projet en % (0 à 20, défaut 0 = aucune) : retenue sur chaque versement des soumissions (jamais sur les avenants) et facturée à part à la réception (versements.libererRetenue). Refusé dès qu'une facture de versement ou de retenue existe (l'annuler d'abord).",
    schema: { type: "object", properties: { projectId: projet, pct: S.nombre("Retenue en % (0 à 20, ex. 10)") }, required: ["projectId", "pct"] },
    appeler: (a) => retenueProjetAction(str(a.projectId), nombre(a.pct) ?? 0),
  },
];
