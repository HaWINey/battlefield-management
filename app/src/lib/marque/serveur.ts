/**
 * Image de marque côté serveur (module 13 §7) : fichiers de la marque (logos, icône, polices) rangés au stockage de
 * l'organisation (clé « <orgId>/marque/… », lib/storage) et décrits par un Document ; lecture pour la route publique
 * /api/marque/[org]/[fichier], les PDF et les courriels.
 */
import path from "node:path";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { ORG_OPERATEUR_ID, getIdentite } from "@/lib/organisation/parametres";
import { nouvelleCle, stockage, estIdOrganisation } from "@/lib/storage";
import type { Marque } from "./marque";
import { lirePolice } from "./polices";
import { urlApp } from "@/lib/config/url-app";

export const FICHIERS_MARQUE = ["logo", "logo-sombre", "icone", "police-titres", "police-texte"] as const;
export type FichierMarque = (typeof FICHIERS_MARQUE)[number];
export const estFichierMarque = (v: string): v is FichierMarque => (FICHIERS_MARQUE as readonly string[]).includes(v);

/** Identifiant d'organisation acceptable dans une adresse publique. */
export const estOrgValide = (org: string) => org === ORG_OPERATEUR_ID || estIdOrganisation(org);

/** Document qui porte un fichier de la marque, ou null. */
export function documentDe(m: Marque, f: FichierMarque): string | null {
  switch (f) {
    case "logo": return m.logos.principal;
    case "logo-sombre": return m.logos.sombre;
    case "icone": return m.logos.icone;
    case "police-titres": { const p = lirePolice(m.policeTitres); return p?.type === "fichier" ? p.documentId : null; }
    case "police-texte": { const p = lirePolice(m.policeTexte); return p?.type === "fichier" ? p.documentId : null; }
  }
}

const base = () => urlApp();

/** Adresse publique d'un fichier de la marque (`?v=` = document : un nouveau dépôt contourne les caches). */
export function urlFichierMarque(m: Marque, f: FichierMarque, opts: { absolue?: boolean } = {}): string | null {
  const doc = documentDe(m, f);
  if (!doc || !m.organisationId) return null;
  return `${opts.absolue ? base() : ""}/api/marque/${m.organisationId}/${f}?v=${doc}`;
}

/** Contenu d'un fichier de la marque d'une organisation (null : aucun). */
export async function lireFichierMarque(org: string, f: FichierMarque): Promise<{ contenu: Buffer; type: string } | null> {
  const id = await getIdentite(org);
  const docId = documentDe(id.marque, f);
  if (!docId) return null;
  const doc = await prismaPourOrg(prisma, org).document.findFirst({ where: { id: docId }, select: { cheminFichier: true, type: true } });
  if (!doc) return null;
  const contenu = await stockage(org).get(doc.cheminFichier).catch(() => null);
  return contenu ? { contenu, type: doc.type ?? "application/octet-stream" } : null;
}

/** Dossier « Image de marque » de l'organisation (créé au besoin). */
async function dossierMarque(org: string, userId: string | null): Promise<string> {
  const db = prismaPourOrg(prisma, org);
  const f = await db.folder.findFirst({ where: { nom: "Image de marque", parentId: null, clientId: null, projectId: null, leadId: null }, select: { id: true } });
  if (f) return f.id;
  return (await db.folder.create({ data: { organizationId: org, nom: "Image de marque", createdById: userId } })).id;
}

/** Range un fichier de la marque (guide, logo, police) et crée son Document. Retourne l'id du Document. */
export async function enregistrerFichierMarque(e: {
  org: string; userId: string | null; nom: string; type: string; contenu: Buffer; extension: string;
}): Promise<string> {
  const cle = await nouvelleCle(`marque/${randomUUID()}${e.extension}`, e.org);
  await stockage(e.org).put(cle, e.contenu, e.type);
  const folderId = await dossierMarque(e.org, e.userId);
  const doc = await prismaPourOrg(prisma, e.org).document.create({
    data: { organizationId: e.org, nom: e.nom, cheminFichier: cle, type: e.type, taille: e.contenu.length, categorie: "AUTRE", folderId, uploadedById: e.userId },
    select: { id: true },
  });
  return doc.id;
}

