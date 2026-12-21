/** Pont MCP — fiche de l'entreprise (app/(app)/admin/entreprise/actions.ts) : identité légale et réglages des documents. */
import { choisirSpecimenCheque, enregistrerEntreprise, retirerSpecimenCheque } from "@/app/(app)/admin/entreprise/actions";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { S, exigerRole, fd, type ActionMcp } from "../types";

const CHAMPS = {
  raisonSociale: S.texte("Raison sociale"),
  nomCommercial: S.texte("Nom commercial"),
  neq: S.texte("NEQ"),
  numeroTps: S.texte("Numéro de TPS"),
  numeroTvq: S.texte("Numéro de TVQ"),
  licenceRbq: S.texte("Licence RBQ"),
  adresse: S.texte("Adresse"),
  ville: S.texte("Ville"),
  province: S.texte("Province (2 lettres)"),
  codePostal: S.texte("Code postal"),
  telephone: S.texte("Téléphone"),
  telephoneSoumissions: S.texte("Téléphone des soumissions"),
  courriel: S.texte("Courriel"),
  siteWeb: S.texte("Site web"),
  couleurPrimaire: S.texte("#RRGGBB"),
  signatureCommunications: S.texte("Signature des communications"),
  representant: S.texte("Représentant"),
  piedFacture: S.texte("Pied de facture"),
  interacCourriel: S.texte("Virement Interac imprimé sur les factures : courriel du destinataire (vide = courriel de l'entreprise)"),
  interacQuestion: S.texte("Virement Interac : question de sécurité imprimée sur les factures"),
  interacReponse: S.texte("Virement Interac : réponse imprimée sur les factures"),
  debutExercice: S.texte("Début d'exercice MM-JJ"),
  conditionsPaiementJours: S.nombre("Conditions de paiement (jours)"),
  garantieMoisDefaut: S.nombre("Garantie par défaut des soumissions, en mois (12 = 1 an, 0 = aucune ; vide = habitude du gabarit)"),
  garantieTexteDefaut: S.texte("Phrase de garantie par défaut (vide = « Garantie de N an(s) sur la main-d'œuvre » générée)"),
  rabaisSignatureActif: { type: "boolean", description: "Rabais de signature rapide offert par défaut sur les soumissions envoyées (décompte sur la page de signature). false = désactivé." },
  rabaisSignatureHeures: S.nombre("Rabais de signature rapide : délai pour signer, en heures, à partir de l'envoi (ex. 24)"),
  rabaisSignatureType: S.choix(["POURCENTAGE", "MONTANT"], "Rabais de signature rapide : POURCENTAGE du prix avant taxes ou MONTANT fixe en $ avant taxes"),
  rabaisSignatureValeur: S.nombre("Rabais de signature rapide : valeur (5 = 5 %, ou 250 = 250 $ selon le type)"),
  affichagePrixOptions: S.choix(["AVANT_TAXES", "TAXES_INCLUSES", "LES_DEUX"], "Prix de chaque option sur la page de signature des soumissions (défaut LES_DEUX ; une soumission peut avoir le sien : devis.affichagePrixOptions)"),
};
const CLES = Object.keys(CHAMPS);

async function lire() {
  const { db } = await prismaOrg();
  return db.organizationSettings.findUnique({ where: { organizationId: await getOrgId() } });
}

