/**
 * Soumission IA — structure le contenu d'une soumission de l'entreprise
 * à partir d'un extrait Excel collé (ou d'un texte libre), selon les
 * conventions établies de l'admin (guide « Création de soumissions »).
 * Les TOTAUX sont vérifiés en code (pas par l'IA).
 */

import { TPS_RATE, TVQ_RATE, FACTEUR_TTC } from "@/lib/taxes";
import { garantieDuBrouillon, libelleDureeGarantie, type GarantieSoumission } from "@/lib/soumission-garantie";
import { phraseVersements, versementsDe } from "@/lib/soumission-versements";
import { getAnalystLlm, extractJson } from "@/lib/llm";
import type { ForfaitSoumission } from "@/lib/soumission-choix";
import type { Identite } from "@/lib/organisation/identite";
import { getIdentite } from "@/lib/organisation/parametres";
import { consigneTon } from "@/lib/marque/marque";
import { telephoneSoumission } from "@/lib/soumission-identite";

export interface SoumissionOption {
  numero: number;
  titre: string;
  description: string;
  etapes: string[];
  /** Déroulement des travaux, phase par phase (tiré de l'estimation) : « Pose du pavé » · « Jours 2 à 4 ». */
  deroulement?: { phase: string; quand: string }[];
  /** Matériaux utilisés (noms seulement — jamais de quantité ni de coût). */
  materiaux?: string[];
  ht: number;
  tps: number;
  tvq: number;
  ttc: number;
  /** Plan 24 : rôle à la signature — BASE (toujours incluse), CHOIX (une seule par `groupe`), AJOUT (au choix). Absent = déduit. */
  role?: "BASE" | "CHOIX" | "AJOUT" | null;
  /** Plan 24 : groupe des options exclusives (role CHOIX), ex. « disposition ». */
  groupe?: string | null;
  /** Plan 24 : numéros d'options dont au moins une doit être retenue (role AJOUT). */
  requiert?: number[] | null;
  /** Plan 24 : pré-cochée sur la page de signature. */
  parDefaut?: boolean | null;
}

export interface SoumissionDraft {
  /**
   * Rendus IA joints par l'estimateur (Estimate.renduIds) : clé de stockage du fichier + légende (pièce).
   * Page « Votre projet en images » du PDF et du Word, avec la mention « image d'inspiration IA ».
   */
  rendus?: { cle: string; legende: string }[];
  /**
   * Soumission illustrée (G3) : section « Votre conception » (vues 3D, image réaliste, récapitulatif des choix) quand la
   * soumission est liée à un configurateur 3D (lib/configurateur-3d/conception-soumission.ts). Absente = rien d'ajouté.
   */
  conception?: import("@/lib/configurateur-3d/conception-soumission").ConceptionSoumission | null;
  /** La conception a été écartée à la génération (`conception: false`) : les régénérations la gardent écartée. */
  sansConception?: boolean;
  /**
   * Plan 25 : contenu du PDF détaillé (format « détaillé ») : couverture, pages par option, parents des ajouts, rabais
   * « si on fait tout ». Copie de l'estimation (Estimate.contenuPdf + EstimateOption.contenuPdf) ou saisi directement
   * (soumission sans estimation). Voir lib/soumissions/contenu-pdf.ts.
   */
  contenu?: import("@/lib/soumissions/contenu-pdf").ContenuPdf | null;
  /**
   * Plan 25 phase 3 : gabarit du PDF. « detaille » = format détaillé (défaut de la rénovation intérieure depuis le
   * 2026-12-10) ; « simple » = gabarit d'avant (terrassement). Absent (brouillons d'avant) : détaillé seulement s'il y a
   * du contenu détaillé.
   */
  format?: "detaille" | "simple" | null;
  /** « Vos choix de matériaux » (planches de matériaux de l'estimation) : un groupe par pièce, en mots seulement. */
  choixMateriaux?: { titre: string; lignes: { libelle: string; description: string }[] }[];
  client: {
    nom: string;
    adresse: string | null;
    telephone: string | null;
    courriel: string | null;
  };
  projet: string; // résumé court
  validite: string; // « 30 jours » ou date précise
  structure: "SIMPLE" | "A_LA_CARTE" | "EXCLUSIVES" | "DEPENDANCES" | "RABAIS" | "HORAIRE";
  reglesCombinaison: string | null; // texte de l'encadré ⚠️ si applicable
  /** Ancien choix (true = 24 mois) ; `garantie`, si présente, a priorité. */
  garantie2ans: boolean;
  /** Garantie imprimée : durée en mois et texte libre facultatif (lib/soumission-garantie.ts). */
  garantie?: GarantieSoumission | null;
  signatureOperatrice: boolean;
  acomptePct: number; // 20 par défaut (= 1er versement de `versements`)
  /**
   * Modalités de paiement en % (2 à 4 versements, total 100 : [20, 80], [30, 30, 40]…), choisies dans le constructeur.
   * Absent : [acomptePct, 100 − acomptePct]. Voir lib/soumission-versements.ts.
   */
  versements?: number[] | null;
  /** Numéro de l'option mise en avant « Notre recommandation » (options au choix) ; absent : celle du milieu sur 3. */
  recommandee?: number | null;
  options: SoumissionOption[];
  inclusions: string[];
  exclusions: string[];
  /** Hypothèses visibles par le client (saisies à la main, jamais tirées des avertissements). */
  hypotheses?: string[];
  /** Échéancier saisi à la main (une ligne par période) — affiché au client seulement s'il est rempli. */
  echeancier?: string[];
  /** Début probable des travaux, texte libre (vide → « À convenir à la signature »). */
  debutProbable?: string | null;
  /**
   * Forfait : prix avant taxes pour plusieurs options faites ensemble (lib/soumission-choix.ts).
   * À la signature, le client choisit le forfait OU une option seule.
   */
  forfait?: ForfaitSoumission | null;
  notes: string[]; // encadrés 💡
  avertissements: string[]; // ⚠️ écarts de totaux, champs manquants…
  totaux: { ht: number; tps: number; tvq: number; ttc: number; acompte: number; solde: number };
}

