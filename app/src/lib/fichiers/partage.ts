import { ignorerErreur } from "@/lib/journal";
import { randomBytes } from "node:crypto";
import type { DocCategorie, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { prismaDeLigne } from "@/lib/organisation/ligne";
import type { SessionUser } from "@/lib/session";
import { recordAudit } from "@/lib/audit";
import { apercuDe, type Apercu } from "./explorateur";
import { LIBELLE_CATEGORIE, type Categorie } from "./emplacements";
import { urlApp } from "@/lib/config/url-app";

/**
 * Liens de partage PUBLICS (façon galerie client) : un fichier, un dossier libre (avec ses
 * sous-dossiers) ou un client (une section ou tout). Quiconque a le lien voit le contenu, sans
 * compte. Choix à la création : lecture seule (aperçu) ou téléchargement permis ; expiration
 * 30 jours par défaut ; révocable. Création / révocation : bureau seulement, notées au Journal.
 * Les soumissions du CRM ne passent PAS par ici (elles ont leur lien de signature).
 */

export const DUREES = [7, 30, 90, null] as const; // jours ; null = sans fin
export type Cible = { documentId: string } | { folderId: string } | { clientId: string; categorie: Categorie | null };

const estBureau = (u: SessionUser) => u.role === "SUPERADMIN" || u.role === "ADMIN" || u.role === "OFFICE";
export class ErreurPartage extends Error {}

export function urlPartage(jeton: string) {
  const base = urlApp();
  return `${base}/partage/${jeton}`;
}

const wherePartage = (c: Cible): Prisma.PartageFichierWhereInput =>
  "documentId" in c ? { documentId: c.documentId } : "folderId" in c ? { folderId: c.folderId } : { clientId: c.clientId, categorie: c.categorie };

async function nomCible(c: Cible): Promise<string | null> {
  const { db } = await prismaOrg();
  if ("documentId" in c) return (await db.document.findUnique({ where: { id: c.documentId }, select: { nom: true } }))?.nom ?? null;
  if ("folderId" in c) return (await db.folder.findUnique({ where: { id: c.folderId }, select: { nom: true } }))?.nom ?? null;
  const cl = await (await prismaOrg()).db.client.findUnique({ where: { id: c.clientId }, select: { name: true } });
  return cl ? (c.categorie ? `${cl.name} — ${LIBELLE_CATEGORIE[c.categorie]}` : cl.name) : null;
}

export async function creerPartage(user: SessionUser, cible: Cible, opts: { telechargement: boolean; jours: number | null }) {
  if (!estBureau(user)) throw new ErreurPartage("Seul le bureau peut créer un lien public.");
  if (!(DUREES as readonly (number | null)[]).includes(opts.jours)) throw new ErreurPartage("Durée invalide.");
  const nom = await nomCible(cible);
  if (!nom) throw new ErreurPartage("Élément introuvable.");
  const { db, orgId } = await prismaOrg();
  const p = await db.partageFichier.create({
    data: {
      organizationId: orgId,
      jeton: randomBytes(24).toString("base64url"),
      ...("documentId" in cible ? { documentId: cible.documentId } : "folderId" in cible ? { folderId: cible.folderId } : { clientId: cible.clientId, categorie: cible.categorie }),
      telechargement: !!opts.telechargement,
      expireLe: opts.jours ? new Date(Date.now() + opts.jours * 86_400_000) : null,
      creeParId: user.id,
    },
  });
  await recordAudit({
    entityType: "USER", entityId: p.id, action: "CREATE", user,
    summary: `Partage public — lien créé : « ${nom} » (${p.telechargement ? "téléchargement permis" : "lecture seule"}, ${opts.jours ? `${opts.jours} j` : "sans fin"})`,
  });
  return p;
}

export interface LienPartage {
  id: string; url: string; nom: string; telechargement: boolean; expireLe: string | null; expire: boolean; vues: number; derniereVueLe: string | null; creePar: string | null; createdAt: string;
}
const selLien = {
  id: true, jeton: true, telechargement: true, expireLe: true, vues: true, derniereVueLe: true, createdAt: true, categorie: true,
  creePar: { select: { name: true } }, document: { select: { nom: true } }, folder: { select: { nom: true } }, client: { select: { name: true } },
} satisfies Prisma.PartageFichierSelect;
function versLien(p: Prisma.PartageFichierGetPayload<{ select: typeof selLien }>): LienPartage {
  const nom = p.document?.nom ?? p.folder?.nom ?? (p.client ? (p.categorie ? `${p.client.name} — ${LIBELLE_CATEGORIE[p.categorie as Categorie]}` : p.client.name) : "?");
  return {
    id: p.id, url: urlPartage(p.jeton), nom, telechargement: p.telechargement,
    expireLe: p.expireLe?.toISOString() ?? null, expire: !!p.expireLe && p.expireLe < new Date(),
    vues: p.vues, derniereVueLe: p.derniereVueLe?.toISOString() ?? null, creePar: p.creePar?.name ?? null, createdAt: p.createdAt.toISOString(),
  };
}

/** Liens non révoqués (expirés compris, signalés) — d'une cible, ou tous. */
export async function listerPartages(user: SessionUser, cible?: Cible): Promise<LienPartage[]> {
  if (!estBureau(user)) return [];
  const { db } = await prismaOrg();
  const r = await db.partageFichier.findMany({
    where: { revoqueLe: null, ...(cible ? wherePartage(cible) : {}) },
    select: selLien, orderBy: { createdAt: "desc" }, take: 300,
  });
  return r.map(versLien);
}

export async function revoquerPartage(user: SessionUser, id: string) {
  if (!estBureau(user)) throw new ErreurPartage("Non autorisé.");
  const { db } = await prismaOrg();
  const p = await db.partageFichier.findFirst({ where: { id, revoqueLe: null }, select: selLien });
  if (!p) throw new ErreurPartage("Lien introuvable.");
  await db.partageFichier.update({ where: { id }, data: { revoqueLe: new Date() } });
  await recordAudit({ entityType: "USER", entityId: id, action: "UPDATE", user, summary: `Partage public — lien révoqué : « ${versLien(p).nom} »` });
}

// ── Côté public ────────────────────────────────────────────────────────────────

/**
 * Le lien est valide (existe, non révoqué, non expiré) ? Sinon null — la page dit seulement « lien invalide ».
 * Sans session : l'organisation est celle de la ligne trouvée par le jeton (étape 7, lot 4) ; tout le reste de
 * la page (dossiers, fichiers, vues) se lit dans p.organizationId.
 */
export async function resoudrePartage(jeton: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(jeton)) return null;
  const o = await prismaDeLigne("PartageFichier", "jeton", jeton);
  if (!o) return null;
  const p = await o.db.partageFichier.findUnique({ where: { jeton }, include: { folder: true, client: { select: { id: true, name: true } }, document: true } });
  if (!p || p.revoqueLe || (p.expireLe && p.expireLe < new Date())) return null;
  return p;
}
type Partage = NonNullable<Awaited<ReturnType<typeof resoudrePartage>>>;

