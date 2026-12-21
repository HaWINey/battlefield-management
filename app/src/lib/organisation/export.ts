import { createHmac } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Prisma, type PrismaClient, type ScheduledJob } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { journal } from "@/lib/journal";
import { secretsEgaux } from "@/lib/securite/secret";
import { ecrireCsv } from "@/lib/fichiers/csv";
import { EcrivainZip } from "@/lib/export/zip";
import { stockage } from "@/lib/storage";
import { ORG_SCOPED_MODELS, prismaPourOrg } from "./contexte";
import { ORG_OPERATEUR_ID } from "./parametres";
import { urlApp } from "@/lib/config/url-app";

/**
 * Export COMPLET d'une entreprise (module 13 R17) : un ZIP avec
 *   - json/<Modèle>.json et csv/<Modèle>.csv pour CHAQUE table de ORG_SCOPED_MODELS (lues dans l'organisation, RLS),
 *   - membres.json / membres.csv (comptes membres : nom, courriel, rôle — jamais de mot de passe ni de 2FA),
 *   - fichiers/… : tout l'espace de stockage de l'entreprise (« <org>/… »), sauf les caches (.thumbs, .affichage…) et les
 *     exports précédents,
 *   - manifeste.json (comptes par table) et LISEZMOI.txt.
 * Produit par le job EXPORT_ORGANISATION, rangé dans « <org>/.exports/<id>.zip » (hors quota), valable 7 jours.
 * Jamais pour l'organisation opératrice. Secrets retirés (REDACTIONS) : jetons, empreintes, clés de notification.
 */

export const DUREE_EXPORT_MS = 7 * 86_400_000;
export const DOSSIER_EXPORTS = ".exports";
export const cleExport = (orgId: string, exportId: string) => `${orgId}/${DOSSIER_EXPORTS}/${exportId}.zip`;

export class ExportRefuse extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExportRefuse";
  }
}

// ── Lien signé du propriétaire (7 jours, lié à SON compte) ─────────────────────────────────────────────────────

const base = () => urlApp();
const signer = (exportId: string, userId: string, exp: number) =>
  createHmac("sha256", process.env.AUTH_SECRET ?? "").update(`export-organisation:${exportId}:${userId}:${exp}`).digest("hex");

/** Jeton « <exp>.<userId>.<signature> » du lien de téléchargement d'un propriétaire. */
export function jetonExport(exportId: string, userId: string, exp: number): string {
  return `${exp}.${userId}.${signer(exportId, userId, exp)}`;
}

/** Jeton valide et non expiré → le compte auquel il a été remis ; sinon null. */
export function verifierJetonExport(exportId: string, jeton: string, maintenant = Date.now()): { userId: string; exp: number } | null {
  const m = /^(\d{10,16})\.([A-Za-z0-9_-]{5,64})\.([0-9a-f]{64})$/.exec(jeton ?? "");
  if (!m) return null;
  const exp = Number(m[1]);
  if (!Number.isFinite(exp) || exp <= maintenant) return null;
  if (!secretsEgaux(signer(exportId, m[2], exp), m[3])) return null;
  return { userId: m[2], exp };
}

export const lienExportProprietaire = (exportId: string, userId: string, exp: number) => `${base()}/export/${exportId}/${jetonExport(exportId, userId, exp)}`;

// ── Sérialisation ────────────────────────────────────────────────────────────────────────────────────────────

const MODELES = new Map(Prisma.dmmf.datamodel.models.map((m) => [m.name, m]));
const delegue = (m: string) => m.charAt(0).toLowerCase() + m.slice(1);

/** Champs retirés de l'export (secrets techniques, inutiles à l'entreprise). */
export const REDACTIONS: Record<string, readonly string[]> = {
  JetonActivation: ["empreinte"],
  PushAbonnement: ["p256dh", "auth", "endpoint"],
  CleApi: ["empreinte"],
};
/** Réglages dont la valeur est un secret (jetons OAuth chiffrés de la boîte courriel, clés…). */
export const REGLAGE_SECRET = /(token|jeton|secret|boite|oauth|password|mot.?de.?passe|cle.?api|api.?key)/i;

