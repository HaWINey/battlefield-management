/**
 * Scanner de factures — logique PURE de l'écran de validation (aucun import serveur, aucun React) : état initial du
 * formulaire depuis un élément de la file, total, contrôles locaux avant l'envoi, parts de répartition depuis les lignes
 * lues, fusion des résultats du sondage. Testée par formulaire.test.ts.
 */
import { formatCAD } from "@/lib/utils";
import { decalerJour } from "@/lib/fuseau-quebec";
import type { ChampRecu, ControleRecu, GraviteControle, LectureRecu, PartRepartition, RecuScanVue, ValidationRecu } from "./types";

/** Comptes pour lesquels un projet est exigé (sauf case « frais généraux ») : Matériaux 5000, Sous-traitance 5100. */
export const COMPTES_PROJET_OBLIGATOIRE = ["5000", "5100"];
/** Sondage de la file : toutes les 3 s, arrêt après 3 min. */
export const SONDAGE_MS = 3000;
export const SONDAGE_MAX_MS = 3 * 60 * 1000;
/** Échéance proposée d'une facture à payer sans échéance lue (jours). */
export const ECHEANCE_DEFAUT_JOURS = 30;

export interface CategorieOption {
  label: string;
  numero: string;
}

/** Une part telle qu'on l'édite (montant en texte pour garder la saisie de l'utilisateur). */
export interface PartFormulaire {
  cle: string;
  categorie: string;
  projectId: string;
  montant: string;
  description: string;
}

/** État du formulaire : les montants restent du texte tant qu'on tape (« 12, » ne doit pas devenir 12). */
export interface FormulaireRecu {
  mode: "PAYEE" | "A_PAYER";
  date: string;
  heure: string;
  fournisseur: string;
  categorie: string;
  description: string;
  sousTotal: string;
  tps: string;
  tvq: string;
  pourboire: string;
  compteBanqueId: string;
  projectId: string;
  fraisGeneraux: boolean;
  vehicleId: string;
  odometre: string;
  litres: string;
  numeroPiece: string;
  echeance: string;
  repartition: PartFormulaire[];
  /** Transaction du relevé proposée ; reliée seulement si `relier`. */
  transactionId: string;
  relier: boolean;
}