/**
 * Consigne système (PURE) : l'identité vient de l'appelant. Exemple : texte d'origine, mot pour mot ; autre organisation :
 * ni les métiers, ni la région, ni la « terminologie Exemple », ni l'admin.
 */
export const systemeSoumission = (identite: Identite) => identite.marque.operatrice
  ? systemeSoumissionAvec(INTRO_OPERATRICE(identite), ETAPES_OPERATRICE, "L'admin")
  : systemeSoumissionAvec(
      `${identite.nom}${(() => { const r = [identite.raisonSociale !== identite.nom ? identite.raisonSociale : null, identite.rbq].filter(Boolean).join(", "); return r ? ` (${r})` : ""; })()}${identite.ville ? `, région de ${identite.ville}` : ""}. Ne refuse jamais un type de travaux : structure toujours ce que l'utilisateur
fournit. L'utilisateur te fournit un extrait de sa grille (infos client,
descriptions d'options, prix) et parfois des directives.`,
      `  détaillées avec la terminologie juste du métier concerné (préparation, travaux dans l'ordre où ils se font,
  matériaux nommés sans quantité ni coût, nettoyage complet à la fin).`,
      "l'utilisateur",
    );

const INTRO_OPERATRICE = (identite: Identite) => `${identite.nom}
(${[identite.raisonSociale, identite.rbq].filter(Boolean).join(", ")} — pavé, aménagement paysager, drainage,
excavation ET rénovation intérieure : cuisine, salle de bain, finition — région de
Québec/Lévis). Ne refuse jamais un type de travaux : structure toujours ce que l'admin
fournit. L'admin te fournit un extrait de sa grille Excel (infos client,
descriptions d'options, prix) et parfois des directives.`;

const ETAPES_OPERATRICE = `  détaillées avec la terminologie Exemple : excavation (profondeur), débarras des matériaux,
  membrane géotextile, fondation en pierre 0 ¾ ou 1½ compactée à la plaque vibrante,
  poussière de pierre / sable de pose pour lit de pose nivelé avec précision, pose du pavé
  (joints serrés et alignements vérifiés), pavé edge (bordure de retenue), sable polymère
  Techniseal entre tous les joints, nettoyage complet du site à la fin.
  Rénovation intérieure : terminologie du métier à la place (protection des lieux,
  démolition et disposition, préparation des surfaces, membrane d'étanchéité, installation
  des armoires/comptoirs/céramique/appareils, plomberie et électricité par sous-traitants
  licenciés, joints et finition, nettoyage complet) — jamais d'étapes de pavé.`;

