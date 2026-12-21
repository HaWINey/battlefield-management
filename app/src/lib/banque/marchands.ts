/**
 * Plan 20 phase 3 — classement par marchand. Module PUR : regroupe les transactions par marchand et propose
 * ce qu'elles sont, pour classer des centaines de lignes en quelques décisions.
 *
 * Trois natures :
 *  - ENTREPRISE : dépense de Exemple (compte de charge + taxes) ; « sure » = appliquée sans demander ;
 *  - PERSONNEL : dépense ou mouvement de l'admin hors Exemple (carte de crédit à son nom) → ignorée, aucune écriture ;
 *  - A_VOIR : ça dépend (essence, restaurant, Amazon…) → l'admin décide pour le groupe entier.
 * Règles écrites sur des libellés de relevés bancaires et de cartes de crédit et sur les dépenses déjà saisies dans le CRM.
 */
import type { CategorieBanque } from "./cataloguer";

export type Nature = "ENTREPRISE" | "PERSONNEL" | "A_VOIR";
/** QC = TPS + TVQ incluses dans le total ; AUCUNE = fournisseur hors Québec / non taxable (aucun crédit réclamé). */
export type Taxe = "QC" | "AUCUNE";

export interface Suggestion {
  nature: Nature;
  /** Appliquée d'office par le classement automatique (sinon : proposée seulement). */
  sure: boolean;
  /** Numéro du compte de charge (ENTREPRISE, ou proposition pour A_VOIR). */
  compte: string | null;
  taxe: Taxe;
  /** Clé du groupe (marchand nettoyé). */
  groupe: string;
  raison: string;
}

interface Regle {
  motif: RegExp;
  groupe: string;
  nature: Nature;
  sure?: boolean;
  compte?: string;
  taxe?: Taxe;
  raison: string;
}

const E = (motif: RegExp, groupe: string, compte: string, raison: string, taxe: Taxe = "QC", sure = true): Regle => ({ motif, groupe, nature: "ENTREPRISE", sure, compte, taxe, raison });
const P = (motif: RegExp, groupe: string, raison: string): Regle => ({ motif, groupe, nature: "PERSONNEL", sure: true, raison });
const V = (motif: RegExp, groupe: string, compte: string | undefined, raison: string, taxe: Taxe = "QC"): Regle => ({ motif, groupe, nature: "A_VOIR", compte, taxe, raison });

