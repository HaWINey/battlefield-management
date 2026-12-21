/**
 * Dépôt d'un fichier dans un lot d'historique (lot H1) : empreinte SHA-256 et doublons exacts, rangement au stockage
 * de l'organisation (« historique/<importId>/<uuid>.<ext> », compté dans stockageGo), lecture SANS IA, classement,
 * tableurs aux colonnes reconnues extraits entièrement en code. Un ZIP est décompressé ici (garde-fous de zip.ts).
 * Tout passe par l'organisation explicite (prismaPourOrg) : un lot d'une autre organisation est introuvable.
 */
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { journal } from "@/lib/journal";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { nouvelleCle, stockage, prefixeOrganisation } from "@/lib/storage";
import { calculerDevis, type Devis } from "./devis";
import { classerSansIa } from "./classement";
import { controlerPiece } from "./controles";
import { MAX_FICHIERS_LOT, MAX_OCTETS_DOCUMENT, MAX_OCTETS_LOT, estParasite, extensionDe, genreDe } from "./constantes";
import { lireDocument } from "./lecture";
import { ouvrirZip, ZipRefuse } from "./zip";
import { enveloppesHistorique } from "@/lib/acces/quotas";

export class DepotRefuse extends Error {
  constructor(message: string, readonly statut = 400) {
    super(message);
    this.name = "DepotRefuse";
  }
}

export interface ResultatDepot { nom: string; chemin: string | null; statut: string; raison?: string | null; id?: string }

/** Préfixe de stockage d'un lot (relatif à l'organisation). */
export const prefixeLot = (importId: string) => `historique/${importId}/`;

const db = (orgId: string) => prismaPourOrg(prisma, orgId);

async function lotOuvert(orgId: string, importId: string) {
  const lot = await db(orgId).importHistorique.findUnique({ where: { id: importId, organizationId: orgId }, select: { id: true, statut: true, nbFichiers: true, octets: true } });
  if (!lot) throw new DepotRefuse("Lot introuvable.", 404);
  if (lot.statut !== "OUVERT") throw new DepotRefuse("Ce lot est déjà lancé : créez un nouveau lot pour ajouter des fichiers.", 409);
  return lot;
}

interface Entree { orgId: string; importId: string; userId: string; nom: string; chemin: string | null; donnees: Buffer }