export const ACTIONS_ENTREPRISE: ActionMcp[] = [
  {
    nom: "entreprise.lire",
    module: "entreprise",
    categorie: "lecture",
    description: "Fiche de l'entreprise : raison sociale, NEQ, numéros de taxes, licence RBQ, coordonnées, signature, pied de facture, virement Interac des factures (courriel, question, réponse), exercice, conditions de paiement, garantie par défaut des soumissions, prix des options sur la page de signature (affichagePrixOptions), rabais de signature rapide par défaut (rabaisSignatureActif, Heures, Type, Valeur ; par soumission : devis.rabaisSignature).",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await exigerRole("ADMIN");
      const s = (await lire()) as Record<string, unknown> | null;
      return s ? { ...Object.fromEntries(CLES.map((k) => [k, s[k] ?? null])), specimenChequeDepose: !!s.specimenChequeDocumentId } : { ok: false, error: "Fiche introuvable." };
    },
  },
  {
    nom: "entreprise.canauxEntrants",
    module: "entreprise",
    categorie: "lecture",
    description: "Canaux ENTRANTS de l'entreprise (Réglages → Intégrations) : numéros de textos, sites, comptes ChatbotX, pages Facebook et boîtes par lesquels un message arrive chez elle (type, valeur, actif). Un message reçu sur un autre canal est rejeté. Attribution : console de la plateforme seulement.",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await exigerRole("ADMIN");
      const { db, orgId } = await prismaOrg();
      const canaux = await db.canalEntrant.findMany({ where: { organizationId: orgId }, orderBy: [{ type: "asc" }, { createdAt: "asc" }], select: { type: true, valeur: true, actif: true } });
      return { canaux, note: canaux.length ? undefined : "Aucun canal enregistré : l'opératrice garde ceux de la configuration du serveur ; une autre entreprise ne reçoit encore rien." };
    },
  },
  {
    nom: "entreprise.mesuresConnecteur",
    outil: "connecteur_mesures",
    module: "entreprise",
    description: "Mesures du connecteur Claude : durée (ms) et taille (caractères) des appels d'outils depuis le dernier redémarrage du CRM, par outil (les plus coûteux d'abord) et les 30 derniers appels. Sert à trouver ce qui est lent ou lourd.",
    categorie: "lecture",
    schema: { type: "object", properties: { minutes: S.nombre("Seulement les N dernières minutes (défaut : tout)") } },
    appeler: async (a) => {
      await exigerRole("ADMIN");
      const { mesuresDe } = await import("@/lib/mcp/mesures");
      return mesuresDe(await getOrgId(), typeof a.minutes === "number" ? a.minutes : undefined);
    },
  },
  {
    nom: "entreprise.enregistrer",
    module: "entreprise",
    categorie: "argent",
    description: "Modifie la fiche de l'entreprise (seuls les champs fournis changent), donc tout ce que le PDF des factures imprime : en-tête (nom commercial, raison sociale, adresse, courriel, site, couleur), numéros de TPS/TVQ, pied de facture, encadré « Comment payer » (interacCourriel, interacQuestion, interacReponse ; champ vide = ligne non imprimée). Touche les numéros de taxes et les conditions de paiement imprimés sur les factures et soumissions : approbation requise.",
    schema: { type: "object", properties: CHAMPS },
    appeler: async (a) => {
      const s = (await lire()) as Record<string, unknown> | null;
      if (!s) return { ok: false, error: "Fiche introuvable." };
      const v: Record<string, unknown> = {};
      for (const k of CLES) v[k] = a[k] !== undefined ? a[k] : (s[k] ?? "");
      return enregistrerEntreprise(fd(v));
    },
  },
  {
    nom: "entreprise.choisirSpecimenCheque",
    module: "entreprise",
    categorie: "argent",
    description: "Prend comme spécimen de chèque des factures (bloc « Paiement par dépôt direct » du PDF) un fichier déjà présent dans les Fichiers du CRM : image PNG/JPEG/WebP ou PDF (1re page). Donner l'id du fichier (outils de fichiers). Touche les coordonnées bancaires imprimées sur les factures : approbation requise.",
    schema: { type: "object", properties: { documentId: S.texte("Id du fichier (Document) à utiliser comme spécimen") }, required: ["documentId"] },
    appeler: async (a) => choisirSpecimenCheque(String(a.documentId ?? "")),
  },
  {
    nom: "entreprise.retirerSpecimenCheque",
    module: "entreprise",
    categorie: "argent",
    description: "Retire le spécimen de chèque imprimé au bas des factures (« Paiement par dépôt direct »). Le fichier reste dans les documents ; en déposer un nouveau se fait dans Réglages → Entreprise. Touche les factures : approbation requise.",
    schema: { type: "object", properties: {} },
    appeler: async () => retirerSpecimenCheque(),
  },
];
