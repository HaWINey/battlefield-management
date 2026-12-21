/**
 * Entonnoir marketing de bout en bout (page /marketing-analyse) — LOGIQUE PURE, sans base.
 *
 *   dépense pub → visites du site → demandes (Lead) → soumissions envoyées → contrats signés → valeur signée
 *
 * ATTRIBUTION (honnête, jamais inventée) — une demande reçoit UNE source, dans cet ordre :
 *  1. la visite du site qui l'a créée (SiteVue.leadId → canal de la 1re page de la visite) ;
 *  2. un formulaire Lead Ads Meta (qualificationData.meta_leadgen_id) → « Facebook / Instagram (pub) » ;
 *  3. la source saisie sur le lead (LeadSource) — WEB sans visite reliée = « Site web (canal inconnu) »,
 *     PUBLICITE sans plateforme = « Publicité (plateforme inconnue) » ;
 *  4. sinon « Non attribué ».
 * Exceptions certaines (L2A-35) : un lead ACHETÉ (SOUMISSION_RENOVATION) ou du PORTE-À-PORTE garde toujours sa source,
 * même s'il a une visite reliée ; le visualiseur IA sans visite reliée = « Visualiseur IA ».
 * La dépense pub ne s'impute qu'à sa plateforme (META → pub Facebook/Instagram, GOOGLE → Google Ads) ; les leads achetés
 * coûtent leur prix (qualificationData.cout_lead) et le porte-à-porte ses commissions (lib/marketing/cout-par-lead.ts).
 * Les revenus comptables ne sont PAS ventilés par source (aucun lien fiable écriture → lead).
 */
import type { Canal } from "@/lib/site-stats";

export const PERIODES = [7, 30, 90, 365] as const;
export type Periode = (typeof PERIODES)[number];

export function lirePeriode(v: string | undefined | null): Periode {
  return PERIODES.find((p) => String(p) === v) ?? 30;
}

export const SOURCES = [
  "Google Ads",
  "Facebook / Instagram (pub)",
  "Publicité (plateforme inconnue)",
  "Google (naturel)",
  "Facebook / Instagram (naturel)",
  "Autres moteurs & IA",
  "Courriel / texto",
  "Site web (direct / autre site)",
  "Site web (canal inconnu)",
  "SoumissionRénovation (achetés)",
  "Porte-à-porte",
  "Visualiseur IA",
  "Référence",
  "Téléphone",
  "Réseaux sociaux (déclaré)",
  "Non attribué",
] as const;
export type Source = (typeof SOURCES)[number];

/** Canal d'une visite du site (lib/site-stats) → source de l'entonnoir. */
export function sourceDuCanal(c: Canal | string): Source {
  switch (c) {
    case "Google Ads":
      return "Google Ads";
    case "Facebook / Instagram (pub)":
      return "Facebook / Instagram (pub)";
    case "Google":
      return "Google (naturel)";
    case "Facebook / Instagram":
      return "Facebook / Instagram (naturel)";
    case "Bing / autres moteurs":
    case "IA (ChatGPT, Perplexity…)":
      return "Autres moteurs & IA";
    case "Courriel / texto":
      return "Courriel / texto";
    case "Autre site":
    case "Direct":
      return "Site web (direct / autre site)";
    default:
      return "Non attribué";
  }
}

export function sourceDePlateforme(p: "META" | "GOOGLE" | string): Source {
  return p === "GOOGLE" ? "Google Ads" : p === "META" ? "Facebook / Instagram (pub)" : "Non attribué";
}

export interface OrigineLead {
  /** LeadSource saisi (null = rien). */
  source: string | null;
  /** Canal de la visite du site qui a créé ce lead, s'il y en a une de reliée. */
  canalSite?: string | null;
  /** Le lead vient d'un formulaire Lead Ads Meta. */
  metaLeadgen?: boolean;
}