/** Dépose UN fichier (déjà en mémoire). Un ZIP passe par deposerZip. */
async function deposerUn(e: Entree, lot: { nbFichiers: number; octets: bigint }): Promise<ResultatDepot> {
  const d = db(e.orgId);
  const nom = e.nom.slice(0, 255);
  const sha256 = createHash("sha256").update(e.donnees).digest("hex");
  const base = { organizationId: e.orgId, importId: e.importId, nom, chemin: e.chemin, taille: e.donnees.length, sha256, creeParId: e.userId };
  if (lot.nbFichiers >= MAX_FICHIERS_LOT) throw new DepotRefuse(`Lot plein : ${MAX_FICHIERS_LOT} fichiers au plus par lot. Créez un autre lot.`, 413);
  if (Number(lot.octets) + e.donnees.length > MAX_OCTETS_LOT) throw new DepotRefuse(`Lot plein : ${MAX_OCTETS_LOT / 1024 ** 3} Go au plus par lot. Créez un autre lot.`, 413);
  lot.nbFichiers++;

  const g = genreDe(nom);
  if ("refus" in g || g.genre === "zip") {
    const raison = "refus" in g ? g.refus : "ZIP dans un ZIP : décompressez-le d'abord.";
    const doc = await d.documentHistorique.create({ data: { ...base, statut: "REFUSE", raison } });
    return { nom, chemin: e.chemin, statut: "REFUSE", raison, id: doc.id };
  }
  if (e.donnees.length > MAX_OCTETS_DOCUMENT) {
    const raison = `Fichier trop gros (${MAX_OCTETS_DOCUMENT / 1024 ** 2} Mo au plus par document).`;
    const doc = await d.documentHistorique.create({ data: { ...base, mime: g.mime, statut: "REFUSE", raison } });
    return { nom, chemin: e.chemin, statut: "REFUSE", raison, id: doc.id };
  }
  // Doublon exact : même empreinte déjà importée par l'organisation (n'importe quel lot) → ni rangé, ni lu, ni facturé.
  const original = await d.documentHistorique.findFirst({
    where: { organizationId: e.orgId, sha256, statut: { notIn: ["DOUBLON", "REFUSE"] } },
    orderBy: { createdAt: "asc" },
    select: { id: true, nom: true },
  });
  if (original) {
    const raison = `Doublon exact de « ${original.nom} ».`;
    const doc = await d.documentHistorique.create({ data: { ...base, mime: g.mime, statut: "DOUBLON", doublonDeId: original.id, raison } });
    return { nom, chemin: e.chemin, statut: "DOUBLON", raison, id: doc.id };
  }

  const ext = extensionDe(nom);
  const cle = await nouvelleCle(`${prefixeLot(e.importId)}${randomUUID()}.${ext}`, e.orgId);
  await stockage(e.orgId).put(cle, e.donnees, g.mime);
  lot.octets = BigInt(Number(lot.octets) + e.donnees.length);
  const doc = await d.documentHistorique.create({ data: { ...base, mime: g.mime, cleStockage: cle, statut: "RECU" } });

  try {
    const lu = await lireDocument(e.donnees, g.genre);
    const typeDetecte = classerSansIa(nom, e.chemin, lu.texte);
    const feuilles = (lu.feuilles ?? []).filter((f) => f.colonnes && f.lignes.length > 0);
    const enCode = lu.lecture === "TABLEUR" && feuilles.length > 0 && feuilles.length === (lu.feuilles ?? []).length;
    let nbAlertes = 0;
    await d.$transaction(async (tx) => {
      for (const f of feuilles) {
        const alertes = controlerPiece(f.lignes, f.totaux);
        nbAlertes += alertes.length;
        await tx.pieceHistorique.create({
          data: {
            organizationId: e.orgId,
            documentId: doc.id,
            typeDocument: typeDetecte,
            source: "CODE",
            groupe: f.nom.slice(0, 120),
            sousTotal: f.totaux.sousTotal, tps: f.totaux.tps, tvq: f.totaux.tvq, total: f.totaux.total,
            alertes: alertes.length ? (alertes as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
            lignes: {
              create: f.lignes.map((l, i) => ({
                organizationId: e.orgId, ordre: i, description: l.description, quantite: l.quantite, uniteBrute: l.unite,
                prixUnitaire: l.prixUnitaire, montant: l.montant, origine: l as unknown as Prisma.InputJsonValue,
              })),
            },
          },
        });
      }
      await tx.documentHistorique.update({
        where: { id: doc.id, organizationId: e.orgId },
        data: {
          lecture: lu.lecture, pages: lu.pages, pagesSansTexte: lu.pagesSansTexte, texte: lu.texte, typeDetecte, nbAlertes,
          // Tableur entièrement reconnu : lignes déjà extraites, directement à réviser (aucun appel IA).
          statut: enCode ? "A_REVISER" : "LU",
          raison: enCode ? `Lu en code : ${feuilles.reduce((n, f) => n + f.lignes.length, 0)} ligne(s), aucun appel IA.` : null,
        },
      });
    });
    return { nom, chemin: e.chemin, statut: enCode ? "A_REVISER" : "LU", id: doc.id };
  } catch (err) {
    journal.warn(`[historique] lecture impossible (${doc.id})`, (err as Error).message);
    const raison = "Fichier illisible (endommagé ou protégé par un mot de passe).";
    await d.documentHistorique.update({ where: { id: doc.id, organizationId: e.orgId }, data: { statut: "ECHEC", raison } });
    return { nom, chemin: e.chemin, statut: "ECHEC", raison, id: doc.id };
  }
}

/** Décompresse un ZIP (fichier local) et dépose chacune de ses entrées ; l'archive elle-même n'est pas gardée. */
async function deposerZip(e: Omit<Entree, "donnees">, cheminLocal: string, lot: { nbFichiers: number; octets: bigint }): Promise<ResultatDepot[]> {
  const prefixe = (e.chemin ?? e.nom).replace(/\.zip$/i, "");
  let contenu;
  try {
    contenu = await ouvrirZip(cheminLocal, { fichiers: MAX_FICHIERS_LOT - lot.nbFichiers, octets: MAX_OCTETS_LOT - Number(lot.octets) });
  } catch (err) {
    if (err instanceof ZipRefuse) throw new DepotRefuse(`${e.nom} : ${err.message}`, 413);
    throw err;
  }
  const res: ResultatDepot[] = contenu.refusees.map((r) => ({ nom: r.chemin.split("/").pop() ?? r.chemin, chemin: `${prefixe}/${r.chemin}`, statut: "REFUSE", raison: r.raison }));
  for (const x of contenu.entrees) {
    const nom = x.chemin.split("/").pop() ?? x.chemin;
    let donnees: Buffer;
    try {
      donnees = await x.lire();
    } catch (err) {
      res.push({ nom, chemin: `${prefixe}/${x.chemin}`, statut: "REFUSE", raison: (err as Error).message });
      continue;
    }
    res.push(await deposerUn({ ...e, nom, chemin: `${prefixe}/${x.chemin}`.slice(0, 500), donnees }, lot));
  }
  return res;
}

/**
 * Dépose un fichier reçu (en mémoire ou déjà sur le disque local, envoi par morceaux) dans le lot, puis recalcule les
 * compteurs du lot. Un ZIP donne autant de résultats que d'entrées.
 */
export async function deposer(e: { orgId: string; importId: string; userId: string; nom: string; chemin?: string | null; source: { donnees: Buffer } | { cheminLocal: string } }): Promise<ResultatDepot[]> {
  const lot = await lotOuvert(e.orgId, e.importId);
  const etat = { nbFichiers: lot.nbFichiers, octets: lot.octets };
  const chemin = e.chemin && e.chemin !== e.nom ? e.chemin.replace(/\\/g, "/").slice(0, 500) : null;
  if (estParasite(chemin ?? e.nom)) return [];
  const g = genreDe(e.nom);
  let res: ResultatDepot[];
  try {
    if (!("refus" in g) && g.genre === "zip") {
      if ("cheminLocal" in e.source) res = await deposerZip({ ...e, chemin }, e.source.cheminLocal, etat);
      else {
        const dossier = await mkdtemp(path.join(tmpdir(), "historique-zip-"));
        try {
          const f = path.join(dossier, "lot.zip");
          await writeFile(f, e.source.donnees);
          res = await deposerZip({ ...e, chemin }, f, etat);
        } finally {
          await rm(dossier, { recursive: true, force: true });
        }
      }
    } else {
      const donnees = "donnees" in e.source ? e.source.donnees : await (await import("node:fs/promises")).readFile(e.source.cheminLocal);
      res = [await deposerUn({ ...e, chemin, donnees }, etat)];
    }
  } finally {
    await recalculerLot(e.orgId, e.importId).catch((err) => journal.warn("[historique] compteurs du lot", err));
  }
  return res;
}

/** Recalcule les compteurs en cache et le devis d'un lot. */
export async function recalculerLot(orgId: string, importId: string): Promise<Devis> {
  const d = db(orgId);
  const docs = await d.documentHistorique.findMany({
    where: { organizationId: orgId, importId },
    select: { statut: true, lecture: true, pages: true, pagesSansTexte: true, typeDetecte: true, taille: true, cleStockage: true },
  });
  const devis = calculerDevis(docs, await enveloppesHistorique(orgId));
  await d.importHistorique.update({
    where: { id: importId, organizationId: orgId },
    data: {
      nbFichiers: devis.fichiers, nbDoublons: devis.doublons, nbRefuses: devis.refuses,
      octets: BigInt(docs.reduce((n, x) => n + (x.cleStockage ? x.taille : 0), 0)),
      pagesTotal: devis.pagesTotal, pagesIa: devis.pagesIa, coutEstimeUsd: devis.coutEstimeUsd,
      devis: devis as unknown as Prisma.InputJsonValue,
    },
  });
  return devis;
}

/** Supprime un lot : ses originaux au stockage puis ses lignes (cascade). Un lot en cours d'analyse est refusé. */
export async function supprimerLot(orgId: string, importId: string): Promise<void> {
  const d = db(orgId);
  const lot = await d.importHistorique.findUnique({ where: { id: importId, organizationId: orgId }, select: { statut: true } });
  if (!lot) throw new DepotRefuse("Lot introuvable.", 404);
  if (lot.statut === "EN_ANALYSE") throw new DepotRefuse("Analyse en cours : attendez la fin ou la pause avant de supprimer.", 409);
  // Lot H5 : les valeurs acceptées tirées de ce lot passent « à revoir » (avant l'effacement), « historique supprimé » après.
  const { marquerSourcesSupprimees, signalerDocuments } = await import("./suivi");
  const docs = await d.documentHistorique.findMany({ where: { organizationId: orgId, importId }, select: { id: true } });
  await signalerDocuments(orgId, docs.map((x) => x.id), "lotSupprime");
  await stockage(orgId).deletePrefix(prefixeOrganisation(orgId) + prefixeLot(importId));
  await d.importHistorique.delete({ where: { id: importId, organizationId: orgId } });
  await marquerSourcesSupprimees(orgId);
}
