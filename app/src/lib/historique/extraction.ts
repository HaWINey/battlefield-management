/**
 * Extraction IA de l'historique (lot H2) et points d'entrée de la proposition d'estimateur (H4-H6).
 *
 * Job EXTRACTION_HISTORIQUE (un par lot, FEATURES.import_historique.jobs) : « Lancer l'analyse » le planifie ; chaque
 * passage traite les documents LU un à la fois (au plus DOCS_PAR_PASSAGE ou DUREE_PASSAGE_MS), puis se replanifie
 * (« reporte »). Reprenable : un document resté EN_ANALYSE (plantage) repart au passage suivant. Enveloppe épuisée,
 * fonction retirée ou crédit IA épuisé → lot EN_PAUSE (raison affichée), rien n'est perdu ; « Reprendre » le relance.
 *
 * Par document : pages réservées dans l'enveloppe (`historique:pages`), masquage EN CODE des données personnelles
 * (masquage.ts), un appel `appelOpenRouterChat` (outil OUTIL_IA_HISTORIQUE : enveloppe IA séparée, coût hors du budget du
 * mois), Haiku par défaut, repli Sonnet une fois si la réponse est invalide ou si les totaux ne balancent pas (au plus
 * 10 % des documents du lot), sortie JSON stricte (sortie-ia.ts), nombres absents du texte retirés, contrôles des totaux
 * et des taxes en code (controles.ts), écriture des PieceHistorique / LigneHistorique / ObservationHistorique
 * « A_REVISER ». Tableur aux colonnes inconnues : l'IA ne donne que la correspondance des colonnes.
 *
 * Ensuite (H4-H6) : `PropositionEstimateur` (une version par ré-analyse, mode CONSTRUIRE si le catalogue est vide,
 * ADAPTER sinon), une `PropositionHistorique` par valeur, `ProvenanceHistorique` à l'acceptation, et la validation par
 * recalcul d'anciennes soumissions (PropositionEstimateur.validation).
 */
import { Prisma, type ScheduledJob, type TypeDocumentHistorique } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { journal } from "@/lib/journal";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { appelOpenRouterChat, estCreditEpuise, type MessageOpenRouter } from "@/lib/llm";
import { alerterEnveloppeHistorique, alerterPagesHistorique, courrielAdmins, rendre, reserver } from "@/lib/acces/quotas";
import { estQuotaDepasse } from "@/lib/acces/erreurs";
import { estFonctionNonIncluse } from "@/lib/acces/droits";
import { stockage } from "@/lib/storage";
import { controlerPiece, type Alerte } from "./controles";
import { CARACTERES_PAGE_TEXTE, PAGES_MAX_SANS_CHOIX, PAGES_VISION_MAX } from "./constantes";
import { masquerDonneesPersonnelles } from "./masquage";
import { jetonsSortie, messagesCorrespondance, messagesExtraction } from "./invite";
import {
  analyserJson, confianceIa, dateIa, heuresPersonne, issueIa, natureIa, regionIa, retirerNombresInventes, sortieCorrespondanceSchema,
  sortieExtractionSchema, typeIa, villeIa, type SortieExtraction,
} from "./sortie-ia";
import { apercuNumerote, lireAvecCorrespondance, rangeesTableur, type Correspondance, type LigneTableur } from "./tableur";
import { normaliserUnite } from "./unites";

export const OUTIL_IA_HISTORIQUE = "historique-extraction";
export const MODELE_HISTORIQUE = "anthropic/claude-haiku-4.5";
/** Repli pour les documents difficiles (réponse invalide ou totaux qui ne balancent pas), une fois par document. */
export const MODELE_REPLI = "anthropic/claude-sonnet-4.5";
export const TYPE_JOB_EXTRACTION = "EXTRACTION_HISTORIQUE";
/** Fournisseurs OpenRouter sans conservation des données (plan §4.3). */
export const FOURNISSEURS_HISTORIQUE = { data_collection: "deny" } as const;
/** Part maximale des documents d'un lot qui peuvent passer au repli (§5). */
export const PART_REPLI_MAX = 0.1;
export const DOCS_PAR_PASSAGE = 5;
/** Un passage s'arrête après ce délai (bien sous les 15 min qui remettent un job RUNNING en file). */
export const DUREE_PASSAGE_MS = 5 * 60_000;
/** Vision : 150 dpi pour les numérisations (§2.1), images ramenées à 1 568 px de grand côté (taille utile du modèle). */
const DPI_VISION = 150;
const COTE_IMAGE_PX = 1568;
const DELAI_IA_MS = 90_000;