export function sourceDuLead(o: OrigineLead): Source {
  // Sources certaines : le lead acheté et le lead de la porte ne viennent pas de la visite du site.
  if (o.source === "SOUMISSION_RENOVATION") return "SoumissionRénovation (achetés)";
  if (o.source === "PORTE_A_PORTE") return "Porte-à-porte";
  if (o.canalSite) return sourceDuCanal(o.canalSite);
  if (o.metaLeadgen) return "Facebook / Instagram (pub)";
  switch (o.source) {
    case "REFERENCE":
      return "Référence";
    case "TELEPHONE":
      return "Téléphone";
    case "EMAIL":
      return "Courriel / texto";
    case "RESEAU_SOCIAL":
      return "Réseaux sociaux (déclaré)";
    case "PUBLICITE":
      return "Publicité (plateforme inconnue)";
    case "WEB":
      return "Site web (canal inconnu)";
    case "VISUALISEUR_IA":
      return "Visualiseur IA";
    default:
      return "Non attribué";
  }
}

/** Une demande de la période, déjà rattachée à ses soumissions. */
export interface DemandeCohorte {
  source: Source;
  /** Au moins une soumission sortie du brouillon (ENVOYE, ACCEPTE, REFUSE, EXPIRE). */
  soumise: boolean;
  /** Soumission ACCEPTÉE, ou lead passé à GAGNÉ / EN COURS / FINI. */
  signee: boolean;
  /** Somme HT des soumissions acceptées (0 si signé sans soumission acceptée). */
  valeurSignee: number;
}

export interface DepensePub {
  source: Source;
  montant: number;
  clics: number;
  impressions: number;
}

export interface LigneEntonnoir {
  source: Source;
  depense: number;
  clics: number;
  impressions: number;
  visites: number;
  demandes: number;
  soumissions: number;
  contrats: number;
  valeurSignee: number;
  /** demandes / visites (seulement les demandes venues d'une visite reliée), en %. */
  conversionVisitePct: number | null;
  soumissionPct: number | null;
  signaturePct: number | null;
  coutParDemande: number | null;
  coutParContrat: number | null;
  /** valeur signée / dépense (null sans dépense). */
  retour: number | null;
}

/** a ÷ b en % à une décimale ; null si b = 0. */
export function taux(a: number, b: number): number | null {
  return b > 0 ? Math.round((a / b) * 1000) / 10 : null;
}

/** Écart relatif en % (entier) ; null si la base est 0. */
export function ecart(actuel: number, precedent: number): number | null {
  return precedent > 0 ? Math.round(((actuel - precedent) / precedent) * 100) : null;
}

const arrondi2 = (n: number) => Math.round(n * 100) / 100;

