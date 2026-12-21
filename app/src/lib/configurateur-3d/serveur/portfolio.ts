/**
 * Portfolio (J3), côté serveur. Permission du client (page de suivi) ou notée par l'équipe ; préparation du lot
 * « avant / 3D / après » par un job (PORTFOLIO_3D : le rendu réaliste prend jusqu'à 2 min sur la carte du serveur).
 * Le lot va dans le dossier « Portfolio » du projet ; on le pousse vers Postiz par le bouton existant des fichiers
 * (fichier_vers_postiz). RIEN n'est publié tout seul.
 */

import type { Prisma, ScheduledJob } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { prismaOrg } from "@/lib/organisation/db";
import { journal } from "@/lib/journal";
import { stockage, nouvelleCle } from "@/lib/storage";
import { completerChoix, configSceneSchema, type Choix } from "../scene/schema";
import { choisirPhotosPortfolio, lirePortfolio, nomFichierPortfolio, type LotPortfolio, type Portfolio } from "../portfolio";
import { ErreurConfigurateur } from "./service";
import { signaturesDeProjet } from "./signature";
import { rendreSurServeur } from "./rendu-gpu";

export const TYPE_JOB_PORTFOLIO = "PORTFOLIO_3D";
const DOSSIER = "Portfolio";

export async function portfolioDeProjet(projectId: string): Promise<Portfolio> {
  const { db } = await prismaOrg();
  const p = await db.project.findFirst({ where: { id: projectId }, select: { portfolio: true } });
  return lirePortfolio(p?.portfolio);
}

async function ecrire(projectId: string, modif: (p: Portfolio) => Portfolio): Promise<Portfolio> {
  const { db } = await prismaOrg();
  const p = await db.project.findFirst({ where: { id: projectId }, select: { portfolio: true } });
  if (!p) throw new ErreurConfigurateur("Projet introuvable.");
  const nouveau = modif(lirePortfolio(p.portfolio));
  await db.project.update({ where: { id: projectId }, data: { portfolio: nouveau as unknown as Prisma.InputJsonValue } });
  return nouveau;
}

/** Permission du client (page de suivi) ou notée par l'équipe. Retirer la permission ne supprime pas un lot déjà fait. */
export async function changerPermissionPortfolio(projectId: string, permis: boolean, par: { genre: "CLIENT" | "EQUIPE"; nom?: string | null }): Promise<Portfolio> {
  const r = await ecrire(projectId, (p) => ({ ...p, permission: { permis, le: new Date().toISOString(), par: par.genre, nom: par.genre === "EQUIPE" ? par.nom ?? null : null } }));
  const { db, orgId } = await prismaOrg();
  await db.activity.create({ data: { organizationId: orgId, type: "NOTE", projectId, contenu: `Portfolio : permission ${permis ? "DONNÉE" : "RETIRÉE"} ${par.genre === "CLIENT" ? "par le client (page de suivi)" : `(notée par ${par.nom ?? "l'équipe"})`}.` } });
  return r;
}

/** Demande la préparation du lot (job). Refusée sans la permission du client. */
export async function demanderLotPortfolio(projectId: string): Promise<{ planifie: boolean; message: string }> {
  const p = await portfolioDeProjet(projectId);
  if (!p.permission?.permis) throw new ErreurConfigurateur("Pas de permission du client pour le portfolio : il coche la case sur sa page de suivi, ou notez-la (accord donné de vive voix).");
  const { db, orgId } = await prismaOrg();
  const deja = await db.scheduledJob.findFirst({ where: { type: TYPE_JOB_PORTFOLIO, status: { in: ["PENDING", "RUNNING"] }, payload: { path: ["projectId"], equals: projectId } }, select: { id: true } });
  if (deja) return { planifie: false, message: "Préparation déjà en cours : le lot arrive dans le dossier « Portfolio » du projet dans quelques minutes." };
  await db.scheduledJob.create({ data: { organizationId: orgId, type: TYPE_JOB_PORTFOLIO, runAt: new Date(), status: "PENDING", payload: { projectId } } });
  await ecrire(projectId, (x) => ({ ...x, enCours: true }));
  return { planifie: true, message: "Préparation lancée : photos avant / après et image réaliste de la conception signée, dans le dossier « Portfolio » du projet (quelques minutes). Rien n'est publié." };
}

async function dossierPortfolio(projectId: string, clientId: string): Promise<string> {
  const { db, orgId } = await prismaOrg();
  const f = await db.folder.findFirst({ where: { nom: DOSSIER, projectId, parentId: null } });
  if (f) return f.id;
  return (await db.folder.create({ data: { organizationId: orgId, nom: DOSSIER, parentId: null, projectId, clientId } })).id;
}