const db = (orgId: string) => prismaPourOrg(prisma, orgId);

/** Le traitement ne peut pas continuer pour toute l'organisation (enveloppe, fonction, crédit) : le lot se met en pause. */
export class PauseExtraction extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PauseExtraction";
  }
}
const estPause = (e: unknown) => estQuotaDepasse(e) || estFonctionNonIncluse(e) || estCreditEpuise(e);

// ─── Planification ────────────────────────────────────────────────────────────

const OU_DOCUMENT_A_ANALYSER = { statut: "LU" as const, typeDetecte: { not: "HORS_SUJET" as const } };

/**
 * Planifie l'extraction IA d'un lot lancé (EN_ATTENTE, ou EN_PAUSE à reprendre) : un seul job actif par lot (idempotent).
 * Renvoie le nombre de jobs créés (0 ou 1) et le nombre de documents qui attendent l'IA.
 */
export async function planifierExtraction(orgId: string, importId: string): Promise<{ planifies: number; enAttente: number }> {
  const d = db(orgId);
  const enAttente = await d.documentHistorique.count({ where: { organizationId: orgId, importId, ...OU_DOCUMENT_A_ANALYSER } });
  const lot = await d.importHistorique.findUnique({ where: { id: importId, organizationId: orgId }, select: { statut: true } });
  if (!lot || enAttente === 0 || !["EN_ATTENTE", "EN_ANALYSE", "EN_PAUSE"].includes(lot.statut)) return { planifies: 0, enAttente };
  if (lot.statut === "EN_PAUSE") await d.importHistorique.update({ where: { id: importId, organizationId: orgId }, data: { statut: "EN_ATTENTE", raisonPause: null } });
  const actif = await d.scheduledJob.findFirst({
    where: { organizationId: orgId, type: TYPE_JOB_EXTRACTION, status: { in: ["PENDING", "RUNNING"] }, payload: { path: ["importId"], equals: importId } },
    select: { id: true },
  });
  if (actif) return { planifies: 0, enAttente };
  await d.scheduledJob.create({ data: { organizationId: orgId, type: TYPE_JOB_EXTRACTION, runAt: new Date(), payload: { importId } } });
  return { planifies: 1, enAttente };
}

/** Repli encore permis dans ce lot (10 % des documents envoyés à l'IA, au moins 1). */
async function replisRestants(orgId: string, importId: string): Promise<boolean> {
  const d = db(orgId);
  const [ia, replis] = await Promise.all([
    d.documentHistorique.count({ where: { organizationId: orgId, importId, OR: [{ modele: { not: null } }, OU_DOCUMENT_A_ANALYSER, { statut: "EN_ANALYSE" }] } }),
    d.documentHistorique.count({ where: { organizationId: orgId, importId, modele: { contains: MODELE_REPLI } } }),
  ]);
  return replis < Math.max(1, Math.floor(ia * PART_REPLI_MAX));
}

/**
 * Handler du job EXTRACTION_HISTORIQUE (exécuté dans l'organisation du job). Renvoie « reporte » tant qu'il reste des
 * documents (le répartiteur le remet en file), rien quand le lot est fini ou en pause.
 */