const rond = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Montant tapé → nombre (virgule ou point, espaces et « $ » ignorés). Vide ou illisible = 0. */
export function lireMontant(v: string | number | null | undefined): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (!v) return 0;
  const n = Number(String(v).replace(/[\s$ ]/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

const texteMontant = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? "" : String(rond(n)));

const JOUR = /^\d{4}-\d{2}-\d{2}$/;
const HEURE = /^([01]\d|2[0-3]):[0-5]\d$/;

let compteurParts = 0;
export function nouvellePart(p: Partial<Omit<PartFormulaire, "cle">> = {}): PartFormulaire {
  compteurParts += 1;
  return { cle: `part-${compteurParts}`, categorie: p.categorie ?? "", projectId: p.projectId ?? "", montant: p.montant ?? "", description: p.description ?? "" };
}

export interface ContexteFormulaire {
  aujourdhui: string;
  categories: CategorieOption[];
  /** Comptes « Payé par » offerts (le premier sert de défaut). */
  banques: { id: string }[];
  /** Projets offerts dans la liste (un projet proposé hors liste est ignoré). */
  projets: { id: string }[];
  vehicules: { id: string }[];
}

/** Le document est-il une facture à payer plus tard ? (lu « à payer » ou porté au compte du fournisseur) */
export function estAPayer(l: LectureRecu | null): boolean {
  return !!l && (l.aPayer || l.modePaiement === "COMPTE");
}

/** Projet proposé d'office : celui indiqué par le terrain, sinon la 1re suggestion, sinon le projet habituel du fournisseur. */
export function projetPropose(v: RecuScanVue | null, projets: { id: string }[]): string {
  const connus = new Set(projets.map((p) => p.id));
  const candidats = [v?.projetIndiqueId ?? null, ...(v?.suggestions?.projets ?? []).map((p) => p.projectId), v?.suggestions?.fournisseur?.projetHabituelId ?? null];
  return candidats.find((id): id is string => !!id && connus.has(id)) ?? "";
}

/** État initial du formulaire depuis un élément de la file (null = saisie à la main). */
export function formulaireInitial(v: RecuScanVue | null, ctx: ContexteFormulaire): FormulaireRecu {
  const l = v?.lecture ?? null;
  const s = v?.suggestions ?? null;
  const labels = new Set(ctx.categories.map((c) => c.label));
  const categorie =
    (l?.categorie && labels.has(l.categorie) ? l.categorie : null) ??
    (s?.fournisseur?.categorieHabituelle && labels.has(s.fournisseur.categorieHabituelle) ? s.fournisseur.categorieHabituelle : null) ??
    ctx.categories[0]?.label ??
    "";
  const transactionUnique = s?.transactions.find((t) => t.unique) ?? null;
  const banquesConnues = new Set(ctx.banques.map((b) => b.id));
  const compte = [transactionUnique?.compteBanqueId, s?.compteBanqueId, s?.fournisseur?.compteBanqueHabituelId].find(
    (id): id is string => !!id && banquesConnues.has(id),
  );
  const mode = estAPayer(l) ? "A_PAYER" : "PAYEE";
  const date = l?.date && JOUR.test(l.date) ? l.date : ctx.aujourdhui;
  const pourboire = l?.pourboire ?? 0;
  // Sans sous-total lu mais avec un total : le reste du formulaire (taxes déduites) se fait à l'écran (« déduire les taxes »).
  const totalLu = l?.total ?? null;
  const taxesAbsentes = l?.tps == null && l?.tvq == null;
  const sousTotal = l?.sousTotal ?? (totalLu != null && taxesAbsentes ? rond(totalLu - pourboire) : null);
  return {
    mode,
    date,
    heure: l?.heure && HEURE.test(l.heure) ? l.heure : "",
    // Fournisseur reconnu : on garde son nom au dossier (le nom lu devient un alias côté serveur).
    fournisseur: s?.fournisseur?.nom ?? l?.fournisseur ?? "",
    categorie,
    description: l?.description ?? "",
    sousTotal: texteMontant(sousTotal),
    tps: texteMontant(l?.tps ?? (sousTotal != null ? 0 : null)),
    tvq: texteMontant(l?.tvq ?? (sousTotal != null ? 0 : null)),
    pourboire: pourboire ? texteMontant(pourboire) : "",
    compteBanqueId: compte ?? ctx.banques[0]?.id ?? "",
    projectId: projetPropose(v, ctx.projets),
    fraisGeneraux: false,
    vehicleId: l?.vehiculeSuggere && ctx.vehicules.length === 1 ? ctx.vehicules[0].id : "",
    odometre: "",
    litres: l?.litres != null ? String(l.litres) : "",
    numeroPiece: l?.numeroPiece ?? "",
    echeance: mode === "A_PAYER" ? (l?.echeance && JOUR.test(l.echeance) ? l.echeance : decalerJour(date, ECHEANCE_DEFAUT_JOURS)) : "",
    repartition: [],
    transactionId: transactionUnique?.transactionId ?? "",
    relier: !!transactionUnique,
  };
}

/** Total du formulaire (sous-total + TPS + TVQ + pourboire), arrondi au cent. */
export function totalFormulaire(f: Pick<FormulaireRecu, "sousTotal" | "tps" | "tvq" | "pourboire">): number {
  return rond(lireMontant(f.sousTotal) + lireMontant(f.tps) + lireMontant(f.tvq) + lireMontant(f.pourboire));
}

/** Montant à répartir (avant taxes) : sous-total + pourboire. */
export function montantARepartir(f: Pick<FormulaireRecu, "sousTotal" | "pourboire">): number {
  return rond(lireMontant(f.sousTotal) + lireMontant(f.pourboire));
}

/** Ce qu'il reste à répartir (positif = il manque, négatif = trop réparti). */
export function resteARepartir(f: Pick<FormulaireRecu, "sousTotal" | "pourboire" | "repartition">): number {
  return rond(montantARepartir(f) - f.repartition.reduce((s, p) => s + lireMontant(p.montant), 0));
}

/** Total TTC connu → HT + TPS 5 % + TVQ 9,975 % (taux du Québec ; le reste de l'arrondi va à la TVQ). */
export function deduireTaxes(total: number, tauxTps = 0.05, facteurTtc = 1.14975): { ht: number; tps: number; tvq: number } {
  const ht = rond(total / facteurTtc);
  const tps = rond(ht * tauxTps);
  return { ht, tps, tvq: rond(total - ht - tps) };
}

/**
 * Parts de répartition pré-remplies depuis les lignes lues : regroupées par catégorie (ligne sans catégorie = catégorie
 * par défaut), montants additionnés. Un petit écart d'arrondi avec le montant à répartir (≤ 0,05 $) va à la plus grosse
 * part ; un écart plus grand reste visible (« reste à répartir »).
 */
export function partsDepuisLignes(
  lignes: LectureRecu["lignes"],
  o: { categorieDefaut: string; projectId: string; aRepartir: number; categories: string[] },
): PartFormulaire[] {
  const permises = new Set(o.categories);
  const groupes = new Map<string, { montant: number; descriptions: string[] }>();
  for (const l of lignes) {
    if (!Number.isFinite(l.montant) || l.montant === 0) continue;
    const cat = l.categorie && permises.has(l.categorie) ? l.categorie : o.categorieDefaut;
    const g = groupes.get(cat) ?? { montant: 0, descriptions: [] };
    g.montant += l.montant;
    if (l.description) g.descriptions.push(l.description.trim());
    groupes.set(cat, g);
  }
  const parts = [...groupes.entries()].map(([categorie, g]) => ({
    categorie,
    montant: rond(g.montant),
    description: resumer(g.descriptions),
  }));
  if (parts.length > 0) {
    const ecart = rond(o.aRepartir - parts.reduce((s, p) => s + p.montant, 0));
    if (ecart !== 0 && Math.abs(ecart) <= 0.05) {
      const plusGrosse = parts.reduce((a, b) => (Math.abs(b.montant) > Math.abs(a.montant) ? b : a));
      plusGrosse.montant = rond(plusGrosse.montant + ecart);
    }
  }
  return parts.map((p) => nouvellePart({ categorie: p.categorie, projectId: o.projectId, montant: String(p.montant), description: p.description }));
}

function resumer(descriptions: string[]): string {
  if (descriptions.length === 0) return "";
  const debut = descriptions.slice(0, 3).join(", ");
  const texte = descriptions.length > 3 ? `${debut} et ${descriptions.length - 3} autre${descriptions.length - 3 > 1 ? "s" : ""}` : debut;
  return texte.length > 180 ? `${texte.slice(0, 177)}…` : texte;
}

/** Champs à surligner : la gravité la plus forte et les phrases des contrôles qui les visent. */
export function champsDouteux(controles: ControleRecu[]): Partial<Record<ChampRecu, { gravite: GraviteControle; messages: string[] }>> {
  const r: Partial<Record<ChampRecu, { gravite: GraviteControle; messages: string[] }>> = {};
  for (const c of controles) {
    for (const ch of c.champs) {
      const e = r[ch] ?? { gravite: c.gravite, messages: [] };
      if (c.gravite === "erreur") e.gravite = "erreur";
      if (!e.messages.includes(c.message)) e.messages.push(c.message);
      r[ch] = e;
    }
  }
  return r;
}

/** Contrôles qui ne visent aucun champ du formulaire (affichés en haut). */
export function controlesGeneraux(controles: ControleRecu[]): ControleRecu[] {
  return controles.filter((c) => c.champs.length === 0);
}

/** Le projet est-il exigé pour cette catégorie ? (Matériaux 5000, Sous-traitance 5100) */
export function projetExige(categorie: string, categories: CategorieOption[]): boolean {
  const c = categories.find((x) => x.label === categorie);
  return !!c && COMPTES_PROJET_OBLIGATOIRE.includes(c.numero);
}

/** Contrôles locaux avant l'envoi : la liste des problèmes à régler (vide = on peut envoyer). Le serveur revérifie tout. */
export function problemesFormulaire(f: FormulaireRecu, categories: CategorieOption[]): string[] {
  const p: string[] = [];
  if (!f.fournisseur.trim()) p.push("Le fournisseur est requis.");
  if (!JOUR.test(f.date)) p.push("La date est requise.");
  if (f.heure && !HEURE.test(f.heure)) p.push("L'heure d'achat doit être au format HH:MM (ex. 14:05).");
  if (!categories.some((c) => c.label === f.categorie)) p.push("Choisissez une catégorie.");
  const montant = montantARepartir(f);
  if (montant === 0) p.push("Le montant avant taxes ne peut pas être 0.");
  if (f.mode === "PAYEE" && !f.compteBanqueId) p.push("Choisissez le compte « Payé par ».");
  if (f.mode === "A_PAYER") {
    if (!JOUR.test(f.echeance)) p.push("L'échéance est requise pour une facture à payer plus tard.");
    else if (JOUR.test(f.date) && f.echeance < f.date) p.push("L'échéance ne peut pas être avant la date de la facture.");
  }
  const reparti = f.repartition.length >= 2;
  if (f.repartition.length === 1) p.push("La répartition a une seule part : ajoutez-en une autre, ou retirez-la.");
  if (reparti) {
    f.repartition.forEach((part, i) => {
      if (!categories.some((c) => c.label === part.categorie)) p.push(`Part ${i + 1} : choisissez une catégorie.`);
      if (lireMontant(part.montant) === 0) p.push(`Part ${i + 1} : le montant ne peut pas être 0.`);
      if (!f.fraisGeneraux && !part.projectId && projetExige(part.categorie, categories)) {
        p.push(`Part ${i + 1} : un projet est requis pour « ${part.categorie} » (ou cochez « frais généraux »).`);
      }
    });
    const reste = resteARepartir(f);
    if (Math.abs(reste) > 0.01) p.push(`La répartition ne balance pas : ${reste > 0 ? "il reste" : "il y a"} ${formatCAD(Math.abs(reste))} ${reste > 0 ? "à répartir" : "de trop"}.`);
  } else if (!f.fraisGeneraux && !f.projectId && projetExige(f.categorie, categories)) {
    p.push(`Un projet est requis pour « ${f.categorie} » (ou cochez « frais généraux »).`);
  }
  if (f.odometre && !(Number(f.odometre) >= 0)) p.push("L'odomètre doit être un nombre de kilomètres.");
  if (f.litres && !(lireMontant(f.litres) > 0)) p.push("Les litres doivent être un nombre positif.");
  return p;
}

/** Formulaire → ce que l'action `validerRecu` reçoit. */
export function versValidation(
  f: FormulaireRecu,
  o: { recuScanId: string | null; documentId: string | null; confirmerDoublon: boolean },
): ValidationRecu {
  const reparti = f.repartition.length >= 2;
  const repartition: PartRepartition[] = reparti
    ? f.repartition.map((p) => ({ categorie: p.categorie, projectId: p.projectId || null, montant: rond(lireMontant(p.montant)), description: p.description.trim() || null }))
    : [];
  const payee = f.mode === "PAYEE";
  return {
    recuScanId: o.recuScanId,
    mode: f.mode,
    date: f.date,
    heure: f.heure || null,
    fournisseur: f.fournisseur.trim(),
    categorie: f.categorie,
    description: f.description.trim() || null,
    sousTotal: rond(lireMontant(f.sousTotal)),
    tps: rond(lireMontant(f.tps)),
    tvq: rond(lireMontant(f.tvq)),
    pourboire: rond(lireMontant(f.pourboire)),
    compteBanqueId: payee ? f.compteBanqueId || null : null,
    projectId: f.fraisGeneraux ? null : f.projectId || null,
    fraisGeneraux: f.fraisGeneraux,
    vehicleId: f.vehicleId || null,
    odometre: f.vehicleId && f.odometre ? Math.round(Number(f.odometre)) : null,
    litres: f.litres ? lireMontant(f.litres) : null,
    numeroPiece: f.numeroPiece.trim() || null,
    echeance: payee ? null : f.echeance || null,
    repartition,
    transactionId: payee && f.relier && f.transactionId ? f.transactionId : null,
    confirmerDoublon: o.confirmerDoublon,
    documentId: o.recuScanId ? null : o.documentId,
  };
}

/** Résultat du sondage fusionné dans la file : même ordre, éléments remplacés par leur version à jour, nouveaux à la fin. */
export function fusionnerFile(file: RecuScanVue[], aJour: RecuScanVue[]): RecuScanVue[] {
  const parId = new Map(aJour.map((v) => [v.id, v]));
  const connus = new Set(file.map((v) => v.id));
  return [...file.map((v) => parId.get(v.id) ?? v), ...aJour.filter((v) => !connus.has(v.id))];
}

/** Éléments encore en lecture (à sonder). */
export function idsEnLecture(file: RecuScanVue[]): string[] {
  return file.filter((v) => v.statut === "A_LIRE").map((v) => v.id);
}

/** Continuer à sonder ? Oui tant qu'un élément est en lecture et que 3 min ne sont pas écoulées depuis le début du sondage. */
export function doitSonder(file: RecuScanVue[], debutMs: number, maintenantMs: number): boolean {
  return idsEnLecture(file).length > 0 && maintenantMs - debutMs < SONDAGE_MAX_MS;
}

/** Éléments à valider dans la file (lus, en erreur ou en lecture), sans ceux déjà enregistrés ou rejetés. */
export function aValider(file: RecuScanVue[]): RecuScanVue[] {
  return file.filter((v) => v.statut === "LU" || v.statut === "ERREUR" || v.statut === "A_LIRE");
}

/** Prochain élément lu à valider après `id` (dans l'ordre de la file, en bouclant), null s'il n'y en a plus. */
export function suivantAValider(file: RecuScanVue[], id: string | null): RecuScanVue | null {
  const lus = file.filter((v) => v.statut === "LU" && v.id !== id);
  if (lus.length === 0) return null;
  const i = id ? file.findIndex((v) => v.id === id) : -1;
  return lus.find((v) => file.indexOf(v) > i) ?? lus[0];
}

/** Listes du formulaire (envoyées par la page serveur). */
export interface OptionsScan {
  banques: { id: string; numero: string; nom: string }[];
  projets: { id: string; name: string }[];
  categories: CategorieOption[];
  vehicules: { id: string; nom: string; odometre: number | null }[];
}

// ── Dépôt en lot ─────────────────────────────────────────────────────────────

/** Au plus 30 fichiers par lot, envoyés 3 par requête l'un après l'autre (limites de taille et de durée de Cloudflare). */
export const LOT_MAX = 30;
export const FICHIERS_PAR_REQUETE = 3;
/** Taille maximale d'un fichier (3 par requête restent sous la limite d'environ 100 Mo par requête). */
export const MAX_FICHIER_MO = 25;

/** Découpe une liste en paquets de `n`. */
export function decouperEnPaquets<T>(liste: T[], n: number): T[][] {
  const taille = Math.max(1, Math.floor(n));
  const r: T[][] = [];
  for (let i = 0; i < liste.length; i += taille) r.push(liste.slice(i, i + taille));
  return r;
}

/** Raison de refuser un fichier avant l'envoi (null = accepté) : images et PDF seulement, 25 Mo au plus. */
export function raisonRefusFichier(f: { name: string; type: string; size: number }): string | null {
  const pdf = f.type === "application/pdf" || /\.pdf$/i.test(f.name);
  const image = f.type.startsWith("image/") || /\.(jpe?g|png|webp|heic|heif|gif)$/i.test(f.name);
  if (!pdf && !image) return "Type refusé : photo ou PDF seulement.";
  if (f.size === 0) return "Fichier vide.";
  if (f.size > MAX_FICHIER_MO * 1024 * 1024) return `Trop gros (${Math.round(f.size / 1024 / 1024)} Mo) : ${MAX_FICHIER_MO} Mo au plus.`;
  return null;
}

/** Élément provisoire de la file juste après l'envoi (« en lecture ») ; le sondage le remplace par la vraie vue. */
export function vueProvisoire(o: { id: string; documentId: string | null; nomFichier: string | null; estImage: boolean; creeLe: string }): RecuScanVue {
  return {
    id: o.id, statut: "A_LIRE", origine: "BUREAU", documentId: o.documentId, nomFichier: o.nomFichier, estImage: o.estImage, soumisParNom: null,
    creeLe: o.creeLe, projetIndiqueId: null, noteTerrain: null, lecture: null, controles: [], suggestions: null, erreur: null,
    expenseId: null, billId: null, numeroCree: null, sur: false,
  };
}