/** Sous-dossiers d'un dossier partagé (tous les descendants), pour vérifier qu'on reste dedans. */
async function descendants(racine: string, orgId: string) {
  const tous = await prismaPourOrg(prisma, orgId).folder.findMany({ select: { id: true, parentId: true, nom: true } });
  const ids = new Set([racine]);
  let ajout = true;
  while (ajout) {
    ajout = false;
    for (const f of tous) if (f.parentId && ids.has(f.parentId) && !ids.has(f.id)) { ids.add(f.id); ajout = true; }
  }
  return { ids, tous };
}

/** Fichiers couverts par le lien (dossier : le sous-dossier demandé, s'il est bien dedans). */
async function whereDocs(p: Partage, sousDossier: string | null): Promise<Prisma.DocumentWhereInput | null> {
  if (p.documentId) return { id: p.documentId };
  if (p.folderId) {
    if (!sousDossier) return { folderId: p.folderId };
    const { ids } = await descendants(p.folderId, p.organizationId);
    return ids.has(sousDossier) ? { folderId: sousDossier } : null;
  }
  if (p.clientId) {
    const duClient: Prisma.DocumentWhereInput = { OR: [{ clientId: p.clientId }, { project: { clientId: p.clientId } }, { lead: { clientId: p.clientId } }] };
    return p.categorie ? { AND: [duClient, { categorie: p.categorie as DocCategorie }] } : duClient;
  }
  return null;
}

