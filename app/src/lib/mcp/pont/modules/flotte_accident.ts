/**
 * Module Camions et santé-sécurité, étape c — accidents de véhicule, page En cas d'urgence, contacts d'urgence (2026-12-11).
 * Aucun outil ne renvoie emplacementTraceur. Voir modules/leads.ts pour le modèle.
 * Sources : app/(app)/m/sst/accident/actions.ts (sst.accident.*) et app/(app)/sante-securite/reglages/actions.ts
 * (sst.urgence.reglages) ; noms d'action() à deux points → entrées « sst.accident_x » (action() garde son nom).
 *  - enregistrer et soumettre remplacent TOUS les champs du rapport → relecture du brouillon et fusion ;
 *  - soumettre envoie des textos (contacts d'urgence, administrateurs) → « sortant » (approbation) ;
 *  - lectures : employé = ses propres rapports seulement (mêmes règles que l'interface).
 */
import { enregistrerAccident, lireAccidentAction, soumettreAccident, traiterAccident } from "@/app/(app)/m/sst/accident/actions";
import { enregistrerReglagesUrgence } from "@/app/(app)/sante-securite/reglages/actions";
import { donneesDe, lireAccident, listerAccidents } from "@/lib/flotte/accident";
import { CATEGORIES_PHOTOS, DONNEES_VIDES, libelleCamion, type DonneesAccident } from "@/lib/flotte/accident-regles";
import { lireReglagesFlotte } from "@/lib/flotte/reglages";
import { prismaOrg } from "@/lib/organisation/db";
import { S, exigerRole, str, strOu, type ActionMcp } from "../types";

const EMPLOYES = ["ADMIN", "OFFICE", "FIELD"] as const;
const RESPONSABLES = ["ADMIN", "OFFICE"] as const;

const CHAMPS_RAPPORT = {
  vehicleId: S.id("Camion (Vehicle)"),
  date: S.date("Date de l'accident AAAA-MM-JJ"),
  heure: S.texte("Heure HH:MM (heure de Québec)"),
  lieu: S.texte("Lieu"),
  conducteurNom: S.texte("Conducteur"),
  passagers: S.texte("Passagers"),
  meteoChaussee: S.texte("Météo et état de la chaussée"),
  remorqueAttelee: S.bool("Remorque attelée"),
  autreConducteur: S.texte("Autre conducteur : nom"),
  autreTelephone: S.texte("Autre conducteur : téléphone"),
  autrePermis: S.texte("Autre conducteur : numéro de permis"),
  autreProprietaire: S.texte("Propriétaire de l'autre véhicule"),
  autreVehicule: S.texte("Autre véhicule (marque, modèle, couleur)"),
  autrePlaque: S.texte("Plaque de l'autre véhicule"),
  autreAssureur: S.texte("Assureur de l'autre véhicule"),
  autrePolice: S.texte("Numéro de police d'assurance de l'autre véhicule"),
  policeSurPlace: S.bool("Police venue sur place"),
  numeroEvenement: S.texte("Numéro d'événement de la police"),
  agent: S.texte("Agent (nom, matricule, poste)"),
  blesses: S.bool("Il y a des blessés"),
  blessesDetail: S.texte("Détail des blessés (qui, quelles blessures)"),
  temoins: { type: "array", items: { type: "object", properties: { nom: { type: "string" }, telephone: { type: "string" } } }, description: "Témoins [{ nom, telephone }] (remplace la liste)" },
  description: S.texte("Comment c'est arrivé"),
  dommages: S.texte("Dommages"),
  constatRempli: S.bool("Constat amiable rempli"),
  camionRemorque: S.bool("Camion remorqué"),
  photos: {
    type: "array",
    items: { type: "object", properties: { id: { type: "string", description: "Document déjà téléversé" }, categorie: { type: "string", enum: [...CATEGORIES_PHOTOS] } }, required: ["id"] },
    description: "Photos (remplace la liste) : ids de Document (fichier_televerser_*), catégorie VEHICULES / PLAQUES / DOMMAGES / LIEUX / CONSTAT / CROQUIS",
  },
};