/** L'ordre compte : la première règle qui correspond gagne. Libellé comparé en MAJUSCULES sans accents. */
export const REGLES: readonly Regle[] = [
  // ── Entreprise, sûr : matériaux, location, chantier
  E(/HOME DEPOT/, "Home Depot", "5000", "quincaillerie (matériaux)"),
  E(/\bCANAC\b/, "Canac", "5000", "quincaillerie (matériaux)"),
  E(/\bRONA\b|RENO-DEPOT/, "Rona", "5000", "quincaillerie (matériaux)"),
  E(/PATRICK MORIN|P\.? ?A\.? MORIN/, "Patrick Morin", "5000", "quincaillerie (matériaux)"),
  E(/\bBMR\b/, "BMR", "5000", "quincaillerie (matériaux)"),
  E(/PEPINIERE|CENTRE JARDIN|CENTRE DU JARDIN|JARDIN HAMEL/, "Pépinières et centres jardin", "5000", "végétaux (aménagement paysager)"),
  E(/PAVES? CONCEPT|PAVE SELECT|PERMACON|TECHNO ?PIERRE|BETON|MATERIAUX|PIERRE ?DE ?TAILLE/, "Pavés et matériaux de pavage", "5000", "matériaux de pavage"),
  E(/AMERICAN IRON|ACIER|METAL/, "Acier et métal", "5000", "matériaux"),
  E(/GROUPE LAMBERT|AMI-LOUE|LOU-TEC|SIMPLEX/, "Location d'équipement", "5150", "location d'équipement / remorque"),
  E(/ECOCENTRE|CONTENEUR|DEMOLITION/, "Conteneurs et disposition", "5250", "disposition"),
  E(/BUREAU EN GROS|STAPLES/, "Bureau en gros", "6230", "fournitures de bureau"),
  E(/\bREQ\b|REGISTRAIRE|\bRBQ\b|APCHQ/, "Registraire / RBQ", "6350", "cotisations et droits", "AUCUNE"),
  E(/GOOGLE ?\*?ADS|GOOGLE\*ADS/, "Google Ads", "6330", "publicité de l'entreprise", "AUCUNE"),
  E(/FACEBK|FACEBOOK|META ?PLATFORMS/, "Publicité Facebook / Instagram", "6330", "publicité Meta", "AUCUNE"),
  E(/GSUITE OPERATRICE|WORKSPACE OPERATRICE/, "Google Workspace (entreprise)", "6240", "courriel de l'entreprise", "AUCUNE"),
  E(/JOBBER/, "Jobber", "6240", "logiciel de gestion", "AUCUNE"),
  E(/TWILIO/, "Twilio (textos du CRM)", "6220", "textos de l'entreprise", "AUCUNE"),
  E(/CUMMINS/, "Cummins", "6110", "pièces et réparation de moteur"),
  E(/^(FIXED )?SERVICE CHARGES|^FRAIS (FIXES|DE SERVICE)|CHARGES - COMMERCIAL DEPOSIT/, "Frais bancaires", "6310", "frais du compte de l'entreprise", "AUCUNE"),

  // ── Entreprise, à confirmer : logiciels (l'admin peut avoir d'autres projets), petits outils, véhicules
  V(/CANADIAN TIRE/, "Canadian Tire", "5350", "petits outils ou achat personnel"),
  V(/CLOUDFLARE|SUPABASE|ANTHROPIC|CLAUDE\.AI|OPENROUTER|HIGGSFIELD|LOVABLE|CANVA|WETRANSFER|ADOBE|SHOPIFY|OPENAI|CHATGPT|VERCEL|NETLIFY|GITHUB|APIFY|WIX|PODCASTLE|VIDIQ|ZEFFY/, "Logiciels et IA", "6240", "abonnements : entreprise ou autre projet ?", "AUCUNE"),
  V(/AMZN|AMAZON/, "Amazon", "5350", "outils / fournitures ou achat personnel"),
  V(/COSTCO ESSENCE|PETRO-?CANADA|\bSHELL\b|ESSO|ULTRAMAR|IRVING|CIRCLE K|HARNOIS|SONIC|CREVIER/, "Essence", "6100", "camion de Exemple ou auto personnelle"),
  V(/COUCHE-?TARD|PROXI|DEPANNEUR|PROVI-SOIR|BONSOIR/, "Dépanneurs (Couche-Tard…)", "6340", "essence, collation d'équipe ou personnel"),
  V(/TIM HORTONS|MCDONALD|SUBWAY|A&W|STARBUCKS|SECOND CUP|PIZZA|BURGER|CASSE-CROUTE|RESTAURANT|RESTO|CAFE\b|BISTRO|POULET|SHAWARMA|SUSHI|DOORDASH|SKIP/, "Restaurants et cafés", "6340", "repas d'équipe / client ou personnel"),
  V(/COSTCO/, "Costco", "5350", "fournitures ou épicerie personnelle"),
  V(/\bSQ \*|SUMUP|SQUARE/, "Petits marchands (Square, SumUp)", undefined, "à identifier"),
  V(/INTERAC CANADA/, "Frais Interac", "6310", "frais de virement", "AUCUNE"),
  V(/BEST BUY|APPLE STORE|DELL|LENOVO/, "Électronique", "1580", "matériel informatique ou personnel"),
  V(/GOSSELIN PHOTO/, "Gosselin Photo", "5350", "matériel photo ou personnel"),
  V(/IKEA/, "IKEA", "6230", "mobilier ou personnel"),
  V(/POSTE|PUROLATOR|FEDEX|UPS\b/, "Postes et messagerie", "6900", "envoi"),
  V(/KIA|TOYOTA|HONDA|FORD|GM\b|PNEU|GARAGE|LAVE-?AUTO|AVELO/, "Véhicules", "6110", "véhicule de Exemple ou personnel"),

  // ── Personnel, sûr
  P(/GOOGLE ?\*?GOOGLE ONE|GOOGLE ONE/, "Google (personnel)", "abonnement personnel ou d'un autre projet"),
  P(/APPLE\.COM\/BILL|ITUNES|NETFLIX|SPOTIFY|DISNEY|CRAVE|PRIME VIDEO|YOUTUBE|P\.SKOOL|SKOOL/, "Abonnements personnels", "divertissement / abonnement personnel"),
  P(/TRIP\.COM|HOSTELWORLD|AIRBNB|BOOKING|EXPEDIA|HOTEL|AUBERGE|AIRLINES|AIR CANADA|WESTJET|FLAIR|PORTER|TRANSAT|AIR-SERV|NAVIGO|VILLAGE VACANCES|STATION TOURISTIQUE|BACKPACKERS|SAILY|HOLAFLY|ESIM|EASYJET/, "Voyages", "voyage personnel"),
  P(/ALIPAY|DIDI/, "Paiements mobiles à l'étranger", "voyage personnel"),
  P(/UBER|LYFT|FRESH PREP|HELLOFRESH|GOODFOOD/, "Uber et repas livrés", "personnel"),
  P(/\bIGA\b|MARCHE |MAXI\b|SUPER C|METRO PLUS|PROVIGO|LOBLAWS|WALMART|DOLLARAMA/, "Épicerie et magasins", "épicerie / achats personnels"),
  P(/ANYTIME FIT|MAXIFORME|ENERGIE CARDIO|NAUTILUS|GYM|CENTRE DE SKI|SKI /, "Sport et loisirs", "loisirs personnels"),
  P(/\bBAR\b|BRASSERIE|\bPUB\b|TAVERNE|\bSAQ\b|CINEMA/, "Bars, SAQ, sorties", "sorties personnelles"),
  P(/BRUNET|JEAN COUTU|UNIPRIX|PHARMAPRIX|FAMILIPRIX|PROXIM\b|CLINIQUE|DENTISTE/, "Pharmacie et santé", "santé personnelle"),
  P(/FIZZ|VIDEOTRON|BELL MOBIL|ROGERS|KOODO|VIRGIN/, "Cellulaire personnel", "forfait personnel"),
];