export function champsExportes(modele: string): string[] {
  const m = MODELES.get(modele);
  if (!m) return [];
  return m.fields.filter((f) => f.kind === "scalar" || f.kind === "enum").map((f) => f.name);
}

function cleTri(modele: string): Record<string, "asc">[] {
  const m = MODELES.get(modele)!;
  const pk = m.primaryKey?.fields?.length ? [...m.primaryKey.fields] : m.fields.filter((f) => f.isId).map((f) => f.name);
  return pk.map((c) => ({ [c]: "asc" as const }));
}

export function valeurExport(v: unknown): unknown {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "bigint") return v.toString();
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return Buffer.from(v).toString("base64");
  if (v instanceof Prisma.Decimal) return v.toString();
  return v;
}

const texteCsv = (v: unknown): string => {
  const x = valeurExport(v);
  if (x === null) return "";
  if (typeof x === "object") return JSON.stringify(x);
  return String(x);
};

export function nettoyerLigne(modele: string, ligne: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const retires = REDACTIONS[modele] ?? [];
  for (const c of champsExportes(modele)) {
    let v = ligne[c];
    if (retires.includes(c) && v != null) v = "[retiré]";
    if (modele === "AppSetting" && c === "value" && REGLAGE_SECRET.test(String(ligne.key ?? ""))) v = "[retiré]";
    out[c] = valeurExport(v);
  }
  return out;
}

const PAGE = 2000;

async function lignesDe(db: PrismaClient, orgId: string, modele: string): Promise<Record<string, unknown>[]> {
  const d = (db as unknown as Record<string, { findMany: (a: unknown) => Promise<Record<string, unknown>[]> }>)[delegue(modele)];
  const toutes: Record<string, unknown>[] = [];
  for (let skip = 0; ; skip += PAGE) {
    const page = await d.findMany({ where: { organizationId: orgId }, orderBy: cleTri(modele), skip, take: PAGE });
    toutes.push(...page.map((l) => nettoyerLigne(modele, l)));
    if (page.length < PAGE) break;
  }
  return toutes;
}

/** Fichier du stockage exporté ? (caches dérivés et exports précédents exclus) */
export function fichierExportable(orgId: string, cle: string): boolean {
  const prefixe = `${orgId}/`;
  if (!cle.startsWith(prefixe)) return false;
  const rel = cle.slice(prefixe.length);
  return !rel.split("/").some((s) => s.startsWith("."));
}

export interface BilanExport {
  tables: number;
  lignes: number;
  fichiers: number;
  taille: number;
  cle: string;
  comptes: Record<string, number>;
}