export interface ContenuPublic {
  titre: string;
  telechargement: boolean;
  expireLe: string | null;
  fil: { nom: string; dossier: string | null }[];
  dossiers: { id: string; nom: string }[];
  fichiers: { id: string; nom: string; taille: number | null; apercu: Apercu; date: string }[];
}

export async function contenuPublic(p: Partage, sousDossier: string | null): Promise<ContenuPublic | null> {
  const where = await whereDocs(p, sousDossier);
  if (!where) return null;
  const fichiers = await prismaPourOrg(prisma, p.organizationId).document.findMany({ where, select: { id: true, nom: true, type: true, taille: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 1000 });
  let dossiers: { id: string; nom: string }[] = [];
  let fil: ContenuPublic["fil"] = [];
  let titre = p.document?.nom ?? p.client?.name ?? p.folder?.nom ?? "Fichiers partagés";
  if (p.clientId && p.categorie) titre = `${p.client!.name} — ${LIBELLE_CATEGORIE[p.categorie as Categorie]}`;
  if (p.folderId) {
    const { tous } = await descendants(p.folderId, p.organizationId);
    const courant = sousDossier ?? p.folderId;
    dossiers = tous.filter((f) => f.parentId === courant).map((f) => ({ id: f.id, nom: f.nom })).sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
    const parId = new Map(tous.map((f) => [f.id, f]));
    for (let c: string | null = courant, i = 0; c && i < 20; i++) {
      const f = parId.get(c);
      if (!f) break;
      fil.unshift({ nom: f.nom, dossier: f.id === p.folderId ? null : f.id });
      if (f.id === p.folderId) break;
      c = f.parentId;
    }
  } else fil = [{ nom: titre, dossier: null }];
  return {
    titre,
    telechargement: p.telechargement,
    expireLe: p.expireLe?.toISOString() ?? null,
    fil,
    dossiers,
    fichiers: fichiers.map((d) => ({ id: d.id, nom: d.nom, taille: d.taille, apercu: apercuDe(d.type, d.nom), date: d.createdAt.toISOString() })),
  };
}

/** Un fichier demandé par la page publique appartient-il bien au partage ? */
export async function documentDuPartage(p: Partage, docId: string) {
  const db = prismaPourOrg(prisma, p.organizationId);
  if (p.documentId) return p.documentId === docId ? db.document.findUnique({ where: { id: docId } }) : null;
  const doc = await db.document.findUnique({ where: { id: docId }, include: { project: { select: { clientId: true } }, lead: { select: { clientId: true } } } });
  if (!doc) return null;
  if (p.folderId) return doc.folderId && (await descendants(p.folderId, p.organizationId)).ids.has(doc.folderId) ? doc : null;
  if (p.clientId) {
    const client = doc.clientId ?? doc.project?.clientId ?? doc.lead?.clientId;
    return client === p.clientId && (!p.categorie || doc.categorie === p.categorie) ? doc : null;
  }
  return null;
}

/** Compte une visite de la page (pas chaque image). Ne bloque jamais l'affichage. */
export async function compterVue(id: string, orgId: string) {
  await prismaPourOrg(prisma, orgId).partageFichier.update({ where: { id }, data: { vues: { increment: 1 }, derniereVueLe: new Date() } }).catch(ignorerErreur("fichiers/partage"));
}