export async function traiterExtractionHistorique(job: Pick<ScheduledJob, "organizationId" | "payload">, maintenant = () => Date.now()): Promise<string | void> {
  const orgId = job.organizationId;
  const importId = String((job.payload as { importId?: unknown } | null)?.importId ?? "");
  const d = db(orgId);
  const lot = await d.importHistorique.findUnique({ where: { id: importId, organizationId: orgId }, select: { id: true, nom: true, statut: true } });
  if (!lot || !["EN_ATTENTE", "EN_ANALYSE"].includes(lot.statut)) return;
  await d.importHistorique.update({ where: { id: importId, organizationId: orgId }, data: { statut: "EN_ANALYSE", raisonPause: null } });
  // Reprise : un document resté « en analyse » (serveur redémarré pendant l'appel) repart du début.
  await d.documentHistorique.updateMany({ where: { organizationId: orgId, importId, statut: "EN_ANALYSE" }, data: { statut: "LU" } });

  const debut = maintenant();
  for (let n = 0; n < DOCS_PAR_PASSAGE && maintenant() - debut < DUREE_PASSAGE_MS; n++) {
    const doc = await d.documentHistorique.findFirst({ where: { organizationId: orgId, importId, ...OU_DOCUMENT_A_ANALYSER }, orderBy: { createdAt: "asc" }, select: { id: true } });
    if (!doc) break;
    const pris = await d.documentHistorique.updateMany({ where: { id: doc.id, organizationId: orgId, statut: "LU" }, data: { statut: "EN_ANALYSE" } });
    if (pris.count === 0) continue;
    try {
      await extraireDocument(orgId, doc.id, { repli: await replisRestants(orgId, importId) });
    } catch (e) {
      // Le document n'est pas en cause : il redevient LU, rien n'est perdu.
      await d.documentHistorique.updateMany({ where: { id: doc.id, organizationId: orgId, statut: "EN_ANALYSE" }, data: { statut: "LU" } });
      if (e instanceof PauseExtraction || estPause(e)) {
        const raison = (e as Error).message.slice(0, 500);
        await d.importHistorique.update({ where: { id: importId, organizationId: orgId }, data: { statut: "EN_PAUSE", raisonPause: raison } });
        journal.warn(`[historique] lot ${importId} (${orgId}) en pause : ${raison}`);
        // Enveloppe épuisée (pages ou $) : l'entreprise et la plateforme sont avisées, avec le chemin de la recharge.
        // (L'enveloppe de $ franchie a déjà été annoncée par enregistrerCoutHistorique : pas de doublon.)
        if (estQuotaDepasse(e) && (e as { limite?: string }).limite === "historiquePages") await alerterEnveloppeHistorique(orgId, 100, `Le lot « ${lot.nom} » est en pause : ${raison}`, `« ${lot.nom} » en pause, enveloppe épuisée`).catch((x) => journal.warn("[historique] alerte de pause impossible", x));
        return;
      }
      throw e; // erreur technique (base, stockage) : nouvel essai du job (2, 4, 8, 16 min)
    }
  }
  if (await d.documentHistorique.count({ where: { organizationId: orgId, importId, ...OU_DOCUMENT_A_ANALYSER } })) return "reporte";
  await terminerLot(orgId, importId, lot.nom);
}

async function terminerLot(orgId: string, importId: string, nom: string): Promise<void> {
  const d = db(orgId);
  await d.importHistorique.update({ where: { id: importId, organizationId: orgId }, data: { statut: "A_REVISER" } });
  const parStatut = await d.documentHistorique.groupBy({ by: ["statut"], where: { organizationId: orgId, importId }, _count: true });
  const n = (s: string) => parStatut.find((x) => x.statut === s)?._count ?? 0;
  journal.info(`[historique] lot ${importId} (${orgId}) analysé`, { aReviser: n("A_REVISER"), echecs: n("ECHEC"), ignores: n("IGNORE") });
  await courrielAdmins(orgId, `Import de l'historique : « ${nom} » est prêt à réviser`, [
    `L'analyse du lot « ${nom} » est terminée : ${n("A_REVISER")} document(s) à réviser, ${n("ECHEC")} en échec, ${n("IGNORE")} hors sujet.`,
    "Rien n'entre dans votre catalogue sans votre validation. Ouvrez Estimations › Historique pour réviser les documents.",
  ]).catch((e) => journal.warn("[historique] courriel « prêt à réviser » impossible", e));
}

// ─── Extraction d'un document ─────────────────────────────────────────────────

/** Pages comptées dans l'enveloppe (comme le devis) : pages de texte + pages numérisées (≤ 10), au moins 1. */
export function pagesFacturees(doc: { lecture: string | null; pages: number | null; pagesSansTexte: number | null }): number {
  if (doc.lecture === "TABLEUR") return 1;
  const comptees = Math.min(Math.max(1, doc.pages ?? 1), PAGES_MAX_SANS_CHOIX);
  const sansTexte = Math.min(doc.pagesSansTexte ?? 0, comptees);
  const texte = doc.lecture === "IMAGE" || doc.lecture === "PDF_NUMERISE" ? 0 : comptees - sansTexte;
  return Math.max(1, texte + Math.min(sansTexte, PAGES_VISION_MAX));
}

/** Texte des PDF découpé par page (« --- page N --- », lecture.ts) : garde les 30 premières, repère les pages sans texte. */
export function decouperPages(texte: string): { texte: string; pagesSansTexte: number[]; tronque: boolean } {
  const parties = texte.split(/(?=--- page \d+ ---)/);
  if (parties.length <= 1 || !/^--- page \d+ ---/.test(parties[parties.length - 1])) return { texte, pagesSansTexte: [], tronque: false };
  const pages = parties.filter((p) => /^--- page \d+ ---/.test(p));
  const gardees = pages.filter((p) => Number(/^--- page (\d+)/.exec(p)![1]) <= PAGES_MAX_SANS_CHOIX);
  const pagesSansTexte = gardees
    .filter((p) => p.replace(/^--- page \d+ ---/, "").replace(/\s+/g, "").length < CARACTERES_PAGE_TEXTE)
    .map((p) => Number(/^--- page (\d+)/.exec(p)![1]));
  return { texte: gardees.join(""), pagesSansTexte, tronque: gardees.length < pages.length };
}

