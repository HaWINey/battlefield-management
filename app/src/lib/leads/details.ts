/**
 * Demande d'un lead, STRUCTURÉE (L'admin, 2026-11-20 : « c'est juste le texte brut de Meta ou du site, ça devrait être
 * clair : leur budget, quand ils le veulent, la description… »).
 *
 * Module PUR (aucun import d'application : utilisable par le script de rattrapage, les pages et les tests).
 *  - extraireDeterministe() : lecture par SOURCE des champs dont les clés sont connues (formulaire du site,
 *    guides, visualiseur, Meta Lead Ads, SoumissionRénovation / scan, agent de messagerie). Aucune IA.
 *  - nettoyerDetailsIa() : filtre la réponse de l'IA (texte libre : courriels, textos, saisies) ; un champ
 *    absent du texte d'origine reste absent (montants et nombres vérifiés contre le texte).
 *  - completerDepuisQualification() : à l'affichage, complète les trous avec ce que l'assistante a appris
 *    depuis en conversation (qualificationData).
 * Rangé dans Lead.details (JSON) ; Lead.description (texte d'origine) n'est JAMAIS modifié.
 */

export const VERSION_DETAILS = 1;

export type MethodeDetails = "formulaire" | "ia" | "texte";

export interface QuestionReponse {
  question: string;
  reponse: string;
}

export interface LeadDetails {
  version: number;
  /** formulaire = clés connues ; ia = texte libre lu par l'IA ; texte = texte court repris tel quel. */
  methode: MethodeDetails;
  /** Clé technique de la provenance (site, guide, visualiseur, meta, soumission_renovation, messagerie, courriel, texto, saisie). */
  origine: string;
  typeTravaux?: string;
  /** Description du projet, résumée et propre. */
  resume?: string;
  budget?: string;
  echeance?: string;
  etape?: string;
  intention?: string;
  proprietaire?: string;
  typePropriete?: string;
  adresse?: string;
  ville?: string;
  codePostal?: string;
  contactPrefere?: string;
  disponibilites?: string;
  /** Autres réponses du formulaire (questions non reconnues), dans l'ordre. */
  reponses?: QuestionReponse[];
  /** Provenance lisible (ex. « Publicité Facebook (formulaire Meta) »). */
  provenance?: string;
  campagne?: string;
  publicite?: string;
  coutLead?: number;
  reference?: string;
  /** Réponse « is_qualified » d'un formulaire Meta à logique conditionnelle. */
  qualifieFormulaire?: boolean;
  horsZone?: boolean;
  /** L'IA juge que ce n'est pas une demande de travaux (sollicitation commerciale, pourriel). */
  sollicitation?: boolean;
  liens?: { libelle: string; url: string }[];
  /** Empreinte du texte d'origine lu (rattrapage idempotent, détection d'une description modifiée). */
  empreinte: string;
  genereLe: string;
}

export interface EntreeDetails {
  source?: string | null;
  description?: string | null;
  qualificationData?: unknown;
  city?: string | null;
  address?: string | null;
  postalCode?: string | null;
}

export interface ResultatDeterministe {
  details: LeadDetails | null;
  /** Vrai : du texte libre mérite une lecture par l'IA (les champs déjà trouvés sont gardés). */
  iaUtile: boolean;
}

type Q = Record<string, unknown>;

const MAX_CHAMP = 200;
const MAX_RESUME = 600;

// ─────────────────────────── Outils ───────────────────────────