const systemeSoumissionAvec = (intro: string, etapes: string, qui: string) => `Tu prépares le CONTENU d'une soumission pour ${intro}

Ton travail : structurer la soumission en JSON. Conventions SACRÉES :
- Ton professionnel, fier, transparent, rassurant (français canadien).
- Chaque option : un titre court, une description d'une phrase, puis des ÉTAPES en puces
${etapes}
- Grosses soumissions (>15 000 $) : étapes très détaillées. Petites (<3 000 $) : l'essentiel.
- Structures possibles : SIMPLE (1 option) ; A_LA_CARTE (le client prend une, plusieurs ou
  toutes) ; EXCLUSIVES (UNE seule option — encadré ⚠️) ; DEPENDANCES (option X requiert
  option Y — encadré ⚠️ avec les règles) ; RABAIS (rabais si tout est pris) ; HORAIRE
  (taux horaire + matériaux au coûtant).
- FORFAIT : si ${qui} donne un prix pour plusieurs options faites ENSEMBLE (forfait, « les deux
  projets », rabais si tout est pris), remplis "forfait" : {"titre": "Les deux projets",
  "options": [1, 2], "ht": <prix avant taxes du forfait>} et mets structure = "RABAIS".
  Le client choisira alors le forfait OU une option seule. Sinon "forfait": null.
- Prix : REPRENDS les montants de ${qui} TELS QUELS par option (ht/tps/tvq/ttc). N'invente
  jamais un prix. Si un montant manque, mets 0 et ajoute un avertissement.
- Inclusions génériques par défaut : main-d'œuvre, équipement et machinerie, matériaux
  (sauf mention contraire), transport et livraison, nettoyage du site.
- garantie2ans = false SAUF si demandé. signatureOperatrice = true SAUF si demandé autrement.
- acomptePct = 20 (80 % à la fin) sauf gros projet où ${qui} précise autre chose.

Réponds UNIQUEMENT en JSON valide :
{
 "client": {"nom": "...", "adresse": "... ou null", "telephone": "... ou null", "courriel": "... ou null"},
 "projet": "<résumé court, ex. 'Réfection de l'entrée en pavé uni'>",
 "validite": "30 jours",
 "structure": "SIMPLE|A_LA_CARTE|EXCLUSIVES|DEPENDANCES|RABAIS|HORAIRE",
 "reglesCombinaison": "<texte ou null>",
 "garantie2ans": false,
 "signatureOperatrice": true,
 "acomptePct": 20,
 "forfait": null,
 "options": [{"numero":1,"titre":"...","description":"...","etapes":["..."],"ht":0,"tps":0,"tvq":0,"ttc":0}],
 "inclusions": ["..."],
 "exclusions": [],
 "notes": [],
 "avertissements": []
}`;