/** Job PORTFOLIO_3D : copie les photos choisies et fait l'image réaliste de la version signée. */
export async function traiterPortfolio(job: ScheduledJob): Promise<string> {
  const projectId = String((job.payload as { projectId?: unknown } | null)?.projectId ?? "");
  const { db, orgId } = await prismaOrg();
  const projet = await db.project.findFirst({ where: { id: projectId }, select: { id: true, clientId: true, dateDebut: true, dateFin: true, termineLe: true, portfolio: true } });
  if (!projet) return "projet introuvable";
  if (!lirePortfolio(projet.portfolio).permission?.permis) {
    await ecrire(projectId, (x) => ({ ...x, enCours: false }));
    return "permission retirée : rien fait";
  }
  const dossierId = await dossierPortfolio(projectId, projet.clientId);
  const exclus = new Set((await db.folder.findMany({ where: { nom: { in: [DOSSIER, "Configurateur 3D"] } }, select: { id: true } })).map((f) => f.id));
  const docs = await db.document.findMany({
    where: { projectId, type: { startsWith: "image/" } },
    select: { id: true, nom: true, prisLe: true, createdAt: true, photoAvis: true, folderId: true, cheminFichier: true, type: true },
    take: 500,
  });
  const photos = docs.filter((d) => !d.folderId || !exclus.has(d.folderId));
  const { avant, apres } = choisirPhotosPortfolio(photos.map((d) => ({ id: d.id, nom: d.nom, date: d.prisLe ?? d.createdAt, photoAvis: d.photoAvis })), { debut: projet.dateDebut, fin: projet.termineLe ?? projet.dateFin });
  const st = stockage();
  const manques: string[] = [];
  const ids: string[] = [];
  let rang = 1;
  const garder = async (octets: Buffer, type: string, genre: "avant" | "3D" | "apres") => {
    const ext = type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg";
    const cle = await nouvelleCle(`${randomUUID()}.${ext}`);
    await st.put(cle, octets, type);
    const d = await db.document.create({ data: { organizationId: orgId, nom: nomFichierPortfolio(rang++, genre, ext), cheminFichier: cle, type, taille: octets.length, categorie: "PHOTO", folderId: dossierId, projectId, clientId: projet.clientId, visibleClient: false } });
    ids.push(d.id);
  };
  const copier = async (ids: string[], genre: "avant" | "apres") => {
    for (const id of ids) {
      const d = docs.find((x) => x.id === id)!;
      try { await garder(await st.get(d.cheminFichier), d.type ?? "image/jpeg", genre); } catch (e) { manques.push(`photo ${genre} illisible (${d.nom})`); journal.warn(`[portfolio] ${projectId} : ${(e as Error).message}`); }
    }
  };
  if (!avant.length) manques.push("aucune photo « avant » (choisir des photos AVANT pour l'avis, ou téléverser des photos datées d'avant le début)");
  await copier(avant.map((x) => x.id), "avant");
  // image réaliste de la conception de référence (version signée ou dernier avenant), choix figés
  const [ref] = await signaturesDeProjet(projectId);
  if (!ref) manques.push("aucune conception 3D signée : pas d'image 3D");
  else {
    const v = await db.configurateurVersion.findUnique({ where: { configurateurId_version: { configurateurId: ref.configurateurId, version: ref.version } }, select: { scene: true } });
    const scene = v ? configSceneSchema.parse(v.scene) : null;
    const vue = scene?.vues.find((x) => x.visibleClient !== false)?.id ?? scene?.vues[0]?.id ?? "principale";
    const r = scene ? await rendreSurServeur(ref.configurateurId, [{ vue, photo: { echantillons: 300, delaiMaxMs: 150_000, largeur: 1600, hauteur: 1000 } }], { scene, choix: completerChoix(scene, (ref.choix as Partial<Choix>) ?? null) }) : null;
    const im = r?.images[0];
    if (im) await garder(im.png, im.type || "image/png", "3D");
    else if (ref.imageDocumentIds.length) {
      // service de rendu indisponible : vue 3D figée à la signature
      const d = await db.document.findFirst({ where: { id: { in: ref.imageDocumentIds } }, select: { cheminFichier: true, type: true } });
      if (d) { await garder(await st.get(d.cheminFichier), d.type ?? "image/png", "3D"); manques.push("image réaliste impossible (carte du serveur indisponible) : vue 3D de la signature reprise"); }
      else manques.push("image 3D impossible (carte du serveur indisponible)");
    } else manques.push("image 3D impossible (carte du serveur indisponible)");
  }
  if (!apres.length) manques.push("aucune photo « après » (choisir des photos APRÈS pour l'avis, ou en téléverser à la fin)");
  await copier(apres.map((x) => x.id), "apres");
  const lot: LotPortfolio = { prepareLe: new Date().toISOString(), documentIds: ids, dossierId, manques };
  await ecrire(projectId, (x) => ({ ...x, lot, enCours: false }));
  await db.activity.create({ data: { organizationId: orgId, type: "NOTE", projectId, contenu: `Portfolio : lot préparé (${ids.length} image${ids.length > 1 ? "s" : ""}, dossier « ${DOSSIER} »)${manques.length ? `. À noter : ${manques.join(" ; ")}` : ""}. Rien n'est publié : « Envoyer vers Postiz » sur chaque fichier.` } });
  return `${ids.length} image(s)`;
}