/** Empreinte courte et stable (FNV-1a 32 bits, hexadécimal) — pas de crypto : sert à comparer, pas à protéger. */
export function empreinteTexte(t: string | null | undefined): string {
  let h = 0x811c9dc5;
  for (const c of (t ?? "").trim()) {
    h ^= c.codePointAt(0)!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

function str(v: unknown, max = MAX_CHAMP): string | undefined {
  if (typeof v !== "string" && typeof v !== "number") return undefined;
  const t = String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]/g, "").trim();
  if (!t || /^(null|undefined|n\/a|non précisé|non precise|aucun|-)$/i.test(t)) return undefined;
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

/** Texte multiligne (résumé) : espaces normalisés, lignes vides multiples réduites. */
function texteLong(v: unknown, max = MAX_RESUME): string | undefined {
  if (typeof v !== "string") return undefined;
  const t = v.replace(/\r/g, "").replace(/[ \t ]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  if (!t) return undefined;
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

/** « moins_de_20_000_$ » → « Moins de 20 000 $ » ; « j'explore_pour_l'instant » → « J'explore pour l'instant ». */
export function humaniser(v: string): string {
  const t = v.replace(/_/g, " ").replace(/\s+/g, " ").trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
}

function compacter(d: LeadDetails): LeadDetails {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(d)) {
    if (v === undefined || v === null || v === "") continue;
    if (Array.isArray(v) && v.length === 0) continue;
    out[k] = v;
  }
  return out as unknown as LeadDetails;
}

function base(origine: string, methode: MethodeDetails, texteSource: string | null | undefined, maintenant: Date): LeadDetails {
  return { version: VERSION_DETAILS, methode, origine, empreinte: empreinteTexte(texteSource), genereLe: maintenant.toISOString() };
}

const qd = (v: unknown): Q => (v && typeof v === "object" && !Array.isArray(v) ? (v as Q) : {});

// ─────────────────────────── Formulaire du site ───────────────────────────

/** Clés « Libellé : valeur » du formulaire du site (premier-message.ts) ; « Détails » prend tout le reste du message. */
export function lireFormulaireSite(message: string | null | undefined): Map<string, string> | null {
  if (!message || !/^Services\s*:/m.test(message)) return null;
  const champs = new Map<string, string>();
  const lignes = message.replace(/\r/g, "").split("\n");
  for (let i = 0; i < lignes.length; i++) {
    const m = lignes[i].match(/^([^:\n]{1,40}?)\s*:\s*(.*)$/);
    if (!m) continue;
    const cle = m[1].trim().toLowerCase();
    if (cle === "détails" || cle === "details") {
      // Le visiteur peut écrire sur plusieurs lignes : tout jusqu'au prochain libellé connu (photo, rendu).
      const reste: string[] = [m[2]];
      for (let j = i + 1; j < lignes.length; j++) {
        if (/^(Photo avant|Rendu IA)\s*:/i.test(lignes[j])) break;
        reste.push(lignes[j]);
        i = j;
      }
      const v = reste.join("\n").trim();
      if (v) champs.set("détails", v);
      continue;
    }
    const v = m[2].trim();
    if (v && v !== "Non précisé") champs.set(cle, v);
  }
  return champs;
}

const URL_RE = /https?:\/\/\S+/;

function detailsSite(e: EntreeDetails, q: Q, maintenant: Date): LeadDetails | null {
  const c = lireFormulaireSite(e.description);
  if (!c) return null;
  const visualiseur = q.origine === "visualiseur-ia" || /visualiseur ia/i.test(c.get("détails") ?? "");
  const liens: { libelle: string; url: string }[] = [];
  for (const [cle, libelle] of [["photo avant", "Photo avant"], ["rendu ia", "Rendu IA"]] as const) {
    const u = c.get(cle)?.match(URL_RE)?.[0];
    if (u) liens.push({ libelle, url: u });
  }
  const services = (c.get("services") ?? "").split("+").map((s) => s.trim()).filter(Boolean);
  return compacter({
    ...base(visualiseur ? "visualiseur" : "site", "formulaire", e.description, maintenant),
    typeTravaux: str(services.join(" + ")),
    resume: texteLong(c.get("détails")),
    budget: str(c.get("budget")),
    echeance: str(c.get("début souhaité")),
    etape: str(c.get("étape")),
    intention: str(c.get("intention")),
    proprietaire: str(c.get("propriétaire")),
    typePropriete: str(c.get("propriété")),
    ville: str(c.get("ville")) ?? str(e.city),
    codePostal: str(e.postalCode),
    provenance: visualiseur ? "Visualiseur IA du site" : "Formulaire du site web",
    liens,
  });
}

/** Ancien formulaire du site (avant 2026-10-31) : « Ville : X — Budget : Y — texte libre ». */
function detailsAncienSite(e: EntreeDetails, maintenant: Date): LeadDetails | null {
  const m = (e.description ?? "").match(/^Ville\s*:\s*([^\n—]+?)\s+—\s+(?:Budget\s*:\s*([^\n—]+?)(?:\s+—\s+|$))?([\s\S]*)$/);
  if (!m) return null;
  const ville = str(m[1]);
  return compacter({
    ...base("site", "formulaire", e.description, maintenant),
    ville: ville && !/^(tbd|à venir|\?)$/i.test(ville) ? ville : str(e.city),
    budget: str(m[2]),
    resume: texteLong(m[3]),
    codePostal: str(e.postalCode),
    provenance: "Formulaire du site web",
  });
}

// ─────────────────────────── Guides gratuits du site ───────────────────────────

function detailsGuide(e: EntreeDetails, q: Q, maintenant: Date): LeadDetails | null {
  if (q.origine !== "guide-site") return null;
  const guide = str(q.type_projet)?.replace(/^Guide\s+/i, "");
  return compacter({
    ...base("guide", "formulaire", e.description, maintenant),
    typeTravaux: guide,
    resume: guide ? `A demandé le guide gratuit « ${guide} ».` : "A demandé un guide gratuit.",
    echeance: str(q.echeancier),
    codePostal: str(q.code_postal) ?? str(e.postalCode),
    ville: str(e.city),
    provenance: str(q.source_detail) ?? "Guide gratuit du site",
    horsZone: q.hors_zone === true ? true : undefined,
  });
}

// ─────────────────────────── Meta Lead Ads ───────────────────────────

type CibleMeta = "qualifie" | "budget" | "echeance" | "disponibilites" | "contactPrefere" | "proprietaire" | "adresse" | "ville" | "resume" | "typeTravaux";

/** Question personnalisée d'un formulaire Meta → champ. L'ordre compte (« quand voulez-vous commencer votre projet » = échéance). */
const QUESTIONS_META: [RegExp, CibleMeta][] = [
  [/qualified|qualifi/i, "qualifie"],
  [/budget|prix|montant|invest|co[uû]t/i, "budget"],
  [/quand|commenc|d[ée]lai|[ée]ch[ée]anc|date|when|start|timeline|d[ée]but/i, "echeance"],
  [/disponib|moment|heure|availab/i, "disponibilites"],
  [/joindre|rejoindre|contacter|moyen de contact|pr[ée]f[ée]r/i, "contactPrefere"],
  [/propri[ée]taire|owner|locataire/i, "proprietaire"],
  [/adresse|address/i, "adresse"],
  [/ville|city|secteur|r[ée]gion|municipalit/i, "ville"],
  [/d[ée]tail|d[ée]cri|message|comment|pr[ée]cis|parlez/i, "resume"],
  [/pi[eè]ce|projet|project|type|service|travaux|transformer|r[ée]nov/i, "typeTravaux"],
];

function plateformeMeta(p: unknown): string {
  const v = typeof p === "string" ? p.toLowerCase() : "";
  if (v === "ig" || v.includes("instagram")) return "Publicité Instagram (formulaire Meta)";
  if (v === "fb" || v.includes("facebook")) return "Publicité Facebook (formulaire Meta)";
  return "Publicité Meta (formulaire instantané)";
}

function detailsMeta(e: EntreeDetails, q: Q, maintenant: Date): LeadDetails | null {
  if (typeof q.meta_leadgen_id !== "string" && !q.meta_reponses) return null;
  const reponses = qd(q.meta_reponses);
  const d: LeadDetails = { ...base("meta", "formulaire", e.description, maintenant), reponses: [] };
  for (const [cle, brut] of Object.entries(reponses)) {
    const valeur = str(brut);
    if (!valeur) continue;
    const question = humaniser(cle);
    const cible = QUESTIONS_META.find(([re]) => re.test(cle))?.[1];
    const lisible = humaniser(valeur);
    if (cible === "qualifie") {
      d.qualifieFormulaire = /^(true|oui|yes|1)$/i.test(valeur);
      continue;
    }
    if (cible && d[cible] === undefined) {
      if (cible === "resume") d.resume = texteLong(valeur);
      else d[cible] = str(lisible);
      continue;
    }
    d.reponses!.push({ question, reponse: lisible });
  }
  d.ville ??= str(q.ville) ?? str(e.city);
  d.codePostal = str(q.code_postal) ?? str(e.postalCode);
  d.provenance = plateformeMeta(q.meta_platform);
  d.campagne = str(q.meta_campaign_name);
  d.publicite = str(q.meta_ad_name);
  // Lead Meta sans questions personnalisées : on garde au moins le type de projet du formulaire.
  d.typeTravaux ??= str(q.type_projet);
  return compacter(d);
}

// ─────────────────────────── SoumissionRénovation / Scanner ───────────────────────────

function detailsScan(e: EntreeDetails, q: Q, maintenant: Date): LeadDetails | null {
  if (q.origine !== "import_soumission_renovation" && q.origine !== "scan_ia") return null;
  const sr = q.origine === "import_soumission_renovation" || /soumission\s*r[ée]novation/i.test(String(q.plateforme ?? ""));
  const autres = Array.isArray(q.autres)
    ? (q.autres as unknown[]).map((a) => qd(a)).map((a) => ({ question: str(a.label) ?? "", reponse: str(a.valeur, 400) ?? "" })).filter((a) => a.question && a.reponse)
    : [];
  const contact = autres.find((a) => /contact|joindre|t[ée]l[ée]phone/i.test(a.question) && /courriel|t[ée]l|texto|pas/i.test(a.reponse));
  const cout = typeof q.cout_lead === "number" && q.cout_lead > 0 ? q.cout_lead : undefined;
  const plateforme = str(q.plateforme);
  return compacter({
    ...base(sr ? "soumission_renovation" : "scan", "formulaire", e.description, maintenant),
    typeTravaux: str(q.type_projet),
    resume: texteLong(q.details),
    budget: str(q.budget_approximatif),
    echeance: str(q.echeancier),
    typePropriete: str(q.type_propriete),
    proprietaire: str(q.statut_client),
    disponibilites: str(q.disponibilite),
    contactPrefere: contact?.reponse,
    adresse: str(e.address),
    ville: str(e.city),
    codePostal: str(e.postalCode),
    provenance: sr ? "SoumissionRénovation (lead acheté)" : plateforme ? `${plateforme} (scan)` : "Demande scannée",
    reference: str(q.reference_externe),
    coutLead: cout,
    reponses: autres.filter((a) => a !== contact),
  });
}

// ─────────────────────────── Agent de messagerie (ChatbotX) ───────────────────────────

function detailsMessagerie(e: EntreeDetails, q: Q, maintenant: Date): LeadDetails | null {
  if (q.origine !== "agent_ia_chatbotx") return null;
  const canal = str(q.canal);
  return compacter({
    ...base("messagerie", "formulaire", e.description, maintenant),
    typeTravaux: str(q.type_projet),
    resume: texteLong(q.message),
    echeance: str(q.echeancier),
    proprietaire: str(q.proprietaire),
    adresse: str(q.adresse) ?? str(e.address),
    ville: str(q.ville) ?? str(e.city),
    provenance: canal ? `Messagerie ${canal} (agent IA)` : "Messagerie (agent IA)",
  });
}

// ─────────────────────────── Texte libre ───────────────────────────

const PROVENANCE_TEXTE: Record<string, [string, string]> = {
  EMAIL: ["courriel", "Courriel direct"],
  TELEPHONE: ["texto", "Texto ou appel"],
  REFERENCE: ["reference", "Référence"],
  RESEAU_SOCIAL: ["messagerie", "Réseaux sociaux"],
  SOUMISSION_RENOVATION: ["soumission_renovation", "SoumissionRénovation"],
  PUBLICITE: ["publicite", "Publicité"],
  WEB: ["site", "Site web"],
};

/** Texte libre débarrassé des préfixes techniques ([via Claude], pied « Courriel direct reçu le … »). */
export function texteLibre(description: string | null | undefined): string {
  return (description ?? "")
    .replace(/^\[via Claude\]\s*/i, "")
    .replace(/\n*Courriel direct reçu le [^\n]*$/i, "")
    .trim();
}

/** Signal de permis (prospection par adresse) : pas une demande, rien à structurer. */
const PAS_UNE_DEMANDE = /^Signal\s*: permis|^Lead de démonstration/i;

function detailsTexte(e: EntreeDetails, q: Q, maintenant: Date): ResultatDeterministe {
  const brut = e.description ?? "";
  const texte = texteLibre(brut);
  if (!texte || PAS_UNE_DEMANDE.test(texte)) return { details: null, iaUtile: false };
  const [origine, provenance] = PROVENANCE_TEXTE[e.source ?? ""] ?? ["saisie", undefined];
  const court = texte.length <= 140 && texte.split("\n").filter((l) => l.trim()).length <= 2;
  // Courriel direct : l'IA de détection a déjà donné un type et un résumé ; l'IA de structuration lit le courriel complet.
  const dejaLu = q.origine === "courriel_direct";
  const d = compacter({
    ...base(origine, "texte", brut, maintenant),
    typeTravaux: dejaLu ? str(q.type_projet) : undefined,
    resume: dejaLu ? texteLong(q.details) ?? texteLong(texte) : texteLong(texte.replace(/\n\s*\n/g, "\n")),
    adresse: str(e.address),
    ville: str(e.city),
    codePostal: str(e.postalCode),
    provenance,
  });
  return { details: d, iaUtile: !court };
}

/**
 * Lecture déterministe d'un lead selon sa source. `iaUtile` : du texte libre que l'IA peut structurer
 * (budget, échéance… dits en toutes lettres) ; les formulaires à clés connues n'en ont jamais besoin.
 */
export function extraireDeterministe(e: EntreeDetails, maintenant = new Date()): ResultatDeterministe {
  const q = qd(e.qualificationData);
  const formulaire =
    detailsMeta(e, q, maintenant) ??
    detailsGuide(e, q, maintenant) ??
    detailsSite(e, q, maintenant) ??
    detailsScan(e, q, maintenant) ??
    detailsMessagerie(e, q, maintenant);
  // Formulaire à clés connues : l'IA n'apporte rien.
  if (formulaire) return { details: formulaire, iaUtile: false };
  // Ancien formulaire du site : ville et budget lus, mais le message est libre (type de travaux, sollicitation…).
  const ancien = detailsAncienSite(e, maintenant);
  if (ancien) return { details: ancien, iaUtile: (ancien.resume?.length ?? 0) > 140 };
  return detailsTexte(e, q, maintenant);
}

// ─────────────────────────── Réponse de l'IA ───────────────────────────

export const CHAMPS_IA = [
  "typeTravaux", "resume", "budget", "echeance", "proprietaire", "typePropriete", "adresse", "ville", "contactPrefere", "disponibilites",
] as const;
type ChampIa = (typeof CHAMPS_IA)[number];

const normaliserChiffres = (t: string) => t.replace(/[\s  .,]/g, "");

/**
 * Chaque nombre de la valeur doit figurer dans le texte d'origine (« 25 000 $ » ↔ « 25000$ », « 25 k »
 * accepté s'il y a « 25 » dans le texte). Sinon le champ est jugé inventé et retiré.
 */
export function nombresPresents(valeur: string, source: string): boolean {
  const src = normaliserChiffres(source);
  const nombres = valeur.match(/\d[\d\s  .,]*/g) ?? [];
  return nombres.every((n) => {
    const v = normaliserChiffres(n).replace(/0{3}$/, "");
    return !v || src.includes(normaliserChiffres(n)) || src.includes(v);
  });
}

/**
 * Filtre la réponse JSON de l'IA : seuls les champs connus, des chaînes bornées, aucun nombre absent du texte.
 * Les champs déterministes déjà trouvés (`deja`) gardent la priorité.
 */
export function nettoyerDetailsIa(json: unknown, texteSource: string, deja: LeadDetails | null, maintenant = new Date()): LeadDetails {
  const j = qd(json);
  const d: LeadDetails = {
    ...(deja ?? base("saisie", "ia", texteSource, maintenant)),
    methode: "ia",
    empreinte: deja?.empreinte ?? empreinteTexte(texteSource),
    genereLe: maintenant.toISOString(),
  };
  for (const k of CHAMPS_IA) {
    const v = k === "resume" ? texteLong(j[k], 400) : str(j[k], 160);
    if (!v) continue;
    if (k !== "resume" && !nombresPresents(v, texteSource)) continue;
    // Le résumé de l'IA remplace le texte brut repris ; les autres champs ne remplacent jamais un champ déjà lu.
    if (k === "resume" || (d as unknown as Record<ChampIa, unknown>)[k] === undefined) (d as unknown as Record<ChampIa, string>)[k] = v;
  }
  if (j.sollicitation === true) d.sollicitation = true;
  return compacter(d);
}

// ─────────────────────────── Affichage ───────────────────────────

/** Lit Lead.details tel que rangé en base (JSON) ; null si absent ou d'une version inconnue. */
export function lireDetails(v: unknown): LeadDetails | null {
  const d = qd(v);
  if (typeof d.version !== "number" || d.version > VERSION_DETAILS || typeof d.methode !== "string") return null;
  return d as unknown as LeadDetails;
}

/**
 * Détails à montrer : ceux rangés (sinon calculés à la volée, sans IA, pour les leads pas encore structurés),
 * complétés par ce que l'assistante a appris en conversation (qualificationData) quand un champ manque.
 */
export function detailsPourAffichage(e: EntreeDetails & { details?: unknown }, maintenant = new Date()): LeadDetails | null {
  const range = lireDetails(e.details);
  const d = range ?? extraireDeterministe(e, maintenant).details;
  return d ? completerDepuisQualification(d, e.qualificationData) : null;
}

/** Trous comblés par les champs de conversation (lead-ai.ts : type_projet, echeancier, budget_approximatif…). */
export function completerDepuisQualification(d: LeadDetails, qualificationData: unknown): LeadDetails {
  const q = qd(qualificationData);
  const out = { ...d };
  out.budget ??= str(q.budget_approximatif) && humaniser(str(q.budget_approximatif)!);
  out.echeance ??= str(q.echeancier) && humaniser(str(q.echeancier)!);
  out.typeTravaux ??= str(q.type_projet) && humaniser(str(q.type_projet)!);
  out.proprietaire ??= str(q.proprietaire_terrain);
  out.adresse ??= str(q.adresse);
  return compacter(out);
}

/** Une ligne pour une liste, une carte du tableau ou un outil MCP : « Salle de bain · Moins de 15 000 $ · D'ici 3 mois ». */
export function resumeCompact(d: LeadDetails | null, max = 140): string | null {
  if (!d) return null;
  const parties = [d.typeTravaux, d.budget, d.echeance].filter(Boolean) as string[];
  const ligne = parties.length ? parties.join(" · ") : (d.resume ?? "").replace(/\s+/g, " ");
  const t = ligne.trim();
  if (!t) return null;
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

/** Texte lisible (une ligne par champ) pour une alerte interne, une tâche ou un outil MCP. */
export function detailsEnTexte(d: LeadDetails | null): string | null {
  if (!d) return null;
  const lignes: [string, string | undefined][] = [
    ["Travaux", d.typeTravaux],
    ["Budget", d.budget],
    ["Quand", d.echeance],
    ["Étape", d.etape],
    ["Lieu", [d.adresse, d.ville, d.codePostal].filter(Boolean).join(", ") || undefined],
    ["Propriétaire", [d.proprietaire, d.typePropriete].filter(Boolean).join(" · ") || undefined],
    ["Contact préféré", d.contactPrefere],
    ["Disponibilités", d.disponibilites],
    ["Provenance", d.provenance],
  ];
  const out = lignes.filter(([, v]) => v).map(([l, v]) => `${l} : ${v}`);
  for (const r of d.reponses ?? []) out.push(`${r.question} : ${r.reponse}`);
  if (d.resume) out.push(`Projet : ${d.resume.replace(/\s+/g, " ")}`);
  if (d.sollicitation) out.unshift("⚠️ Probablement une sollicitation, pas une demande de travaux");
  return out.length ? out.join("\n") : null;
}