/** Forfait proposé par l'IA → forme stricte (vérifié ensuite par erreurForfait à la génération). */
function lireForfait(v: unknown): ForfaitSoumission | null {
  if (!v || typeof v !== "object") return null;
  const f = v as Record<string, unknown>;
  const options = Array.isArray(f.options) ? f.options.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
  const ht = num(f.ht);
  if (options.length < 2 || !(ht > 0)) return null;
  return { titre: String(f.titre ?? "Forfait").slice(0, 80), options, ht, texte: null };
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const num = (v: unknown): number => {
  if (typeof v === "number" && isFinite(v)) return r2(v);
  if (typeof v === "string") {
    const n = Number(v.replace(/[^\d.,-]/g, "").replace(/\s/g, "").replace(",", "."));
    return isFinite(n) ? r2(n) : 0;
  }
  return 0;
};

/**
 * Structure la soumission via l'IA puis VÉRIFIE les chiffres en code :
 * taxes recalculées par option si absentes, somme des options vs total fourni
 * (les grilles de l'admin oublient parfois une option → ⚠️).
 */
export async function buildSoumissionDraft(input: string, directives?: string): Promise<SoumissionDraft> {
  const id = await getIdentite();
  const qui = id.marque.operatrice ? "L'admin" : "l'utilisateur";
  const raw = await getAnalystLlm().complete({
    system: systemeSoumission(id) + consigneTon(id.marque),
    messages: [
      {
        role: "user",
        content:
          `Données fournies par ${qui} :\n---\n${input.slice(0, 12000)}\n---` +
          (directives?.trim() ? `\n\nDirectives particulières de ${qui} : ${directives.trim()}` : ""),
      },
    ],
    json: true,
    temperature: 0.2,
    maxTokens: 10000,
  });

  const parsed = extractJson<Record<string, unknown>>(raw);
  if (!parsed) throw new Error("L'IA n'a pas retourné de JSON valide.");

  const optionsRaw = Array.isArray(parsed.options) ? parsed.options : [];
  if (optionsRaw.length === 0) throw new Error("Aucune option détectée — vérifie les données collées.");

  const avertissements: string[] = Array.isArray(parsed.avertissements)
    ? parsed.avertissements.filter((a): a is string => typeof a === "string")
    : [];

  const options: SoumissionOption[] = optionsRaw.map((o, i) => {
    const r = o as Record<string, unknown>;
    let ht = num(r.ht);
    let tps = num(r.tps);
    let tvq = num(r.tvq);
    let ttc = num(r.ttc);
    // Compléter les trous de façon déterministe
    if (ht > 0 && tps === 0 && tvq === 0 && (ttc === 0 || Math.abs(ttc - ht) < 0.02)) {
      tps = r2(ht * TPS_RATE);
      tvq = r2(ht * TVQ_RATE);
      ttc = r2(ht + tps + tvq);
    } else if (ht === 0 && ttc > 0) {
      ht = r2(ttc / FACTEUR_TTC);
      tps = r2(ht * TPS_RATE);
      tvq = r2(ttc - ht - tps);
    } else if (ttc === 0 && ht > 0) {
      ttc = r2(ht + tps + tvq);
    }
    // Cohérence interne de l'option
    if (ht > 0 && Math.abs(ht + tps + tvq - ttc) > 0.05) {
      avertissements.push(
        `Option ${i + 1} : HT ${ht.toFixed(2)} + taxes ≠ TTC ${ttc.toFixed(2)} — TTC recalculé.`,
      );
      ttc = r2(ht + tps + tvq);
    }
    return {
      numero: typeof r.numero === "number" ? r.numero : i + 1,
      titre: String(r.titre ?? `Option ${i + 1}`).slice(0, 120),
      description: String(r.description ?? "").slice(0, 2000),
      etapes: Array.isArray(r.etapes) ? r.etapes.map(String).slice(0, 15) : [],
      ht, tps, tvq, ttc,
    };
  });

  // Vérification du grand total (erreur Excel fréquente : option oubliée dans le total)
  const ht = r2(options.reduce((s, o) => s + o.ht, 0));
  const tps = r2(options.reduce((s, o) => s + o.tps, 0));
  const tvq = r2(options.reduce((s, o) => s + o.tvq, 0));
  const ttc = r2(options.reduce((s, o) => s + o.ttc, 0));
  const totalFourniMatch = /total\s*\$?\s*([\d\s,.]+)/i.exec(input);
  if (totalFourniMatch) {
    const totalFourni = num(totalFourniMatch[1]);
    if (totalFourni > 0 && Math.abs(totalFourni - ht) > 1 && Math.abs(totalFourni - ttc) > 1) {
      avertissements.push(
        `⚠️ Le total de la grille Excel (${totalFourni.toFixed(2)} $) ne correspond pas à la somme des options (HT ${ht.toFixed(2)} $ / TTC ${ttc.toFixed(2)} $) — une option est peut-être oubliée dans le total Excel. Les VRAIES sommes sont utilisées.`,
      );
    }
  }

  const acomptePct = typeof parsed.acomptePct === "number" && parsed.acomptePct > 0 && parsed.acomptePct < 100
    ? parsed.acomptePct
    : 20;
  const acompte = r2(ttc * (acomptePct / 100));
  const solde = r2(ttc - acompte);

  const client = (parsed.client ?? {}) as Record<string, unknown>;
  const strStructure = String(parsed.structure ?? "");
  const structures = ["SIMPLE", "A_LA_CARTE", "EXCLUSIVES", "DEPENDANCES", "RABAIS", "HORAIRE"] as const;
  const structure = (structures as readonly string[]).includes(strStructure)
    ? (strStructure as SoumissionDraft["structure"])
    : options.length === 1 ? "SIMPLE" : "A_LA_CARTE";

  const strList = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 12) : [];

  if (!client.nom) avertissements.push("Nom du client manquant — à compléter avant l'envoi.");

  return {
    client: {
      nom: String(client.nom ?? "").slice(0, 120),
      adresse: client.adresse ? String(client.adresse).slice(0, 200) : null,
      telephone: client.telephone ? String(client.telephone).slice(0, 30) : null,
      courriel: client.courriel ? String(client.courriel).slice(0, 120) : null,
    },
    projet: String(parsed.projet ?? "Travaux extérieurs").slice(0, 200),
    validite: String(parsed.validite ?? "30 jours").slice(0, 60),
    structure,
    reglesCombinaison: parsed.reglesCombinaison ? String(parsed.reglesCombinaison).slice(0, 600) : null,
    garantie2ans: parsed.garantie2ans === true,
    signatureOperatrice: parsed.signatureOperatrice !== false,
    acomptePct,
    options,
    inclusions: strList(parsed.inclusions).length
      ? strList(parsed.inclusions)
      : ["Main-d'œuvre", "Équipement et machinerie", "Matériaux", "Transport et livraison", "Nettoyage complet du site"],
    exclusions: strList(parsed.exclusions),
    notes: strList(parsed.notes),
    forfait: lireForfait(parsed.forfait),
    avertissements,
    totaux: { ht, tps, tvq, ttc, acompte, solde },
  };
}

