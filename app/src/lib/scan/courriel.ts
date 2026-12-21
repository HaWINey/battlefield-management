/**
 * Scanner de factures — FACTURES REÇUES PAR COURRIEL (2026-12-17) : les courriels de la boîte de l'entreprise que le
 * classement par libellés (lib/classement-courriel.ts) a marqués « Facture » entrent tout seuls dans la file des reçus
 * à valider (lib/scan/file.ts, origine COURRIEL).
 *
 * Chaque passage (cron du classement, /api/worker/classement-courriel, juste APRÈS le classement) :
 *  - UN seul appel de liste Gmail (libellé Facture, reçus depuis l'activation, 7 derniers jours), puis lecture des seuls
 *    messages pas encore traités (quota Gmail partagé avec tout le CRM) ;
 *  - chaque pièce jointe PDF ou image est archivée comme Document (« Reçu — <nom du fichier> », comme la route de scan)
 *    et déposée ; sans pièce jointe, un corps qui ressemble à une facture (montant + « facture » / « invoice » / « reçu »)
 *    est déposé comme texte ;
 *  - jamais un courriel envoyé par l'entreprise elle-même, ni celui d'un client, d'un lead ou d'un partenaire connu ;
 *    pièces de plus de 25 Mo et images de moins de 20 Ko (logos de signature) ignorées ; 20 dépôts par passage au plus.
 *  - On ne fait QUE lire : aucun courriel envoyé, marqué lu, déplacé, étiqueté ni supprimé.
 *
 * Idempotence stricte : l'id Gmail du message est réservé dans MessageTraite (canal SCAN_COURRIEL, unique par
 * organisation + canal + refId) DANS la même transaction que les dépôts : un message n'est déposé qu'une fois ; un échec
 * annule la réservation et le message est repris au passage suivant. Les messages écartés sont aussi réservés (pas relus).
 *
 * Réglage `scan:courriel:actif` ("1" / "0") ; absent = actif pour l'opératrice si sa boîte Gmail est connectée.
 * `scan:courriel:depuis` (ms) : seuls les courriels reçus après l'activation sont déposés (pas de rattrapage des
 * factures déjà saisies à la main).
 */
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { gmail_v1 } from "googleapis";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { journal } from "@/lib/journal";
import { reglagesDe } from "@/lib/reglages";
import { getTokens } from "@/lib/gmail";
import { estOperatrice } from "@/lib/courriel/boite";
import { nouvelleCle, stockage } from "@/lib/storage";
import { chargerAnnuaire, gmailClient, lireCourriel, type Annuaire, type Libelle } from "@/lib/classement-courriel";
import { deposerRecu } from "./file";

export const CLE_ACTIF = "scan:courriel:actif";
export const CLE_DEPUIS = "scan:courriel:depuis";
/** Canal de MessageTraite qui garde les ids Gmail déjà traités par ce scanneur (distinct des canaux de la boîte « À répondre »). */
export const CANAL_TRAITE = "SCAN_COURRIEL";
/** Libellé exact posé par le classement (lib/classement-courriel.ts, LIBELLES). */
export const LIBELLE_FACTURE: Libelle = "Facture";
export const DEPOTS_PAR_PASSAGE = 20;
/** Plafond de dépôts par 24 h : ces reçus n'ont pas de déposant, donc le plafond d'appels IA par personne ne les compte pas. */
export const DEPOTS_PAR_JOUR = 60;
export const MAX_OCTETS = 25 * 1024 * 1024;
export const MIN_OCTETS_IMAGE = 20 * 1024;
/** Identifiants rendus par l'unique appel de liste d'un passage. */
const MAX_LISTE = 100;
/** Au-delà, plus de nouveau message dans ce passage (la route a 120 s, le classement passe avant). */
const BUDGET_MS = 50_000;

// ───────────────────────── Code PUR ─────────────────────────

export interface PartieFichier {
  nom: string;
  mime: string;
  taille: number;
  attachmentId: string;
}

const TYPES_PAR_EXTENSION: Record<string, string> = {
  ".pdf": "application/pdf", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp",
  ".heic": "image/heic", ".heif": "image/heif", ".tif": "image/tiff", ".tiff": "image/tiff",
};