/** Brouillon actuel (id fourni) fusionné avec les champs fournis : une modification partielle n'efface pas le reste. */
async function fusion(a: Record<string, unknown>): Promise<{ id: string | null; donnees: DonneesAccident } | { erreur: string }> {
  const user = await exigerRole(...EMPLOYES);
  const id = strOu(a.id) ?? null;
  let base: DonneesAccident = { ...DONNEES_VIDES };
  if (id) {
    const lu = await lireAccident(user, id);
    if (!lu) return { erreur: "Rapport introuvable." };
    base = donneesDe(lu);
  }
  const fusionne: Record<string, unknown> = { ...base };
  for (const k of Object.keys(CHAMPS_RAPPORT)) if (a[k] !== undefined) fusionne[k] = a[k];
  return { id, donnees: fusionne as unknown as DonneesAccident };
}

export const ACTIONS_FLOTTE_ACCIDENT: ActionMcp[] = [
  // ── Lectures ────────────────────────────────────────────────────────────────
  {
    nom: "sst.accidents_vehicule_lister",
    module: "sst",
    categorie: "lecture",
    description:
      "Rapports d'accident de véhicule (pages /sante-securite/accidents et /m/sst/accident) : date, camion, conducteur, lieu, statut BROUILLON / SOUMIS / TRAITE, blessés oui/non. Employé : ses propres rapports seulement. statut: OUVERTS = soumis à traiter.",
    schema: { type: "object", properties: { statut: S.choix(["BROUILLON", "SOUMIS", "TRAITE", "OUVERTS"], "Filtre (défaut : tous)") } },
    appeler: async (a) => {
      const user = await exigerRole(...EMPLOYES);
      const s = str(a.statut);
      const liste = await listerAccidents(user, { statut: (["BROUILLON", "SOUMIS", "TRAITE", "OUVERTS"] as const).find((x) => x === s) });
      return {
        accidents: liste.map((x) => ({
          id: x.id, statut: x.statut, date: x.date?.toISOString().slice(0, 10) ?? null, heure: x.heure, lieu: x.lieu,
          camion: libelleCamion(x.vehicle), conducteur: x.conducteurNom, blesses: x.blesses, policeSurPlace: x.policeSurPlace,
          camionRemorque: x.camionRemorque, soumisLe: x.soumisLe?.toISOString() ?? null,
        })),
      };
    },
  },
  {
    nom: "sst.accident_lire",
    module: "sst",
    categorie: "lecture",
    description:
      "Un rapport d'accident de véhicule au complet (page /sante-securite/accidents/[id]) : lieu, camion et son assureur, conducteur, autre véhicule et assureur, police, blessés et détail, témoins, description, dommages, photos par catégorie (ids de Document), signature (nom, date), entrées du registre liées. Employé : ses propres rapports seulement.",
    schema: { type: "object", properties: { id: S.id("Rapport d'accident (VehicleAccident)") }, required: ["id"] },
    appeler: (a) => lireAccidentAction(str(a.id)),
  },
  {
    nom: "sst.urgence_lire",
    module: "sst",
    categorie: "lecture",
    description:
      "Page « En cas d'urgence » (/m/urgence) et réglages /sante-securite/reglages : numéros d'urgence (911, 811, CNESST), contacts d'urgence de l'entreprise, marches à suivre (route, travail), seuil des dommages matériels importants, liste de suivi et liens CNESST.",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await exigerRole(...EMPLOYES);
      const { orgId } = await prismaOrg();
      const r = await lireReglagesFlotte(orgId);
      return {
        numeros: [{ nom: "Urgence", numero: "911" }, { nom: "Info-Santé", numero: "811" }, { nom: "CNESST", numero: "1 844 838-0808" }],
        contactsUrgence: r.contactsUrgence, marcheRoute: r.marcheRoute, marcheTravail: r.marcheTravail,
        seuilDommagesCnesst: r.seuilDommagesCnesst, suiviCnesst: r.suiviCnesst, liensCnesst: r.liensCnesst,
      };
    },
  },
  // ── Écritures ───────────────────────────────────────────────────────────────
  {
    nom: "sst.accident_enregistrer",
    module: "sst",
    categorie: "interne",
    description:
      "Crée (sans id) ou complète (avec id) le BROUILLON d'un rapport d'accident de véhicule. Seuls les champs fournis changent (le brouillon est relu et fusionné). Rien n'est envoyé : pour soumettre, sst.accident_soumettre.",
    schema: { type: "object", properties: { id: S.id("Rapport existant (vide = nouveau brouillon)"), ...CHAMPS_RAPPORT } },
    appeler: async (a) => {
      const f = await fusion(a);
      if ("erreur" in f) return { ok: false, error: f.erreur };
      return enregistrerAccident(f.id, f.donnees);
    },
  },
  {
    nom: "sst.accident_soumettre",
    module: "sst",
    categorie: "sortant",
    description:
      "Soumet un rapport d'accident de véhicule signé par le conducteur (date, lieu et description exigés) : texto IMMÉDIAT aux contacts d'urgence de l'entreprise et alerte aux administrateurs (« Accident de véhicule déclaré (camion X), ouvre Battlefield » + lien, jamais de détail de blessure). Les champs fournis complètent d'abord le brouillon. signatureImage = image PNG (data:image/png;base64,…) de la signature du conducteur.",
    schema: {
      type: "object",
      properties: { id: S.id("Rapport (brouillon)"), signatureNom: S.texte("Nom du conducteur qui signe"), signatureImage: S.texte("Signature du conducteur : data:image/png;base64,…"), ...CHAMPS_RAPPORT },
      required: ["id", "signatureNom", "signatureImage"],
    },
    appeler: async (a) => {
      const f = await fusion(a);
      if ("erreur" in f) return { ok: false, error: f.erreur };
      return soumettreAccident(f.id, f.donnees, { nom: str(a.signatureNom), image: str(a.signatureImage) });
    },
  },
  {
    nom: "sst.accident_traiter",
    module: "sst",
    categorie: "interne",
    description: "Marque un rapport d'accident de véhicule SOUMIS comme traité (assurances, réparations et suivi faits). Responsables seulement.",
    schema: { type: "object", properties: { id: S.id("Rapport soumis") }, required: ["id"] },
    appeler: async (a) => {
      await exigerRole(...RESPONSABLES);
      return traiterAccident(str(a.id));
    },
  },
  {
    nom: "sst.urgence_reglages",
    module: "sst",
    categorie: "interne",
    description:
      "Réglages d'urgence et CNESST (page /sante-securite/reglages, administrateurs) : seules les clés fournies changent. contactsUrgence = 2 au plus [{ nom, telephone }] (remplace la liste ; avisés par texto à chaque accident soumis) ; marcheRoute / marcheTravail = [{ titre, texte }] ; seuilDommagesCnesst = montant en $ ou null ; suiviCnesst = [{ cle?, libelle }] (garder la cle existante d'un élément) ; liensCnesst = [{ libelle, url https }].",
    schema: {
      type: "object",
      properties: {
        contactsUrgence: { type: "array", items: { type: "object", properties: { nom: { type: "string" }, telephone: { type: "string" } } }, description: "Contacts d'urgence (2 au plus)" },
        marcheRoute: { type: "array", items: { type: "object", properties: { titre: { type: "string" }, texte: { type: "string" } } }, description: "Marche à suivre : accident de la route" },
        marcheTravail: { type: "array", items: { type: "object", properties: { titre: { type: "string" }, texte: { type: "string" } } }, description: "Marche à suivre : accident du travail" },
        seuilDommagesCnesst: { type: ["number", "null"], description: "Seuil des dommages matériels importants ($), null = inconnu" },
        suiviCnesst: { type: "array", items: { type: "object", properties: { cle: { type: "string" }, libelle: { type: "string" } } }, description: "Liste de suivi CNESST par événement" },
        liensCnesst: { type: "array", items: { type: "object", properties: { libelle: { type: "string" }, url: { type: "string" } } }, description: "Liens utiles CNESST" },
      },
    },
    appeler: (a) => {
      const entree: Record<string, unknown> = {};
      for (const k of ["contactsUrgence", "marcheRoute", "marcheTravail", "seuilDommagesCnesst", "suiviCnesst", "liensCnesst"]) if (a[k] !== undefined) entree[k] = a[k];
      return enregistrerReglagesUrgence(entree as Parameters<typeof enregistrerReglagesUrgence>[0]);
    },
  },
];