/**
 * Courriel d'accompagnement (généré en code — modèle standard Exemple).
 * Convention : JAMAIS de prix dans le courriel — « tous les détails (étapes,
 * prix et taxes) sont dans la soumission ». `lienSignature` : lien public de
 * consultation + signature en ligne (ajouté quand le devis est créé).
 */
export function buildCourriel(identite: Identite, d: SoumissionDraft, lienSignature?: string): string {
  const prenom = d.client.nom.split(" ")[0] || "";
  const exclusif = d.structure === "EXCLUSIVES";
  const nOpts = d.options.length;
  const lignesOptions = d.options
    .map((o) => `- **Option ${o.numero}** — ${o.titre}`)
    .join("\n");
  return `**À :** ${d.client.courriel ?? "_____________________________________"}
**Objet :** Soumission ${identite.nom} – ${d.projet}

---

Bonjour ${prenom},

Merci pour votre temps. ${lienSignature ? "Votre soumission est prête" : "Vous trouverez ci-joint la soumission"}${nOpts > 1 ? `${lienSignature ? "," : ""} préparée en ${nOpts} options${exclusif ? "" : " à la carte"}` : ""} :

${lignesOptions}

${exclusif
  ? `Vous retenez UNE seule des ${nOpts} options — chacune est un scénario complet.`
  : nOpts > 1
    ? `Vous pouvez retenir une, plusieurs ou les ${nOpts} options.`
    : ""} Tous les détails (étapes, prix et taxes) sont dans la soumission. Paiement : ${phraseVersements(versementsDe(d))}.${garantieDuBrouillon(d) ? `\n\nLes travaux sont couverts par notre garantie de ${libelleDureeGarantie(garantieDuBrouillon(d)!.dureeMois)}.` : ""}

${lienSignature
  ? `Pour la consulter et la signer${nOpts > 1 ? " (vous cochez vos options directement en ligne)" : ""}, c'est ici :\n${lienSignature}\n\nN'hésitez pas si vous avez des questions !`
  : `Pour confirmer, il suffit de ${nOpts > 1 ? "cocher vos choix, " : ""}signer et me retourner la soumission. N'hésitez pas si vous avez des questions !`}

Cordialement,

${identite.signature}
${telephoneSoumission(identite)}${d.client.courriel ? "" : "\n\n_(Peut être envoyé par texto, Messenger ou imprimé.)_"}`;
}
