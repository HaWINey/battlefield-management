/**
 * Soumission CLIENT depuis le résultat d'une estimation V2 (plan 12, R27) — code PUR.
 * Produit le brouillon au format existant (SoumissionDraft) : le rendu PDF/DOCX, la page de signature et le forfait
 * actuels restent les mêmes, seule la source des données change. Aucun coût interne, aucune quantité de matériau.
 */
import type { SoumissionDraft } from "@/lib/soumission-ai";
import { etapesOption } from "./etapes-client";
import type { ResultatEstimation } from "./types";
import type { HabitudesSoumission } from "@/lib/soumission-habitudes";

export interface LigneDecrite { assemblyCode: string; mesures: Record<string, number | string | boolean> }
export interface ContexteSoumission {
  projet: string;
  client: SoumissionDraft["client"];
  acomptePct: number;
  /** Options de l'estimation (même ordre que le résultat) avec leurs lignes. */
  options: { numero: number; titre: string; description?: string | null; lignes: LigneDecrite[]; etapesClientPerso?: unknown }[];
  /** Modèle de description et défauts des paramètres de chaque assemblage. */
  assemblages: Record<string, { nom: string; description: string | null; defauts: Record<string, number | string | boolean | undefined> }>;
  /** Nom lisible des matériaux (paramètres de type « materiau »). */
  nomsMateriaux: Record<string, string>;
  /** 3 gammes : numéros des options ENVOYÉES au client (absent = toutes). Les numéros d'origine sont gardés. */
  numerosEnvoyes?: number[];
  /** Gabarit propre à l'organisation (accepté depuis son historique) ; absent = valeurs par défaut d'origine. */
  habitudes?: HabitudesSoumission | null;
}

const nombre = (v: number) => v.toLocaleString("fr-CA", { maximumFractionDigits: 2 });

/** « Patio de {surface} pi² en {materiauPave} » → valeurs saisies (ou défauts), matériaux par leur nom. */
export function remplirModele(modele: string, mesures: Record<string, number | string | boolean>, defauts: Record<string, number | string | boolean | undefined>, noms: Record<string, string>): string {
  return modele.replace(/\{(\w+)\}/g, (_, cle: string) => {
    const v = mesures[cle] ?? defauts[cle];
    if (v === undefined || v === "") return "";
    if (typeof v === "number") return nombre(v);
    if (typeof v === "boolean") return v ? "oui" : "non";
    return (noms[v] ?? v).replace(/\s*\((Pavé Sélect|grille)\)$/i, "");
  }).replace(/\s{2,}/g, " ").trim();
}

const jours = (j: number) => (j <= 0 ? null : j <= 1 ? "1 jour" : `${nombre(j)} jours`);

/** « Jour 1 », « Jours 2 et 3 », « Jours 2 à 4 » (jours de chantier où la tâche avance). */
export function quandPhase(joursIndex: number[]): string {
  if (!joursIndex.length) return "";
  const a = Math.min(...joursIndex), b = Math.max(...joursIndex);
  return a === b ? `Jour ${a}` : b === a + 1 ? `Jours ${a} et ${b}` : `Jours ${a} à ${b}`;
}

/** Déroulement pour le client : les tâches dans l'ordre du chantier, avec leurs jours ; temps de séchage signalé. */
export function deroulementOption(o: ResultatEstimation["options"][number]): { phase: string; quand: string }[] {
  const phases = [...o.taches].filter((t) => t.joursIndex.length).sort((x, y) => Math.min(...x.joursIndex) - Math.min(...y.joursIndex)).map((t) => ({ phase: t.nom, quand: quandPhase(t.joursIndex) }));
  if (o.planification.joursAttente > 0) phases.push({ phase: "Temps de séchage (aucun travail sur place)", quand: o.planification.joursAttente <= 1 ? "1 jour" : `${nombre(o.planification.joursAttente)} jours` });
  return phases;
}

/** Matériaux utilisés, pour le client : noms seulement (ni quantité ni coût), sans la disposition des débris. */
export function materiauxOption(o: ResultatEstimation["options"][number]): string[] {
  const noms = o.materiaux.filter((m) => m.categorie !== "DISPOSITION" && m.quantiteAchat > 0).map((m) => m.nom.replace(/\s*\((Pavé Sélect|grille[^)]*|à confirmer)\)\s*$/i, "").trim());
  return [...new Set(noms)].slice(0, 14);
}

export function brouillonDepuisEstimation(r: ResultatEstimation, c: ContexteSoumission): SoumissionDraft {
  const envoyees = c.numerosEnvoyes ? r.options.filter((o) => c.numerosEnvoyes!.includes(o.numero)) : r.options;
  // Plusieurs gammes d'un même groupe envoyées : options AU CHOIX (le client en retient une).
  const gammesEnvoyees = envoyees.filter((o) => o.groupeGamme);
  const auChoix = gammesEnvoyees.length >= 2;
  const options = envoyees.map((o) => {
    const src = c.options.find((x) => x.numero === o.numero);
    const phrases = (src?.lignes ?? []).map((l) => {
      const a = c.assemblages[l.assemblyCode];
      return a?.description ? remplirModele(a.description, l.mesures, a.defauts, c.nomsMateriaux) : a?.nom ?? "";
    }).filter(Boolean);
    const duree = jours(o.planification.jours);
    const description = [src?.description, ...phrases, duree ? `Durée estimée des travaux : ${duree}.` : null].filter(Boolean).join(" ");
    return { numero: o.numero, titre: o.titre, description, etapes: etapesOption(src?.etapesClientPerso, o.etapesClient), deroulement: deroulementOption(o), materiaux: materiauxOption(o), ht: o.prix.avantTaxes, tps: o.prix.tps, tvq: o.prix.tvq, ttc: o.prix.total };
  });
  const forfait = !auChoix && r.forfait && r.forfait.economie > 0 && r.forfait.options.every((n) => envoyees.some((o) => o.numero === n))
    ? { titre: r.forfait.options.length === 2 ? "Les deux projets" : `Les ${r.forfait.options.length} projets`, options: r.forfait.options, ht: r.forfait.prixForfait, texte: null }
    : null;
  const h = c.habitudes ?? null;
  return {
    client: c.client,
    projet: c.projet,
    validite: h?.validite || "30 jours",
    structure: forfait ? "RABAIS" : auChoix ? "EXCLUSIVES" : options.length > 1 ? "A_LA_CARTE" : "SIMPLE",
    reglesCombinaison: null,
    garantie2ans: h?.garantie2ans ?? false,
    signatureOperatrice: true,
    acomptePct: c.acomptePct,
    options,
    inclusions: h?.inclusions.length ? [...h.inclusions] : ["Main-d'œuvre", "Équipement et machinerie", "Matériaux", "Transport et livraison", "Nettoyage du site"],
    exclusions: h?.exclusions.length ? [...h.exclusions] : [],
    ...(h?.hypotheses.length ? { hypotheses: [...h.hypotheses] } : {}),
    forfait,
    notes: [],
    avertissements: [],
    // Recalculés par normaliserTotaux() à la génération (lib/soumission-ai) ; valeurs de départ cohérentes.
    totaux: { ht: 0, tps: 0, tvq: 0, ttc: 0, acompte: 0, solde: 0 },
  };
}