/** Pays étrangers (fin de libellé de carte : « … ROMA ITA ») : achats faits en voyage. */
const PAYS_ETRANGERS = /\s(CHN|CRI|ITA|FRA|IRL|ESP|PRT|MEX|GBR|DEU|JPN|THA|NLD|BEL|CHE|AUT|GRC|HRV|TUR|MAR|DOM|CUB|PER|COL|BRA|ARG|ISL|NOR|SWE|DNK|POL|CZE|HUN|VNM|KHM|IDN|PHL|KOR|SGP|AUS|NZL)$/;

const sansAccentsMaj = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim();

/** Clé de groupe d'un marchand sans règle : deux premiers mots significatifs (sans numéros de magasin ni ville). */
export function cleMarchand(texte: string): string {
  const mots = sansAccentsMaj(texte)
    .replace(/\*.*$/, "") // « ALIPAY*TAXI EXEMPLE » → « ALIPAY »
    .split(" ")
    .filter((m) => m && !/[\d#()]/.test(m) && !/^(THE|LE|LA|LES|DE|DU|DES|INC\.?|QC|ON|BC|NS|NB|AB|CA)$/.test(m));
  return mots.slice(0, 2).join(" ") || sansAccentsMaj(texte).slice(0, 24) || "(sans libellé)";
}

/** Catégories bancaires qui ne passent JAMAIS par une règle de marchand (pas un achat). */
const HORS_MARCHAND: ReadonlySet<string> = new Set<CategorieBanque>(["VIREMENT_ENVOYE", "VIREMENT_RECU", "TRANSFERT_INTERNE", "PAIEMENT_CARTE", "DEPOT", "PAIE", "GOUVERNEMENT", "RETRAIT", "CHEQUE"]);

/**
 * Proposition pour UNE transaction non liée. `carte` : relevé de carte de crédit ; `carteDeAdmin` : carte au nom de l'admin
 * (carte personnelle, BANQUE_CARTE_PERSONNELLE) : ce qui n'est pas un achat chez un marchand (paiement reçu, intérêts, remise, avance) y est
 * personnel. Sur une carte de l'entreprise, le paiement est déjà inscrit côté compte chèque.
 */
export function suggerer(
  t: { description: string; montant: number; categorie: string | null; contrepartie: string | null },
  carte: boolean,
  carteDeAdmin: boolean = carte,
  /** Organisation opératrice (Exemple) : textes d'origine. Autre entreprise : textes neutres (neutraliserSuggestion). */
  operatrice = true,
): Suggestion {
  const s = suggererBrut(t, carte, carteDeAdmin);
  return operatrice ? s : neutraliserSuggestion(s);
}

/**
 * Textes d'aide d'une suggestion pour une AUTRE entreprise que Exemple (audit 2e organisation, F14) : ni « Exemple », ni
 * « l'admin », ni Entreprise B, ni les numéros de compte ou de téléphone de Exemple. Groupe et raison seulement (le classement
 * lui-même est inchangé) ; appliqué de la même façon partout, les groupes restent comparables entre eux.
 */
export function neutraliserSuggestion(s: Suggestion): Suggestion {
  const neutre = (x: string) =>
    x
      .replace(/\s*\((?:compte [\d-]+|\+1[\d -]+|Exemple|par l'admin)\)/g, "")
      .replace(/\bExemple, Entreprise B ou autre projet \?/g, "l'entreprise ou un autre usage ?")
      .replace(/\(Entreprise B \?\) /g, "")
      .replace(/\bpersonnel \/ Entreprise B\b/g, "personnel / autre usage")
      .replace(/\bau nom de l'admin\b/g, "au nom du propriétaire")
      .replace(/\bde Exemple\b/g, "de l'entreprise")
      .replace(/\bExemple\b/g, "l'entreprise")
      .replace(/\bAdmin\b/g, "le propriétaire");
  return { ...s, groupe: neutre(s.groupe), raison: neutre(s.raison) };
}

function suggererBrut(t: { description: string; montant: number; categorie: string | null; contrepartie: string | null }, carte: boolean, carteDeAdmin: boolean): Suggestion {
  const texte = sansAccentsMaj(t.contrepartie || t.description);
  const complet = sansAccentsMaj(t.description);
  const cat = t.categorie ?? "AUTRE";

  if (carte && !carteDeAdmin && cat === "PAIEMENT_CARTE") {
    return { nature: "A_VOIR", sure: false, compte: null, taxe: "AUCUNE", groupe: "Paiements de la carte de Exemple", raison: "payé depuis le compte de Exemple : déjà inscrit côté compte chèque" };
  }
  if (carte && carteDeAdmin && ["PAIEMENT_CARTE", "INTERETS", "RETRAIT"].includes(cat)) {
    const groupe = cat === "PAIEMENT_CARTE" ? "Paiements de la carte (par l'admin)" : cat === "INTERETS" ? "Intérêts et remises de la carte" : "Avances de fonds (guichet)";
    return { nature: "PERSONNEL", sure: true, compte: null, taxe: "AUCUNE", groupe, raison: "carte au nom de l'admin : seuls les achats de Exemple entrent au grand livre" };
  }
  if (HORS_MARCHAND.has(cat)) {
    return { nature: "A_VOIR", sure: false, compte: null, taxe: "AUCUNE", groupe: `${cat} · ${cleMarchand(t.contrepartie || t.description)}`, raison: "virement, dépôt ou paie : à relier à une facture, une paie ou l'actionnaire" };
  }
  for (const r of REGLES) {
    if (r.motif.test(texte) || r.motif.test(complet)) {
      // Une entrée d'argent chez un marchand (remboursement) n'est jamais appliquée d'office.
      const sure = (r.sure ?? false) && (t.montant < 0 || r.nature === "PERSONNEL");
      return { nature: r.nature, sure, compte: r.compte ?? null, taxe: r.taxe ?? "QC", groupe: r.groupe, raison: r.raison };
    }
  }
  if (carte && PAYS_ETRANGERS.test(complet)) {
    return { nature: "PERSONNEL", sure: true, compte: null, taxe: "AUCUNE", groupe: "Achats à l'étranger", raison: "achat fait en voyage" };
  }
  return { nature: "A_VOIR", sure: false, compte: null, taxe: "QC", groupe: cleMarchand(t.contrepartie || t.description), raison: "marchand inconnu" };
}