export function construireEntonnoir(entree: {
  depenses: DepensePub[];
  /** Visites du site par source (déjà converties avec sourceDuCanal). */
  visites: Partial<Record<Source, number>>;
  demandes: DemandeCohorte[];
  /** Demandes venues d'une visite reliée, par source (pour la conversion visite → demande). */
  demandesDuSite: Partial<Record<Source, number>>;
}): { lignes: LigneEntonnoir[]; total: LigneEntonnoir } {
  const vide = (source: Source) => ({ source, depense: 0, clics: 0, impressions: 0, visites: 0, demandes: 0, soumissions: 0, contrats: 0, valeurSignee: 0, duSite: 0 });
  const m = new Map<Source, ReturnType<typeof vide>>();
  const ligne = (s: Source) => {
    let l = m.get(s);
    if (!l) m.set(s, (l = vide(s)));
    return l;
  };
  for (const d of entree.depenses) {
    const l = ligne(d.source);
    l.depense += d.montant;
    l.clics += d.clics;
    l.impressions += d.impressions;
  }
  for (const [s, n] of Object.entries(entree.visites) as [Source, number][]) if (n) ligne(s).visites += n;
  for (const [s, n] of Object.entries(entree.demandesDuSite) as [Source, number][]) if (n) ligne(s).duSite += n;
  for (const d of entree.demandes) {
    const l = ligne(d.source);
    l.demandes++;
    if (d.soumise) l.soumissions++;
    if (d.signee) l.contrats++;
    l.valeurSignee += d.valeurSignee;
  }
  const finir = (l: ReturnType<typeof vide>): LigneEntonnoir => ({
    source: l.source,
    depense: arrondi2(l.depense),
    clics: l.clics,
    impressions: l.impressions,
    visites: l.visites,
    demandes: l.demandes,
    soumissions: l.soumissions,
    contrats: l.contrats,
    valeurSignee: arrondi2(l.valeurSignee),
    conversionVisitePct: taux(l.duSite, l.visites),
    soumissionPct: taux(l.soumissions, l.demandes),
    signaturePct: taux(l.contrats, l.soumissions),
    coutParDemande: l.depense > 0 && l.demandes > 0 ? arrondi2(l.depense / l.demandes) : null,
    coutParContrat: l.depense > 0 && l.contrats > 0 ? arrondi2(l.depense / l.contrats) : null,
    retour: l.depense > 0 ? Math.round((l.valeurSignee / l.depense) * 10) / 10 : null,
  });
  const ordre = (s: Source) => SOURCES.indexOf(s);
  const brutes = [...m.values()].sort((a, b) => b.demandes - a.demandes || b.visites - a.visites || ordre(a.source) - ordre(b.source));
  const t = vide("Non attribué");
  for (const l of brutes) {
    t.depense += l.depense;
    t.clics += l.clics;
    t.impressions += l.impressions;
    t.visites += l.visites;
    t.demandes += l.demandes;
    t.soumissions += l.soumissions;
    t.contrats += l.contrats;
    t.valeurSignee += l.valeurSignee;
    t.duSite += l.duSite;
  }
  return { lignes: brutes.map(finir), total: finir(t) };
}

/** Statuts de soumission qui prouvent qu'elle est sortie du brouillon. */
export const STATUTS_SOUMISE = ["ENVOYE", "ACCEPTE", "REFUSE", "EXPIRE"] as const;
/** Étapes de lead qui valent contrat signé. */
export const ETAPES_SIGNEES = ["GAGNE", "EN_COURS", "FINI"] as const;

/**
 * Rattache les soumissions aux demandes : une soumission compte pour le lead qu'elle nomme (leadId),
 * sinon pour la PREMIÈRE demande du même client créée avant elle. Une soumission ne compte qu'une fois.
 */
export function rattacherSoumissions(
  leads: { id: string; clientId: string | null; creeLe: Date; etape: string }[],
  soumissions: { id: string; leadId: string | null; clientId: string | null; creeLe: Date; statut: string; sousTotal: number }[],
): Map<string, { soumise: boolean; signee: boolean; valeurSignee: number }> {
  const res = new Map(leads.map((l) => [l.id, { soumise: false, signee: (ETAPES_SIGNEES as readonly string[]).includes(l.etape), valeurSignee: 0 }]));
  const parClient = new Map<string, typeof leads>();
  for (const l of [...leads].sort((a, b) => a.creeLe.getTime() - b.creeLe.getTime())) {
    if (!l.clientId) continue;
    const arr = parClient.get(l.clientId) ?? [];
    arr.push(l);
    parClient.set(l.clientId, arr);
  }
  for (const q of soumissions) {
    let cible: string | undefined;
    if (q.leadId && res.has(q.leadId)) cible = q.leadId;
    else if (!q.leadId && q.clientId) cible = parClient.get(q.clientId)?.find((l) => l.creeLe <= q.creeLe)?.id;
    if (!cible) continue;
    const r = res.get(cible)!;
    if ((STATUTS_SOUMISE as readonly string[]).includes(q.statut)) r.soumise = true;
    if (q.statut === "ACCEPTE") {
      r.signee = true;
      r.valeurSignee += q.sousTotal;
    }
  }
  // Un contrat signé est forcément passé par une soumission (même faite hors CRM) : l'entonnoir
  // ne doit jamais montrer plus de contrats que de soumissions.
  for (const r of res.values()) if (r.signee) r.soumise = true;
  return res;
}