/** Produit le ZIP de l'entreprise et le range dans son espace (hors quota). N'écrit rien d'autre. */
export async function produireExport(orgId: string, exportId: string, maintenant = new Date()): Promise<BilanExport> {
  if (orgId === ORG_OPERATEUR_ID) throw new ExportRefuse("L'organisation opératrice ne s'exporte pas par la console.");
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { id: true, nom: true, statut: true, estOperateur: true, createdAt: true } });
  if (!org || org.estOperateur) throw new ExportRefuse("Entreprise introuvable.");
  const db = prismaPourOrg(prisma, orgId);
  const dossier = await mkdtemp(path.join(os.tmpdir(), "export-org-"));
  const cheminZip = path.join(dossier, "export.zip");
  try {
    const zip = await EcrivainZip.ouvrir(cheminZip, maintenant);
    const comptes: Record<string, number> = {};
    let lignes = 0;
    for (const modele of ORG_SCOPED_MODELS) {
      const l = await lignesDe(db, orgId, modele);
      comptes[modele] = l.length;
      lignes += l.length;
      const champs = champsExportes(modele);
      await zip.ajouterTampon(`json/${modele}.json`, JSON.stringify(l, null, 1));
      await zip.ajouterTampon(`csv/${modele}.csv`, ecrireCsv([champs, ...l.map((x) => champs.map((c) => texteCsv(x[c])))]));
    }
    // Membres (tables de la plateforme : Membership + User) — identité et rôle seulement.
    const membres = await prisma.membership.findMany({
      where: { organizationId: orgId },
      select: { role: true, actif: true, createdAt: true, user: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: "asc" },
    });
    const m = membres.map((x) => ({ id: x.user.id, nom: x.user.name, courriel: x.user.email, role: x.role, actif: x.actif, depuis: x.createdAt.toISOString() }));
    await zip.ajouterTampon("membres.json", JSON.stringify(m, null, 1));
    await zip.ajouterTampon("membres.csv", ecrireCsv([["id", "nom", "courriel", "role", "actif", "depuis"], ...m.map((x) => [x.id, x.nom, x.courriel, x.role, String(x.actif), x.depuis])]));
    // Fichiers de l'espace de stockage.
    const st = stockage(orgId, { sansQuota: true });
    const liste = (await st.list(`${orgId}/`)).filter((e) => fichierExportable(orgId, e.cle)).sort((a, b) => a.cle.localeCompare(b.cle));
    for (const e of liste) {
      const local = await st.versFichierLocal(e.cle);
      try {
        await zip.ajouterFichier(`fichiers/${e.cle.slice(orgId.length + 1)}`, local.chemin, new Date(e.modifieLeMs));
      } finally {
        await local.nettoyer();
      }
    }
    const manifeste = {
      format: "battlefield-export-1",
      organisation: { id: org.id, nom: org.nom, statut: org.statut, creeeLe: org.createdAt.toISOString() },
      exporteLe: maintenant.toISOString(),
      tables: comptes,
      lignes,
      fichiers: liste.length,
      secretsRetires: { ...REDACTIONS, AppSetting: ["value (réglages secrets)"] },
    };
    await zip.ajouterTampon("manifeste.json", JSON.stringify(manifeste, null, 1));
    await zip.ajouterTampon(
      "LISEZMOI.txt",
      `Export complet de « ${org.nom} » — ${maintenant.toISOString()}\r\n\r\n` +
        `json/ : une liste JSON par table (toutes les lignes de l'entreprise).\r\n` +
        `csv/ : les mêmes tables en CSV (séparateur « ; », UTF-8, s'ouvre dans Excel).\r\n` +
        `fichiers/ : documents, photos et PDF de l'entreprise, avec leur chemin interne.\r\n` +
        `membres.* : comptes ayant accès à l'entreprise.\r\n` +
        `manifeste.json : nombre de lignes par table. Les secrets techniques (jetons, clés) sont retirés.\r\n`,
    );
    const taille = await zip.fermer();
    const cle = cleExport(orgId, exportId);
    await st.putFichier(cle, cheminZip, "application/zip", { deplacer: true });
    return { tables: ORG_SCOPED_MODELS.length, lignes, fichiers: liste.length, taille, cle, comptes };
  } finally {
    await rm(dossier, { recursive: true, force: true }).catch(() => undefined);
  }
}

// ── Demande, jobs ────────────────────────────────────────────────────────────────────────────────────────────

/** Demande d'export (console) : ligne ExportOrganisation + job EXPORT_ORGANISATION immédiat. */
export async function demanderExport(orgId: string, par: { id: string; name?: string | null; email?: string | null }, motif: string | null, maintenant = new Date()): Promise<string> {
  if (orgId === ORG_OPERATEUR_ID) throw new ExportRefuse("L'organisation opératrice ne s'exporte pas par la console.");
  const db = prismaPourOrg(prisma, orgId);
  const e = await db.exportOrganisation.create({
    data: { organizationId: orgId, demandeParId: par.id, demandeParNom: (par.name ?? par.email ?? "—").slice(0, 200), motif: motif?.slice(0, 500) ?? null },
    select: { id: true },
  });
  await db.scheduledJob.create({ data: { organizationId: orgId, type: "EXPORT_ORGANISATION", runAt: maintenant, payload: { exportId: e.id } } });
  return e.id;
}

/** Propriétaires d'une entreprise : membres ADMIN actifs (hors personnel de la plateforme). */
export async function proprietaires(orgId: string) {
  const m = await prisma.membership.findMany({
    where: { organizationId: orgId, role: "ADMIN", actif: true, user: { active: true, platformRole: null } },
    select: { user: { select: { id: true, name: true, email: true } } },
  });
  return m.map((x) => x.user);
}

