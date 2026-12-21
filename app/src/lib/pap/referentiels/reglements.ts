/**
 * Plan 18 (porte-à-porte), chantier A : règles de sollicitation de départ (ReglementMunicipal) pour chaque ville du
 * territoire. TOUTES sont semées « A_VERIFIER » (donc bloquées pour les vendeurs) : c'est l'admin qui confirme.
 * Sources : étude 18 §2.3 et recherche du 2026-11-21 (pages officielles des villes, aucun nom récupéré).
 *
 * « Voir au rôle » (lienRole) : AUCUN outil officiel ne permet d'ouvrir une fiche par une URL (sessions serveur,
 * captchas Turnstile/reCAPTCHA). lienRole = page de recherche officielle (lienRoleDirect = false) : l'appli ouvre la
 * page et copie le matricule (format 4-2-4-1-3-4, voir `matriculeDecoupe`) ou l'adresse dans le presse-papiers.
 * Les fiches officielles montrent le nom du propriétaire : consultation une à la fois par une personne, jamais extraite.
 */

export interface ReglementDepart {
  codeMunicipalite: string;
  ville: string;
  permisRequis: boolean;
  dureePermisJours: number | null;
  jours: number[];
  heureDebut: string;
  heureFin: string;
  lienRole: string | null;
  lienRoleDirect: boolean;
  lienReglement: string | null;
  notes: string;
}

const IMMONET = (fournSeq: number) =>
  `https://pdi.pgmunicipal.com/immosoft/controller/ImmoNetPub/U4051/trouverParMatricule?language=fr&fourn_seq=${fournSeq}`;
const ROLE_QUEBEC = "https://www.ville.quebec.qc.ca/citoyens/taxes_evaluation/evaluation_fonciere/role/index.aspx";
const GONET = (code: string) => `https://www.goazimut.com/GOnet6/index.html?m=${code}`;

const LUN_SAM = [1, 2, 3, 4, 5, 6];
const A_VERIFIER = "À vérifier auprès de la municipalité : permis de colporteur, durée, heures et jours permis.";

const base = (codeMunicipalite: string, ville: string, lienRole: string | null, notes: string): ReglementDepart => ({
  codeMunicipalite, ville, permisRequis: true, dureePermisJours: null, jours: LUN_SAM, heureDebut: "09:00", heureFin: "20:00",
  lienRole, lienRoleDirect: false, lienReglement: null, notes,
});

export const REGLEMENTS_DEPART: readonly ReglementDepart[] = [
  {
    ...base("23027", "Québec", ROLE_QUEBEC,
      "R.V.Q. 42 : permis de colporteur PAR VENDEUR, 90 jours (environ 100 à 118 $, à confirmer), lun.–sam. 9 h–20 h, rien le dimanche ; attestation d'absence d'antécédents et permis de l'OPC exigés ; respecter les affiches « pas de sollicitation ». Demande au comptoir de la Centrale de police (495, boul. Louis-XIV). Rôle : onglet Matricule (4-2-4-1-3-4)."),
    dureePermisJours: 90,
    lienReglement: "https://reglements.ville.quebec.qc.ca/fr/showdoc/cr/R.V.Q.42",
  },
  {
    ...base("25213", "Lévis", IMMONET(293),
      "RV-2015-14-26 : permis de colportage PAR VENDEUR, 3 mois, 132 $ (chèque visé ou mandat, au comptoir), lun.–sam. 9 h–20 h, traitement en 7 jours ouvrables. Formulaire : https://levis.ca/fr/formulaires/demande-de-permis-de-colportage. Rôle : Immonet (captcha), recherche par matricule."),
    dureePermisJours: 90, // « 3 mois » : 90 jours, la valeur prudente
    lienReglement: "https://levis.ca/fr/services/reglements-et-permis/autres-permis-ou-autorisations/permis-de-colportage",
  },
  {
    ...base("23072", "Saint-Augustin-de-Desmaures", ROLE_QUEBEC,
      "REGVSAD-2013-385 : permis de colporteur PAR VENDEUR, 90 jours, environ 100 $, lun.–sam. 9 h–20 h (même modèle que Québec). Rôle : outil de la Ville de Québec (agglomération) ; Immonet de la ville aussi (fourn_seq 373)."),
    dureePermisJours: 90,
    lienReglement: "https://vsad.ca/uploads/PDF-GREFFE/Reglements/rgl-2013-385-20161123.pdf",
  },
  base("23057", "L'Ancienne-Lorette", ROLE_QUEBEC, `${A_VERIFIER} Rôle : outil de la Ville de Québec (agglomération).`),
  base("23802", "Wendake", null, `${A_VERIFIER} Territoire de la Nation huronne-wendat (conseil de la Nation) : aucun rôle d'évaluation au MAMH.`),
  base("22040", "Lac-Beauport", IMMONET(267), `${A_VERIFIER} Rôle : Immonet (MRC de La Jacques-Cartier).`),
  base("22035", "Stoneham-et-Tewkesbury", IMMONET(511), `${A_VERIFIER} Rôle : Immonet (non lié depuis le site de la ville, qui renvoie à Sigale).`),
  base("22045", "Sainte-Brigitte-de-Laval", IMMONET(399), `${A_VERIFIER} Rôle : Immonet.`),
  base("22030", "Lac-Delage", "http://www.cibgm.ca/role/municipalite.php?id=22030", `${A_VERIFIER} Rôle : CIBGM (formulaire, matricule 4-2-4-1-3-4).`),
  base("22020", "Shannon", IMMONET(507), `${A_VERIFIER} Rôle : Immonet.`),
  base("22025", "Saint-Gabriel-de-Valcartier", IMMONET(617), `${A_VERIFIER} Rôle : Immonet.`),
  base("22010", "Fossambault-sur-le-Lac", IMMONET(234), `${A_VERIFIER} Rôle : Immonet.`),
  base("22015", "Lac-Saint-Joseph", "https://www.villelacstjoseph.com/fr/services-aux-citoyens/role-d-evaluation-en-ligne/", `${A_VERIFIER} Rôle : Sigale (carte de la MRC, anti-robot) depuis la page de la ville.`),
  base("22005", "Sainte-Catherine-de-la-Jacques-Cartier", IMMONET(553), `${A_VERIFIER} Rôle : Immonet.`),
  base("21045", "Boischatel", IMMONET(194), `${A_VERIFIER} Rôle : Immonet (aussi GOnet6 de la MRC de La Côte-de-Beaupré).`),
  base("21040", "L'Ange-Gardien", GONET("21040"), `${A_VERIFIER} Rôle : GOnet6 (carte, lien du site de la ville) ; Immonet existe aussi (fourn_seq 277).`),
  base("21035", "Château-Richer", GONET("21035"), `${A_VERIFIER} Rôle : GOnet6 de la MRC de La Côte-de-Beaupré.`),
];

/** « 617210236500000000 » → « 6172-10-2365-0-000-0000 » (saisie des outils de rôle en ligne). */
export function matriculeDecoupe(m: string): string | null {
  if (!/^\d{18}$/.test(m)) return null;
  return [m.slice(0, 4), m.slice(4, 6), m.slice(6, 10), m.slice(10, 11), m.slice(11, 14), m.slice(14)].join("-");
}
