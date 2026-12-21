import { randomUUID } from "node:crypto";
import path from "node:path";
import { prismaOrg } from "@/lib/organisation/db";
import type { SessionUser } from "@/lib/session";
import { FichierIntrouvable, cleTeleversement, nouvelleCle, stockage } from "@/lib/storage";
import { depotPour, lireEmplacement } from "./emplacements";

/**
 * Documents CRÉÉS dans le CRM (texte .md, tableau .csv), modifiables dans le navigateur.
 * Seuls les fichiers créés ici sont modifiables (nom interne préfixé « cree- ») : un fichier
 * téléversé n'est JAMAIS réécrit. Enregistrement atomique par lib/storage (jamais de fichier à
 * moitié écrit) ; contrôle de version par la date de modification du fichier (deux
 * onglets ouverts → le 2e est prévenu au lieu d'écraser).
 */

export const PREFIXE_CREE = "cree-";
export const TAILLE_MAX = 2_000_000;
export type Genre = "texte" | "tableau";

const GENRES: Record<Genre, { ext: string; mime: string; initial: () => string }> = {
  texte: { ext: ".md", mime: "text/markdown", initial: () => "" },
  // 3 × 3 cellules vides écrites telles quelles (ecrireCsv retire les lignes vides de la fin).
  tableau: { ext: ".csv", mime: "text/csv", initial: () => "\uFEFF;;\r\n;;\r\n;;\r\n" },
};

export const estModifiableDansLeCrm = (cheminFichier: string) => path.basename(cheminFichier).startsWith(PREFIXE_CREE);
export const genreDe = (cheminFichier: string): Genre | null =>
  !estModifiableDansLeCrm(cheminFichier) ? null : cheminFichier.endsWith(".csv") ? "tableau" : cheminFichier.endsWith(".md") ? "texte" : null;

const estBureau = (u: SessionUser) => u.role === "SUPERADMIN" || u.role === "ADMIN" || u.role === "OFFICE";

export class ErreurEdition extends Error {
  constructor(message: string, readonly code: "interdit" | "introuvable" | "conflit" | "invalide") { super(message); }
}

/** Crée un document vide à un emplacement du navigateur (mêmes liens qu'un téléversement). */
export async function creerFichier(user: SessionUser, emplacement: string, genre: Genre, nomVoulu: string, contenu?: string) {
  const g = GENRES[genre];
  if (!g) throw new ErreurEdition("Type de document inconnu.", "invalide");
  const depot = depotPour(lireEmplacement(emplacement));
  if (!depot) throw new ErreurEdition("On ne peut pas créer de fichier à cet endroit.", "invalide");
  if (!estBureau(user) && !("folderId" in depot)) throw new ErreurEdition("Non autorisé.", "interdit");
  if ("folderId" in depot && depot.folderId) {
    const { peutVoirDossier } = await import("@/app/(app)/documents/actions");
    if (!(await peutVoirDossier(user, depot.folderId))) throw new ErreurEdition("Dossier inaccessible.", "interdit");
  }
  if ("clientId" in depot && !(await (await prismaOrg()).db.client.count({ where: { id: depot.clientId } }))) throw new ErreurEdition("Client introuvable.", "introuvable");
  if ("leadId" in depot && !(await (await prismaOrg()).db.lead.count({ where: { id: depot.leadId } }))) throw new ErreurEdition("Prospect introuvable.", "introuvable");
  const base = nomVoulu.trim().replace(/[\\/]/g, "-").slice(0, 110) || (genre === "texte" ? "Nouveau document" : "Nouveau tableau");
  const nom = base.toLowerCase().endsWith(g.ext) ? base : `${base}${g.ext}`;
  const texte = contenu ?? g.initial();
  if (Buffer.byteLength(texte) > TAILLE_MAX) throw new ErreurEdition("Contenu trop long.", "invalide");
  const stocke = await nouvelleCle(`${PREFIXE_CREE}${randomUUID()}${g.ext}`);
  await stockage().put(stocke, Buffer.from(texte), g.mime, { sansEcrasement: true });
  const { db, orgId } = await prismaOrg();
  return db.document.create({
    data: {
      organizationId: orgId,
      nom,
      cheminFichier: stocke,
      type: g.mime,
      taille: Buffer.byteLength(texte),
      categorie: "categorie" in depot && depot.categorie ? depot.categorie : "AUTRE",
      folderId: "folderId" in depot ? depot.folderId : null,
      clientId: "clientId" in depot ? depot.clientId : null,
      leadId: "leadId" in depot ? depot.leadId : null,
      uploadedById: user.id,
    },
  });
}

async function docModifiable(user: SessionUser, id: string) {
  const doc = await (await prismaOrg()).db.document.findUnique({ where: { id } });
  if (!doc) throw new ErreurEdition("Document introuvable.", "introuvable");
  if (!genreDe(doc.cheminFichier)) throw new ErreurEdition("Ce fichier n'a pas été créé dans le CRM : il ne se modifie pas ici.", "interdit");
  if (!estBureau(user) && doc.uploadedById !== user.id) throw new ErreurEdition("Non autorisé.", "interdit");
  return doc;
}

export async function lireDocument(user: SessionUser, id: string) {
  const doc = await docModifiable(user, id);
  const st = stockage();
  const cle = cleTeleversement(doc.cheminFichier);
  const [contenu, s] = await Promise.all([st.get(cle), st.stat(cle)]);
  if (!s) throw new FichierIntrouvable(cle);
  return { doc, genre: genreDe(doc.cheminFichier)!, contenu: contenu.toString("utf8"), version: String(s.modifieLeMs) };
}

/** Remplace le contenu ; `version` = celle lue au chargement (sinon conflit). Renvoie la nouvelle. */
export async function enregistrerDocument(user: SessionUser, id: string, contenu: string, version: string) {
  const doc = await docModifiable(user, id);
  if (typeof contenu !== "string" || Buffer.byteLength(contenu) > TAILLE_MAX) throw new ErreurEdition("Contenu trop long (2 Mo au plus).", "invalide");
  const st = stockage();
  const cle = cleTeleversement(doc.cheminFichier);
  const infos = await st.stat(cle);
  if (!infos) throw new FichierIntrouvable(cle);
  const actuelle = String(infos.modifieLeMs);
  if (actuelle !== version) throw new ErreurEdition("Ce document a été modifié ailleurs (autre onglet ou l'Assistant). Rechargez la page pour voir la dernière version.", "conflit");
  await st.put(cle, Buffer.from(contenu), doc.type);
  await (await prismaOrg()).db.document.update({ where: { id }, data: { taille: Buffer.byteLength(contenu) } });
  return String((await st.stat(cle))?.modifieLeMs ?? Date.now());
}