/** Job EXPORT_ORGANISATION : produit le ZIP, prévoit son expiration, avise les propriétaires (lien signé 7 jours). */
export async function traiterExportOrganisation(job: ScheduledJob, maintenant = new Date()): Promise<string | void> {
  const exportId = String((job.payload as { exportId?: unknown } | null)?.exportId ?? "");
  const orgId = job.organizationId;
  const db = prismaPourOrg(prisma, orgId);
  const pris = await db.exportOrganisation.updateMany({ where: { id: exportId, statut: { in: ["EN_ATTENTE", "EN_COURS"] } }, data: { statut: "EN_COURS" } });
  if (pris.count !== 1) return "abandonne";
  try {
    const b = await produireExport(orgId, exportId, maintenant);
    const expireLe = new Date(maintenant.getTime() + DUREE_EXPORT_MS);
    await db.exportOrganisation.update({
      where: { id: exportId },
      data: { statut: "PRET", cle: b.cle, taille: BigInt(b.taille), nbTables: b.tables, nbLignes: b.lignes, nbFichiers: b.fichiers, termineLe: new Date(), expireLe, erreur: null },
    });
    await db.scheduledJob.create({ data: { organizationId: orgId, type: "EXPIRATION_EXPORT", runAt: expireLe, payload: { exportId } } });
    await aviserProprietaires(orgId, exportId, expireLe).catch((e) => journal.error("[export] avis aux propriétaires impossible", e));
  } catch (e) {
    journal.error(`[export] ${exportId} (${orgId}) en échec`, e);
    await db.exportOrganisation.update({ where: { id: exportId }, data: { statut: "ECHEC", erreur: (e as Error).message?.slice(0, 500) ?? "erreur", termineLe: new Date() } });
    const { alerterBug } = await import("@/lib/notify-admin");
    await alerterBug("export-organisation", `Export de l'entreprise ${orgId} en échec : ${(e as Error).message?.slice(0, 140)}`).catch(() => undefined);
  }
}

async function aviserProprietaires(orgId: string, exportId: string, expireLe: Date): Promise<void> {
  const [org, gens] = await Promise.all([prisma.organization.findUnique({ where: { id: orgId }, select: { nom: true } }), proprietaires(orgId)]);
  const { sendEmailPlateforme } = await import("@/lib/gmail");
  const { courrielExport } = await import("./export-courriel");
  const { EXPEDITEUR_PLATEFORME } = await import("./invitation-courriel");
  for (const u of gens) {
    const c = courrielExport({ nom: u.name, organisation: org?.nom ?? "", lien: lienExportProprietaire(exportId, u.id, expireLe.getTime()), expireLe });
    await sendEmailPlateforme({ to: u.email, subject: c.subject, text: c.text, html: c.html, fromName: EXPEDITEUR_PLATEFORME }).catch((e) =>
      journal.error(`[export] courriel au propriétaire ${u.id} non envoyé`, e),
    );
  }
}

/** Job EXPIRATION_EXPORT : efface le ZIP (7 jours) ; la ligne reste (statut EXPIRE) pour l'historique. */
export async function traiterExpirationExport(job: ScheduledJob): Promise<void> {
  const exportId = String((job.payload as { exportId?: unknown } | null)?.exportId ?? "");
  const orgId = job.organizationId;
  const db = prismaPourOrg(prisma, orgId);
  const e = await db.exportOrganisation.findUnique({ where: { id: exportId }, select: { cle: true, statut: true } });
  if (!e) return;
  if (e.cle) await stockage(orgId, { sansQuota: true }).delete(e.cle).catch((err) => journal.warn(`[export] effacement de ${e.cle} : ${(err as Error).message}`));
  await db.exportOrganisation.update({ where: { id: exportId }, data: { statut: e.statut === "PRET" ? "EXPIRE" : e.statut, cle: null } });
}

/** Export prêt et non expiré (pour le téléchargement), sinon null. */
export async function exportTelechargeable(orgId: string, exportId: string, maintenant = new Date()) {
  const e = await prismaPourOrg(prisma, orgId).exportOrganisation.findUnique({ where: { id: exportId } });
  if (!e || e.organizationId !== orgId || e.statut !== "PRET" || !e.cle || !e.expireLe || e.expireLe <= maintenant) return null;
  return e;
}