async function versJpeg(image: Buffer): Promise<string> {
  const sharp = (await import("sharp")).default;
  const jpeg = await sharp(image).rotate().resize(COTE_IMAGE_PX, COTE_IMAGE_PX, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
  return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
}

/** Images des pages numérisées (vision) : PDF rendu à 150 dpi, image ramenée à 1 568 px. Au plus 10. */
async function imagesDuDocument(donnees: Buffer, lecture: string, pagesSansTexte: number[] | null): Promise<string[]> {
  if (lecture === "IMAGE") {
    try {
      return [await versJpeg(donnees)];
    } catch {
      throw new ErreurDocument("Image illisible (format HEIC non pris en charge ou fichier endommagé) : enregistrez-la en JPG.");
    }
  }
  const { pdfEnImages, ErreurPdf } = await import("@/lib/pdf-images");
  const voulues = pagesSansTexte?.slice(0, PAGES_VISION_MAX);
  const derniere = voulues?.length ? Math.max(...voulues) : PAGES_VISION_MAX;
  try {
    const pages = await pdfEnImages(donnees, Math.min(derniere, PAGES_MAX_SANS_CHOIX), DPI_VISION);
    const choisies = voulues ? pages.filter((p) => voulues.includes(p.page)) : pages.slice(0, PAGES_VISION_MAX);
    return Promise.all(choisies.map((p) => versJpeg(p.png)));
  } catch (e) {
    if (e instanceof ErreurPdf) throw new ErreurDocument(e.message);
    throw e;
  }
}

/** Erreur propre au document (illisible, réponse de l'IA invalide…) : le document passe ECHEC avec cette raison. */
export class ErreurDocument extends Error {
  constructor(message: string, readonly coutUsd = 0, readonly modele: string | null = null) {
    super(message);
    this.name = "ErreurDocument";
  }
}

interface PieceAEcrire {
  typeDocument: TypeDocumentHistorique;
  date: Date | null; numero: string | null; ville: string | null; region: string | null;
  typeSoumission: string | null; categorie: string | null;
  sousTotal: number | null; tps: number | null; tvq: number | null; total: number | null; acompte: number | null;
  issue: "INCONNUE" | "GAGNEE" | "PERDUE"; fournisseur: string | null; groupe: string | null;
  alertes: Alerte[];
  lignes: { description: string; quantite: number | null; uniteBrute: string | null; prixUnitaire: number | null; montant: number | null; nature: string; categorie: string | null; groupe: string | null; heures: number | null; taux: number | null; sku: string | null; confiance: number | null; origine: unknown }[];
  observations: { tache: string; quantite: number | null; unite: string | null; heuresPersonne: number | null; date: Date | null; conditions: string[] }[];
}

/** Sortie validée → pièces à écrire : nombres inventés retirés, champs normalisés, contrôles en code. Fonction PURE. */
export function preparerPieces(sortie: SortieExtraction, texteEnvoye: string | null, avecImages: boolean, maintenant = new Date()): PieceAEcrire[] {
  // Texte seul : tout nombre absent du texte est retiré. Avec des images, on ne peut pas le vérifier (alerte).
  const verifie = texteEnvoye && !avecImages ? retirerNombresInventes(sortie, texteEnvoye) : { sortie, alertes: sortie.pieces.map(() => [] as Alerte[]) };
  return verifie.sortie.pieces.map((p, i) => {
    const date = dateIa(p.date);
    const lignes = p.lignes.map((l) => ({
      description: l.description, quantite: l.quantite, uniteBrute: l.unite, prixUnitaire: l.prixUnitaire, montant: l.montant,
      nature: natureIa(l.nature), categorie: l.categorie, groupe: l.groupe, heures: l.heures, taux: l.taux, sku: l.sku,
      confiance: confianceIa(l.confiance), origine: l,
    }));
    // Les lignes de taxe éventuelles ne comptent pas dans la somme des lignes.
    const alertes = [
      ...verifie.alertes[i],
      ...controlerPiece(lignes.filter((l) => l.nature !== "TAXE"), { sousTotal: p.sousTotal, tps: p.tps, tvq: p.tvq, total: p.total, date }, maintenant),
    ];
    if (avecImages) alertes.push({ code: "LU_SUR_IMAGE", message: "Lu en partie sur une image numérisée : vérifiez les montants avec l'original." });
    if (p.date && !date) alertes.push({ code: "DATE_ILLISIBLE", message: `Date illisible (« ${p.date} »).` });
    if (lignes.some((l) => (l.confiance ?? 1) < 0.5)) alertes.push({ code: "CONFIANCE_BASSE", message: "Des lignes sont peu lisibles (confiance basse)." });
    return {
      typeDocument: typeIa(p.typeDocument), date, numero: p.numero, ville: villeIa(p.ville),
      // Région : seulement si elle est écrite dans le texte (sur une image, l'IA la déduit souvent de la ville : rejetée).
      region: (() => { const r = regionIa(p.region); return r && texteEnvoye && new RegExp(`\\b${r}`, "i").test(texteEnvoye) ? r : null; })(),
      typeSoumission: p.typeSoumission, categorie: p.categorie,
      sousTotal: p.sousTotal, tps: p.tps, tvq: p.tvq, total: p.total, acompte: p.acompte,
      issue: issueIa(p.issue), fournisseur: ["FACTURE_FOURNISSEUR", "LISTE_PRIX"].includes(p.typeDocument) ? p.fournisseur : null, groupe: p.groupe, alertes, lignes,
      observations: p.observations.map((o) => ({ tache: o.tache, quantite: o.quantite, unite: o.unite, heuresPersonne: heuresPersonne(o), date: dateIa(o.date), conditions: o.conditions })),
    };
  });
}

/** Alertes qui justifient le repli sur le modèle plus fort (totaux qui ne balancent pas, nombres retirés). */
export function meriteRepli(pieces: PieceAEcrire[]): boolean {
  return pieces.some((p) => p.alertes.some((a) => ["SOMME_LIGNES", "TOTAL", "NOMBRE_ABSENT"].includes(a.code)));
}
const nbAlertesGraves = (pieces: PieceAEcrire[]) => pieces.reduce((n, p) => n + p.alertes.filter((a) => ["SOMME_LIGNES", "TOTAL", "NOMBRE_ABSENT", "LIGNE_QTE_PRIX"].includes(a.code)).length, 0);

interface Resultat { pieces: PieceAEcrire[]; coutUsd: number; modeles: string[]; jetons: { entree: number; sortie: number } }

async function appeler(modele: string, messages: MessageOpenRouter[], maxTokens: number) {
  return appelOpenRouterChat({
    outil: OUTIL_IA_HISTORIQUE, model: modele, messages, maxTokens, temperature: 0, json: true, timeoutMs: DELAI_IA_MS,
    provider: FOURNISSEURS_HISTORIQUE,
  });
}

/** Texte ou vision : un appel, repli une fois si la réponse est invalide ou si les totaux ne balancent pas. */
async function extraireContenu(messages: MessageOpenRouter[], maxTokens: number, texteEnvoye: string | null, avecImages: boolean, repli: boolean): Promise<Resultat> {
  const res: Resultat = { pieces: [], coutUsd: 0, modeles: [], jetons: { entree: 0, sortie: 0 } };
  let derniereErreur = "";
  for (const modele of repli ? [MODELE_HISTORIQUE, MODELE_REPLI] : [MODELE_HISTORIQUE]) {
    let r;
    try {
      r = await appeler(modele, messages, maxTokens);
    } catch (e) {
      if (estPause(e)) throw e;
      if (res.modeles.length) break; // le premier essai a donné quelque chose : on le garde
      throw new ErreurDocument(`Service IA indisponible (${(e as Error).message.slice(0, 120)}) : relancez ce document.`, res.coutUsd, res.modeles.join(" → ") || null);
    }
    res.coutUsd += r.coutUsd ?? 0;
    res.jetons.entree += r.jetons.entree ?? 0;
    res.jetons.sortie += r.jetons.sortie ?? 0;
    res.modeles.push(modele);
    const lu = analyserJson(r.contenu, sortieExtractionSchema);
    if (!lu.ok) {
      derniereErreur = r.finishReason === "length" ? "Réponse de l'IA tronquée (document trop long) : choisissez moins de pages." : lu.erreur;
      continue;
    }
    const pieces = preparerPieces(lu.valeur, texteEnvoye, avecImages);
    // Garde la meilleure des deux extractions (moins d'alertes graves) ; le repli seulement si la première en a.
    if (!res.pieces.length || nbAlertesGraves(pieces) < nbAlertesGraves(res.pieces)) res.pieces = pieces;
    derniereErreur = "";
    if (!meriteRepli(res.pieces)) break;
  }
  if (!res.pieces.length && derniereErreur) throw new ErreurDocument(derniereErreur, res.coutUsd, res.modeles.join(" → "));
  return res;
}

/** Tableur aux colonnes inconnues : l'IA donne la correspondance (40 rangées masquées), le code lit tout le fichier. */
async function extraireTableur(donnees: Buffer, typeIndice: TypeDocumentHistorique): Promise<Resultat> {
  const feuilles = rangeesTableur(donnees).filter((f) => f.rangees.length > 0);
  const apercu = masquerDonneesPersonnelles(apercuNumerote(feuilles)).texte;
  let r;
  try {
    r = await appeler(MODELE_HISTORIQUE, messagesCorrespondance(apercu), 1500);
  } catch (e) {
    if (estPause(e)) throw e;
    throw new ErreurDocument(`Service IA indisponible (${(e as Error).message.slice(0, 120)}) : relancez ce document.`);
  }
  const res: Resultat = { pieces: [], coutUsd: r.coutUsd ?? 0, modeles: [MODELE_HISTORIQUE], jetons: { entree: r.jetons.entree ?? 0, sortie: r.jetons.sortie ?? 0 } };
  const lu = analyserJson(r.contenu, sortieCorrespondanceSchema);
  if (!lu.ok) throw new ErreurDocument(lu.erreur, res.coutUsd, MODELE_HISTORIQUE);
  for (const c of lu.valeur.feuilles) {
    const f = feuilles.find((x) => x.nom === c.nom);
    if (!f || c.typeDocument === "HORS_SUJET" || c.description === null || (c.montant === null && c.prixUnitaire === null)) continue;
    const col: Correspondance = { ligneTitre: c.ligneTitre ?? -1 };
    for (const k of ["description", "quantite", "unite", "prixUnitaire", "montant"] as (keyof LigneTableur)[]) if (c[k] !== null) col[k] = c[k]!;
    const { lignes, totaux } = lireAvecCorrespondance(f.rangees, col);
    if (!lignes.length) continue;
    res.pieces.push({
      typeDocument: c.typeDocument === "INCONNU" ? typeIndice : typeIa(c.typeDocument),
      date: null, numero: null, ville: null, region: null, typeSoumission: null, categorie: null,
      ...totaux, acompte: null, issue: "INCONNUE", fournisseur: null, groupe: f.nom.slice(0, 120),
      alertes: controlerPiece(lignes, totaux),
      lignes: lignes.map((l) => ({ description: l.description, quantite: l.quantite, uniteBrute: l.unite, prixUnitaire: l.prixUnitaire, montant: l.montant, nature: "INCONNUE", categorie: null, groupe: null, heures: null, taux: null, sku: null, confiance: null, origine: l })),
      observations: [],
    });
  }
  return res;
}

const dec = (n: number | null) => (n === null ? null : new Prisma.Decimal(n));

/**
 * Extrait UN document (statut EN_ANALYSE) : réserve ses pages, appelle l'IA, écrit ses pièces « A_REVISER ».
 * Erreur propre au document → ECHEC (raison lisible). Enveloppe / fonction / crédit → l'erreur remonte (pause du lot),
 * les pages réservées sont rendues si aucun appel n'a été facturé.
 */
export async function extraireDocument(orgId: string, documentId: string, opts: { repli: boolean }): Promise<void> {
  const d = db(orgId);
  const doc = await d.documentHistorique.findUniqueOrThrow({
    where: { id: documentId, organizationId: orgId },
    select: { id: true, importId: true, nom: true, cleStockage: true, lecture: true, pages: true, pagesSansTexte: true, texte: true, typeDetecte: true },
  });
  const pages = pagesFacturees(doc);
  await reserver("historique:pages", pages, orgId);
  await alerterPagesHistorique(orgId, pages).catch((e) => journal.warn("[historique] alerte d'enveloppe de pages impossible", e));
  let factureIa = false;
  try {
    let res: Resultat;
    const alertesDoc: Alerte[] = [];
    if (doc.lecture === "TABLEUR") {
      if (!doc.cleStockage) throw new ErreurDocument("Original introuvable au stockage.");
      res = await extraireTableur(await stockage(orgId).get(doc.cleStockage), doc.typeDetecte);
    } else {
      const decoupe = doc.texte ? decouperPages(doc.texte) : null;
      if (decoupe?.tronque) alertesDoc.push({ code: "PAGES_TRONQUEES", message: `Seules les ${PAGES_MAX_SANS_CHOIX} premières pages ont été analysées.` });
      const texte = decoupe ? masquerDonneesPersonnelles(decoupe.texte).texte : null;
      const vision = doc.lecture === "IMAGE" || doc.lecture === "PDF_NUMERISE" || (doc.lecture === "PDF_MIXTE" && (decoupe?.pagesSansTexte.length ?? 0) > 0);
      let images: string[] = [];
      if (vision) {
        if (!doc.cleStockage) throw new ErreurDocument("Original introuvable au stockage.");
        images = await imagesDuDocument(await stockage(orgId).get(doc.cleStockage), doc.lecture ?? "", doc.lecture === "PDF_MIXTE" ? decoupe!.pagesSansTexte : null);
        if ((decoupe?.pagesSansTexte.length ?? doc.pagesSansTexte ?? 0) > PAGES_VISION_MAX) {
          alertesDoc.push({ code: "PAGES_VISION", message: `Seules ${PAGES_VISION_MAX} pages numérisées ont été lues.` });
        }
      }
      if (!texte?.trim() && !images.length) throw new ErreurDocument("Aucun texte lisible et aucune page à lire en image.");
      const format = doc.lecture === "WORD" ? "Word" : doc.lecture === "IMAGE" ? "image" : "PDF";
      const messages = messagesExtraction({ format, typeIndice: doc.typeDetecte, texte: texte?.trim() ? texte : null, images });
      res = await extraireContenu(messages, jetonsSortie(pages), texte, images.length > 0, opts.repli);
    }
    factureIa = res.modeles.length > 0;
    await ecrireExtraction(orgId, doc, res, alertesDoc);
  } catch (e) {
    if (e instanceof ErreurDocument) {
      factureIa ||= e.modele !== null;
      if (!factureIa) await rendre("historique:pages", pages, orgId).catch((x) => journal.warn("[historique] pages non rendues", x));
      await d.documentHistorique.update({
        where: { id: doc.id, organizationId: orgId },
        data: { statut: "ECHEC", raison: e.message.slice(0, 500), modele: e.modele, coutUsd: e.coutUsd || null },
      });
      if (e.coutUsd) await d.importHistorique.update({ where: { id: doc.importId, organizationId: orgId }, data: { coutReelUsd: { increment: e.coutUsd } } });
      return;
    }
    if (!factureIa) await rendre("historique:pages", pages, orgId).catch((x) => journal.warn("[historique] pages non rendues", x));
    throw e;
  }
}

async function ecrireExtraction(orgId: string, doc: { id: string; importId: string; typeDetecte: TypeDocumentHistorique }, res: Resultat, alertesDoc: Alerte[]): Promise<void> {
  const utiles = res.pieces.filter((p) => p.typeDocument !== "HORS_SUJET" && (p.lignes.length > 0 || p.observations.length > 0 || p.total !== null || p.sousTotal !== null));
  const typeIa = res.pieces.find((p) => p.typeDocument !== "INCONNU")?.typeDocument;
  const type = utiles.find((p) => p.typeDocument !== "INCONNU")?.typeDocument ?? (utiles.length ? doc.typeDetecte : typeIa ?? doc.typeDetecte);
  const lignes = utiles.flatMap((p) => p.lignes);
  const confiances = lignes.map((l) => l.confiance).filter((c): c is number => c !== null);
  const nbAlertes = utiles.reduce((n, p) => n + p.alertes.length, 0) + alertesDoc.length;
  const raison = utiles.length
    ? `${utiles.length} pièce(s), ${lignes.length} ligne(s)${nbAlertes ? `, ${nbAlertes} alerte(s) à vérifier` : ""}${res.modeles.length > 1 ? " (repli sur le modèle plus fort)" : ""}.`
    : "Aucun prix ni quantité trouvé : document hors sujet (ignoré).";
  await db(orgId).$transaction(async (tx) => {
    // Relance d'un document : l'extraction précédente (IA) est remplacée ; une extraction faite en code n'existe pas ici.
    await tx.pieceHistorique.deleteMany({ where: { organizationId: orgId, documentId: doc.id } });
    await tx.observationHistorique.deleteMany({ where: { organizationId: orgId, documentId: doc.id } });
    for (const [i, p] of utiles.entries()) {
      await tx.pieceHistorique.create({
        data: {
          organizationId: orgId, documentId: doc.id, typeDocument: p.typeDocument === "INCONNU" ? type : p.typeDocument, source: "IA",
          date: p.date, numero: p.numero, ville: p.ville, region: p.region, typeSoumission: p.typeSoumission, categorie: p.categorie,
          sousTotal: dec(p.sousTotal), tps: dec(p.tps), tvq: dec(p.tvq), total: dec(p.total), acompte: dec(p.acompte),
          issue: p.issue, fournisseur: p.fournisseur, groupe: p.groupe,
          alertes: [...p.alertes, ...(i === 0 ? alertesDoc : [])].length ? ([...p.alertes, ...(i === 0 ? alertesDoc : [])] as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
          lignes: {
            create: p.lignes.map((l, k) => ({
              organizationId: orgId, ordre: k, description: l.description, quantite: dec(l.quantite), uniteBrute: l.uniteBrute,
              unite: normaliserUnite(l.uniteBrute), prixUnitaire: dec(l.prixUnitaire), montant: dec(l.montant),
              nature: l.nature as never, categorie: l.categorie, groupe: l.groupe, heures: dec(l.heures), taux: dec(l.taux), sku: l.sku,
              confiance: l.confiance, origine: l.origine as Prisma.InputJsonValue,
            })),
          },
        },
      });
      for (const o of p.observations) {
        await tx.observationHistorique.create({
          data: {
            organizationId: orgId, documentId: doc.id, tache: o.tache, quantite: dec(o.quantite), unite: o.unite,
            heuresPersonne: dec(o.heuresPersonne), date: o.date, conditions: o.conditions.length ? o.conditions : Prisma.JsonNull,
          },
        });
      }
    }
    await tx.documentHistorique.update({
      where: { id: doc.id, organizationId: orgId },
      data: {
        statut: utiles.length ? "A_REVISER" : "IGNORE", typeDetecte: utiles.length ? type : "HORS_SUJET", raison,
        modele: res.modeles.join(" → ") || null, coutUsd: res.coutUsd || null, nbAlertes: utiles.length ? nbAlertes : 0, aRevoir: false,
        confiance: confiances.length ? Math.round((confiances.reduce((s, c) => s + c, 0) / confiances.length) * 100) / 100 : null,
      },
    });
    if (res.coutUsd) await tx.importHistorique.update({ where: { id: doc.importId, organizationId: orgId }, data: { coutReelUsd: { increment: res.coutUsd } } });
  });
  journal.info(`[historique] document ${doc.id} extrait`, { modeles: res.modeles, coutUsd: res.coutUsd, jetons: res.jetons, pieces: utiles.length, lignes: lignes.length });
}

// ─── Relance d'un document ────────────────────────────────────────────────────

export class RelanceRefusee extends Error {}

/**
 * Relance l'extraction IA d'un document (échec, ignoré ou à réviser extrait par l'IA) : son extraction précédente est
 * effacée, il redevient LU et le lot repart (un seul lot en analyse à la fois). Ses pages sont comptées de nouveau.
 */
export async function relancerDocument(orgId: string, documentId: string): Promise<void> {
  const d = db(orgId);
  const doc = await d.documentHistorique.findUnique({
    where: { id: documentId, organizationId: orgId },
    select: { id: true, importId: true, statut: true, lecture: true, import: { select: { statut: true } }, pieces: { select: { source: true } } },
  });
  if (!doc) throw new RelanceRefusee("Document introuvable.");
  if (!["ECHEC", "IGNORE", "A_REVISER"].includes(doc.statut) || !doc.lecture) throw new RelanceRefusee("Ce document ne peut pas être relancé.");
  if (doc.pieces.some((p) => p.source !== "IA")) throw new RelanceRefusee("Ce document a été lu en code ou corrigé à la main : rien à relancer.");
  if (doc.import.statut === "OUVERT") throw new RelanceRefusee("Le lot n'est pas encore lancé : le document sera analysé au lancement.");
  const autre = await d.importHistorique.findFirst({ where: { organizationId: orgId, statut: { in: ["EN_ATTENTE", "EN_ANALYSE"] }, id: { not: doc.importId } }, select: { nom: true } });
  if (autre) throw new RelanceRefusee(`Un seul lot en analyse à la fois : « ${autre.nom} » n'est pas terminé.`);
  await d.$transaction([
    d.pieceHistorique.deleteMany({ where: { organizationId: orgId, documentId } }),
    d.observationHistorique.deleteMany({ where: { organizationId: orgId, documentId } }),
    d.documentHistorique.update({ where: { id: documentId, organizationId: orgId }, data: { statut: "LU", raison: null, nbAlertes: 0, aRevoir: false, typeDetecte: doc.statut === "IGNORE" ? "INCONNU" : undefined } }),
    ...(["A_REVISER", "TERMINE"].includes(doc.import.statut)
      ? [d.importHistorique.update({ where: { id: doc.importId, organizationId: orgId }, data: { statut: "EN_ATTENTE" } })]
      : []),
  ]);
  await planifierExtraction(orgId, doc.importId);
}

// ─── Points d'entrée H4-H6 ────────────────────────────────────────────────────