/** Type à archiver pour une pièce jointe (PDF ou image), null si ce n'est ni l'un ni l'autre. PUR. */
export function typeFichier(nom: string, mime: string): string | null {
  const m = (mime || "").toLowerCase().split(";")[0].trim();
  if (m === "application/pdf") return m;
  if (m.startsWith("image/")) {
    if (m === "image/svg+xml") return null; // logo vectoriel, jamais un reçu
    return m === "image/jpg" ? "image/jpeg" : m;
  }
  // Pièce envoyée en application/octet-stream : l'extension décide.
  return TYPES_PAR_EXTENSION[path.extname(nom || "").toLowerCase()] ?? null;
}

/** Pièces jointes à déposer (PDF / images dans les limites) et celles écartées, avec la raison. PUR. */
export function piecesRetenues(parties: PartieFichier[]): { retenues: (PartieFichier & { type: string })[]; ignorees: { nom: string; raison: string }[] } {
  const retenues: (PartieFichier & { type: string })[] = [];
  const ignorees: { nom: string; raison: string }[] = [];
  for (const p of parties) {
    const type = typeFichier(p.nom, p.mime);
    if (!type) ignorees.push({ nom: p.nom, raison: "ni PDF ni image" });
    else if (p.taille > MAX_OCTETS) ignorees.push({ nom: p.nom, raison: "plus de 25 Mo" });
    else if (type.startsWith("image/") && p.taille < MIN_OCTETS_IMAGE) ignorees.push({ nom: p.nom, raison: "image de moins de 20 Ko (logo de signature)" });
    else retenues.push({ ...p, type });
  }
  return { retenues, ignorees };
}

const MOT_FACTURE = /\b(factures?|invoices?|re[çc]us?|receipts?)\b/i;
const MONTANT =
  /(\$\s?\d{1,3}(?:[  ,]?\d{3})*[.,]\d{2}\b)|(\b\d{1,3}(?:[  ,]?\d{3})*[.,]\d{2}\s?\$)|(\b(?:total|montant|amount|solde|balance)\b[^\d\n]{0,25}\d+[.,]\d{2}\b)/i;

/** Corps de courriel qui ressemble à une facture : un montant ET « facture » / « invoice » / « reçu ». PUR. */
export function estCorpsFacture(texte: string): boolean {
  return MOT_FACTURE.test(texte) && MONTANT.test(texte);
}