// ─── Logos des PDF ──────────────────────────────────────────────────────────────────────────────
const POLICES = path.join(process.cwd(), "src/lib/pdf/polices");

export interface LogosPdf {
  /** Logo sur le bandeau coloré (version claire / blanche). */
  bandeau: Buffer | string | null;
  /** Logo en couleur (en-tête). */
  entete: Buffer | string | null;
}

/**
 * Logos d'un PDF : opératrice sans dépôt → fichiers livrés avec le code (chemins, comme avant) ; sinon les logos
 * déposés (PNG) ; rien → null (le gabarit écrit le nom).
 */
export async function logosPdf(m: Marque): Promise<LogosPdf> {
  if (m.logosIntegres) {
    return { bandeau: path.join(POLICES, "logo-blanc.png"), entete: path.join(POLICES, "logo-couleur.png") };
  }
  if (!m.organisationId) return { bandeau: null, entete: null };
  const org = m.organisationId;
  const [principal, sombre] = await Promise.all([lireFichierMarque(org, "logo"), lireFichierMarque(org, "logo-sombre")]);
  return { bandeau: sombre?.contenu ?? null, entete: principal?.contenu ?? null };
}

// ─── Thème de l'organisation (R19) ──────────────────────────────────────────────────────────────

/** Thème d'une organisation (défaut : organisation active) ; opératrice → { css: null }. Erreur → null (thème par défaut). */
export async function themeDeLOrganisation(org?: string): Promise<import("./theme").ThemeOrganisation | null> {
  const { themeOrganisation } = await import("./theme");
  const id = await getIdentite(org).catch(() => null);
  if (!id) return null;
  const m = id.marque;
  const titres = lirePolice(m.policeTitres);
  return themeOrganisation(m, (docId) => {
    const sorte: FichierMarque = titres?.type === "fichier" && titres.documentId === docId ? "police-titres" : "police-texte";
    return `/api/marque/${m.organisationId}/${sorte}?v=${docId}`;
  });
}

/** Contenu d'un Document de l'organisation (null : absent ou illisible). */
async function lireDocument(org: string, docId: string | null): Promise<Buffer | null> {
  if (!docId) return null;
  const doc = await prismaPourOrg(prisma, org).document.findFirst({ where: { id: docId }, select: { cheminFichier: true } });
  if (!doc) return null;
  return stockage(org).get(doc.cheminFichier).catch(() => null);
}

/** Vignette (data URL JPEG, 480 px) du spécimen de chèque pour Réglages → Entreprise ; null : aucun ou illisible. */
export async function apercuSpecimenCheque(org: string, docId: string | null): Promise<string | null> {
  const contenu = await lireDocument(org, docId);
  if (!contenu) return null;
  try {
    const sharp = (await import("sharp")).default;
    const jpeg = await sharp(contenu).resize(480, 480, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 70 }).toBuffer();
    return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
  } catch {
    return null;
  }
}

/**
 * En-tête et pied des PDF simples (facture, devis simple) : TOUJOURS l'entreprise de l'organisation (Exemple comprise :
 * jamais le nom de la plateforme). `pour` :
 * - « facture » : raison sociale, adresse, courriel, site — NI téléphone NI licence RBQ (décision de l'admin, 2026-11-27) ;
 *   pied des paramètres (piedFacture) et spécimen de chèque ;
 * - « soumission » : les mêmes coordonnées plus le téléphone des soumissions et la licence RBQ.
 */
export async function entreprisePdf(org?: string, pour: "facture" | "soumission" = "facture"): Promise<import("@/lib/pdf/entreprise-pdf").EntreprisePdf> {
  const { entreprisePdfDepuis } = await import("@/lib/pdf/entreprise-pdf");
  const organizationId = org ?? (await (await import("@/lib/organisation/contexte")).getOrgId());
  const id = await getIdentite(organizationId);
  const logo = (await logosPdf(id.marque)).entete ?? (await lireDocument(organizationId, id.logoDocumentId));
  const specimen = pour === "facture" ? await lireDocument(organizationId, id.specimenChequeDocumentId) : null;
  return entreprisePdfDepuis(id, pour, { logo, specimen });
}