/** Expéditeur et objet, rangés dans `noteTerrain` du reçu (affichés dans la file). PUR. */
export function noteCourriel(expediteur: string, sujet: string): string {
  const de = expediteur.replace(/"/g, "").replace(/\s+/g, " ").trim().slice(0, 200) || "expéditeur inconnu";
  const objet = sujet.replace(/\s+/g, " ").trim().slice(0, 300);
  return objet ? `De : ${de} · Objet : ${objet}` : `De : ${de}`;
}

/** Requête de l'unique appel de liste : libellé Facture, reçus (jamais les nôtres), depuis l'activation. PUR. */
export function requeteGmail(depuisMs: number): string {
  return `label:${LIBELLE_FACTURE} -in:sent -from:me -in:spam -in:trash -in:drafts newer_than:7d after:${Math.floor(depuisMs / 1000)}`;
}

type Partie = gmail_v1.Schema$MessagePart;

/** Pièces jointes d'un message Gmail complet (format "full"). PUR. */
export function partiesFichiers(payload: Partie | null | undefined): PartieFichier[] {
  const out: PartieFichier[] = [];
  const parcourir = (p: Partie) => {
    if (p.filename && p.body?.attachmentId) {
      out.push({ nom: p.filename, mime: p.mimeType ?? "", taille: p.body.size ?? 0, attachmentId: p.body.attachmentId });
    }
    for (const s of p.parts ?? []) parcourir(s);
  };
  if (payload) parcourir(payload);
  return out;
}

const decoder = (d?: string | null) => (d ? Buffer.from(d, "base64url").toString("utf8") : "");

/** Texte du message (text/plain d'abord, sinon HTML sans balises), retours à la ligne gardés. PUR. */
export function corpsCourriel(payload: Partie | null | undefined): string {
  if (!payload) return "";
  const parties: Partie[] = [];
  const parcourir = (p: Partie) => {
    parties.push(p);
    for (const s of p.parts ?? []) parcourir(s);
  };
  parcourir(payload);
  const sansFichier = parties.filter((p) => !p.filename && p.body?.data);
  const brut = sansFichier.find((p) => p.mimeType === "text/plain");
  if (brut) return decoder(brut.body?.data).replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  const html = sansFichier.find((p) => p.mimeType === "text/html");
  return decoder(html?.body?.data)
    .replace(/<(style|script|head)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
}

// ───────────────────────── Réglage ─────────────────────────

/** Actif pour cette organisation ? Opératrice seulement (boîte info@ de Exemple, module 13 R1). */
export async function scanCourrielActif(orgId: string): Promise<boolean> {
  if (!estOperatrice(orgId)) return false;
  const v = await reglagesDe(orgId).lire(CLE_ACTIF);
  if (v !== null) return v === "1";
  return (await getTokens(orgId)) !== null;
}

/** Active / coupe le scan des factures reçues par courriel. Activer repart de maintenant (pas de rattrapage). */
export async function activerScanCourriel(orgId: string, actif: boolean): Promise<void> {
  if (!estOperatrice(orgId)) throw new Error("Le scan des factures reçues par courriel n'est offert que pour la boîte de l'entreprise opératrice.");
  const reglages = reglagesDe(orgId);
  if (actif) await reglages.ecrire(CLE_DEPUIS, String(Date.now()));
  await reglages.ecrire(CLE_ACTIF, actif ? "1" : "0");
}

// ───────────────────────── Passage ─────────────────────────

export interface BilanScanCourriel {
  actif: boolean;
  /** Messages nouveaux lus dans ce passage. */
  examines: number;
  /** Reçus déposés dans la file. */
  deposes: number;
  /** Messages écartés (envoyés par nous, client / lead, pas une facture…), marqués traités. */
  ecartes: number;
  erreurs: number;
}

type Db = ReturnType<typeof prismaPourOrg>;

async function marquerTraite(db: Db, orgId: string, gmailId: string): Promise<void> {
  await db.messageTraite.createMany({ data: [{ organizationId: orgId, canal: CANAL_TRAITE, refId: gmailId }], skipDuplicates: true });
}

/** Un message : "plein" = pas assez de place dans ce passage (repris au suivant), sinon le nombre de reçus déposés. */
async function traiterMessage(
  gmail: gmail_v1.Gmail,
  db: Db,
  orgId: string,
  gmailId: string,
  o: { annuaire: Annuaire; depuisMs: number; place: number },
): Promise<number | "plein"> {
  const { data: m } = await gmail.users.messages.get({ userId: "me", id: gmailId, format: "full" });
  const c = lireCourriel(m);
  const recuMs = Number(m.internalDate ?? 0);
  const an = o.annuaire;
  const ecarte =
    (recuMs > 0 && recuMs < o.depuisMs) || // after: est au jour près chez Gmail
    c.envoye || // envoyé par l'entreprise elle-même (libellé SENT ou nos domaines)
    an.clients.has(c.de) || an.leads.has(c.de) || an.partenaires.has(c.de);
  if (ecarte) {
    await marquerTraite(db, orgId, gmailId);
    return 0;
  }

  const expediteur = m.payload?.headers?.find((h) => h.name?.toLowerCase() === "from")?.value ?? c.de;
  const note = noteCourriel(expediteur, c.sujet);
  const { retenues } = piecesRetenues(partiesFichiers(m.payload));
  if (retenues.length > o.place && o.place < DEPOTS_PAR_PASSAGE) return "plein";
  if (retenues.length > DEPOTS_PAR_PASSAGE) journal.warn(`[scan-courriel] ${gmailId} : ${retenues.length} pièces jointes, seules les ${DEPOTS_PAR_PASSAGE} premières sont déposées.`);

  // Fichiers rangés dans le stockage AVANT la transaction (un échec ici : rien de réservé, repris au passage suivant).
  const fichiers: { nom: string; type: string; cle: string; taille: number }[] = [];
  for (const p of retenues.slice(0, DEPOTS_PAR_PASSAGE)) {
    const r = await gmail.users.messages.attachments.get({ userId: "me", messageId: gmailId, id: p.attachmentId });
    if (!r.data.data) continue;
    const buffer = Buffer.from(r.data.data, "base64url");
    if (buffer.length > MAX_OCTETS || buffer.length === 0) continue;
    const ext = path.extname(p.nom) || (p.type === "application/pdf" ? ".pdf" : ".jpg");
    const cle = await nouvelleCle(`${randomUUID()}${ext}`, orgId);
    await stockage(orgId).put(cle, buffer, p.type);
    fichiers.push({ nom: p.nom.slice(0, 200), type: p.type, cle, taille: buffer.length });
  }

  let texte: string | null = null;
  if (!fichiers.length) {
    const corps = corpsCourriel(m.payload);
    if (!estCorpsFacture(`${c.sujet}\n${corps}`)) {
      await marquerTraite(db, orgId, gmailId);
      return 0;
    }
    texte = `${note.replace(" · ", "\n")}\n\n${corps}`.slice(0, 50_000);
  }

  return db.$transaction(async (tx) => {
    // Réservation de l'id Gmail : déjà là (autre passage) → rien n'est déposé.
    const pris = await tx.messageTraite.createMany({ data: [{ organizationId: orgId, canal: CANAL_TRAITE, refId: gmailId }], skipDuplicates: true });
    if (pris.count === 0) return 0;
    if (texte) {
      await deposerRecu(tx, orgId, {
        documentId: null, texte, nomFichier: null, typeFichier: "text/plain", origine: "COURRIEL", soumisParId: null, noteTerrain: note,
      });
      return 1;
    }
    for (const f of fichiers) {
      const doc = await tx.document.create({
        data: { organizationId: orgId, nom: `Reçu — ${f.nom}`, cheminFichier: f.cle, type: f.type, taille: f.taille, uploadedById: null },
      });
      await deposerRecu(tx, orgId, {
        documentId: doc.id, texte: null, nomFichier: f.nom, typeFichier: f.type, origine: "COURRIEL", soumisParId: null, noteTerrain: note,
      });
    }
    return fichiers.length;
  });
}

/**
 * Passage du scanneur dans l'organisation active (appelé par tacheOperatrice). Ne lève pas pour un message en erreur :
 * il est compté et repris au passage suivant ; un quota Gmail atteint arrête le passage.
 */
export async function scannerCourrielsFactures(): Promise<BilanScanCourriel> {
  const orgId = await getOrgId();
  const bilan: BilanScanCourriel = { actif: false, examines: 0, deposes: 0, ecartes: 0, erreurs: 0 };
  if (!(await scanCourrielActif(orgId))) return bilan;
  bilan.actif = true;

  const reglages = reglagesDe(orgId);
  await reglages.creerSiAbsent(CLE_DEPUIS, String(Date.now()));
  const depuisMs = Number(await reglages.lire(CLE_DEPUIS)) || Date.now();
  const db = prismaPourOrg(prisma, orgId);
  const gmail = await gmailClient();

  // Un seul appel de liste par passage (Gmail rend du plus récent au plus ancien).
  const { data } = await gmail.users.messages.list({ userId: "me", q: requeteGmail(depuisMs), maxResults: MAX_LISTE });
  const ids = (data.messages ?? []).map((x) => x.id).filter((x): x is string => !!x);
  if (!ids.length) return bilan;
  const deja = await db.messageTraite.findMany({ where: { canal: CANAL_TRAITE, refId: { in: ids } }, select: { refId: true } });
  const vus = new Set(deja.map((d) => d.refId));
  const nouveaux = ids.filter((id) => !vus.has(id)).reverse(); // du plus ancien au plus récent
  if (!nouveaux.length) return bilan;

  const dejaAujourdhui = await db.recuScan.count({ where: { origine: "COURRIEL", creeLe: { gte: new Date(Date.now() - 24 * 3600 * 1000) } } });
  const quotaPassage = Math.min(DEPOTS_PAR_PASSAGE, DEPOTS_PAR_JOUR - dejaAujourdhui);
  if (quotaPassage <= 0) {
    journal.warn(`[scan-courriel] plafond de ${DEPOTS_PAR_JOUR} factures par 24 h atteint : reprise plus tard`);
    return bilan;
  }

  const annuaire = await chargerAnnuaire();
  const debut = Date.now();
  for (const id of nouveaux) {
    if (bilan.deposes >= quotaPassage || Date.now() - debut > BUDGET_MS) break;
    try {
      const r = await traiterMessage(gmail, db, orgId, id, { annuaire, depuisMs, place: quotaPassage - bilan.deposes });
      if (r === "plein") break;
      bilan.examines++;
      if (r > 0) bilan.deposes += r;
      else bilan.ecartes++;
    } catch (e) {
      bilan.erreurs++;
      const msg = (e as Error).message ?? String(e);
      if (/quota|rate limit/i.test(msg)) {
        journal.warn("[scan-courriel] quota Gmail atteint : arrêt du passage, reprise au suivant");
        break;
      }
      journal.error(`[scan-courriel] message ${id} :`, msg);
    }
  }
  if (bilan.deposes) journal.info(`[scan-courriel] ${bilan.deposes} reçu(s) déposé(s) dans la file depuis ${bilan.examines} courriel(s).`);
  return bilan;
}
