/**
 * Version signée du configurateur (I1, plan suite 2026-12-03).
 *
 * À la signature d'une soumission (route publique de signature, après le démarrage du projet), si le lead / client a un
 * configurateur : la version est FIGÉE comme « conception 3D de référence » (ConfigurateurSignature, une ligne par
 * soumission) avec ses choix complets, le récapitulatif texte et des images gardées au dossier du projet (image envoyée
 * par le client, vues 3D rendues par la carte du serveur avec ces choix, plan coté). Le TEXTE du contrat ne change pas :
 * la référence est un lien à part (page de signature, fiche projet, MCP).
 *
 * Version figée : celle du DERNIER envoi de choix du client (le plus récent déjà appliqué par l'équipe s'il y en a un,
 * sinon le plus récent), sinon la version courante avec ses choix par défaut. Toute version plus récente est « après
 * signature » (prépare I6 : avenant).
 */
import { createHmac, randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { stockage, nouvelleCle } from "@/lib/storage";
import { journal, ignorerErreur } from "@/lib/journal";
import { secretsEgaux } from "@/lib/securite/secret";
import type { FiniCatalogueEntree } from "../materials/catalogue";
import { planSvg } from "../plan-svg";
import { choixParDefaut, completerChoix, configSceneSchema, type Choix, type ConfigScene } from "../scene/schema";
import { catalogueClient, texteChoix } from "../scene/client";
import { baseCrm, catalogueOrg, choixDeLigne } from "./service";
import { avenantDeCle, cleAvenant, cleDeLigne, envoiAFiger, libelleConceptionSignee, ouDeCle } from "../signee";

// ── Liens (page publique de la conception signée) ────────────────────────────

export function signerConceptionSignee(quoteId: string): string {
  return createHmac("sha256", process.env.AUTH_SECRET ?? "").update(`conception-signee:${quoteId}`).digest("hex").slice(0, 24);
}
export function verifierConceptionSignee(quoteId: string, sig: string): boolean {
  return !!sig && !!process.env.AUTH_SECRET && secretsEgaux(signerConceptionSignee(quoteId), sig);
}
export const cheminConceptionSignee = (quoteId: string) => `/conception/signee/${quoteId}/${signerConceptionSignee(quoteId)}`;
export const lienConceptionSignee = (quoteId: string) => `${baseCrm()}${cheminConceptionSignee(quoteId)}`;

// Code pur (versions « signée » / « après signature », envoi à figer) : ../signee.ts, partagé avec l'éditeur.
export { envoiAFiger, etatVersion, libelleConceptionSignee } from "../signee";

// ── Recherche ────────────────────────────────────────────────────────────────

/** Configurateur d'une soumission : celui de son estimation, sinon le plus récent du lead, sinon du client (jamais archivé). */
export async function configurateurDeSoumission(q: { id: string; leadId: string | null; clientId: string | null }) {
  const { db } = await prismaOrg();
  const est = await db.estimate.findFirst({ where: { quoteId: q.id }, select: { id: true } });
  const actifs = { statut: { not: "ARCHIVE" as const } };
  for (const where of [est ? { estimateId: est.id } : null, q.leadId ? { leadId: q.leadId } : null, q.clientId ? { clientId: q.clientId } : null]) {
    if (!where) continue;
    const c = await db.configurateur.findFirst({ where: { ...where, ...actifs }, orderBy: { updatedAt: "desc" }, select: { id: true, titre: true, version: true, leadId: true, clientId: true, projectId: true } });
    if (c) return c;
  }
  return null;
}

/**
 * Numéro et date de signature de la source de chaque référence, par clé de lien (cleDeLigne) : soumission signée, ou
 * avenant accepté (I6). Clé absente = source introuvable (ou pas encore signée).
 */
async function sourcesDe(cles: string[]): Promise<Map<string, { numero: string; signeeLe: Date | null }>> {
  const { db } = await prismaOrg();
  const avenants = cles.map(avenantDeCle).filter((x): x is string => !!x);
  const quotes = cles.filter((k) => !avenantDeCle(k));
  const [qs, avs] = await Promise.all([
    quotes.length ? db.quote.findMany({ where: { id: { in: quotes } }, select: { id: true, numero: true, signedAt: true } }) : Promise.resolve([]),
    avenants.length ? db.changeOrder.findMany({ where: { id: { in: avenants } }, select: { id: true, numero: true, signedAt: true, status: true, updatedAt: true } }) : Promise.resolve([]),
  ]);
  const m = new Map<string, { numero: string; signeeLe: Date | null }>();
  for (const q of qs) m.set(q.id, { numero: q.numero, signeeLe: q.signedAt });
  for (const a of avs) m.set(cleAvenant(a.id), { numero: a.numero, signeeLe: a.signedAt ?? (a.status === "ACCEPTE" ? a.updatedAt : null) });
  return m;
}

/** Dernière version signée d'un configurateur (null = jamais signée). Une référence d'avenant signé (I6) passe devant. */
export async function signatureDeConfigurateur(configurateurId: string) {
  const { db } = await prismaOrg();
  const s = await db.configurateurSignature.findFirst({ where: { configurateurId }, orderBy: { createdAt: "desc" } });
  if (!s) return null;
  const cle = cleDeLigne(s);
  const src = (await sourcesDe([cle])).get(cle);
  return {
    id: s.id, version: s.version, quoteId: s.quoteId, numero: src?.numero ?? null, signeeLe: (src?.signeeLe ?? s.createdAt).toISOString(), projectId: s.projectId,
    avenantId: s.changeOrderId, choix: s.choix as Partial<Choix>, createdAt: s.createdAt,
    recapitulatif: s.recapitulatif, imageDocumentIds: s.imageDocumentIds, planDocumentId: s.planDocumentId, lien: lienConceptionSignee(cle),
  };
}

/** Versions signées d'un projet (signature rattachée au projet, ou soumission du projet), la plus récente d'abord. */
export async function signaturesDeProjet(projectId: string) {
  const { db } = await prismaOrg();
  const quotes = await db.quote.findMany({ where: { projectId }, select: { id: true } });
  const lignes = await db.configurateurSignature.findMany({ where: { OR: [{ projectId }, { quoteId: { in: quotes.map((q) => q.id) } }] }, orderBy: { createdAt: "desc" } });
  const sources = await sourcesDe(lignes.map(cleDeLigne));
  return lignes.map((s) => {
    const cle = cleDeLigne(s);
    const src = sources.get(cle);
    return {
      id: s.id, configurateurId: s.configurateurId, version: s.version, quoteId: s.quoteId, numero: src?.numero ?? null, signeeLe: (src?.signeeLe ?? s.createdAt).toISOString(),
      avenantId: s.changeOrderId, cle, projectId: s.projectId, choix: s.choix as Partial<Choix>,
      libelle: libelleConceptionSignee(s.version), lien: lienConceptionSignee(cle), chemin: cheminConceptionSignee(cle),
      recapitulatif: s.recapitulatif, imageDocumentIds: s.imageDocumentIds, planDocumentId: s.planDocumentId,
    };
  });
}

// ── Figer ────────────────────────────────────────────────────────────────────

async function dossierConfigurateur(): Promise<string> {
  const { db, orgId } = await prismaOrg();
  const nom = "Configurateur 3D";
  const f = await db.folder.findFirst({ where: { nom, parentId: null } });
  if (f) return f.id;
  return (await db.folder.create({ data: { organizationId: orgId, nom, parentId: null } })).id;
}

export async function garderImage(octets: Buffer, type: string, nom: string, dossier: { leadId: string | null; clientId: string | null; projectId: string | null }): Promise<string> {
  const { db, orgId } = await prismaOrg();
  const cle = await nouvelleCle(`${randomUUID()}.${type === "image/png" ? "png" : "jpg"}`);
  await stockage().put(cle, octets, type);
  const doc = await db.document.create({
    data: { organizationId: orgId, nom: nom.slice(0, 180), cheminFichier: cle, type, taille: octets.length, categorie: "PHOTO", folderId: await dossierConfigurateur(), leadId: dossier.leadId, clientId: dossier.clientId, projectId: dossier.projectId, visibleClient: true },
  });
  return doc.id;
}

export interface ResultatFiger { id: string; configurateurId: string; version: number; images: number; deja: boolean; lien: string }

/**
 * Fige la conception de référence d'une soumission SIGNÉE. Idempotent (une ligne par soumission : un deuxième appel
 * rattache seulement le projet s'il manquait). null = soumission non signée ou aucun configurateur. Images au mieux.
 */
export async function figerVersionSignee(quoteId: string, opts: { rendre?: boolean } = {}): Promise<ResultatFiger | null> {
  const { db, orgId } = await prismaOrg();
  const q = await db.quote.findUnique({ where: { id: quoteId }, select: { id: true, numero: true, signedAt: true, leadId: true, clientId: true, projectId: true } });
  if (!q?.signedAt) return null;
  const deja = await db.configurateurSignature.findUnique({ where: { quoteId } });
  if (deja) {
    if (!deja.projectId && q.projectId) await db.configurateurSignature.update({ where: { id: deja.id }, data: { projectId: q.projectId } });
    return { id: deja.id, configurateurId: deja.configurateurId, version: deja.version, images: deja.imageDocumentIds.length, deja: true, lien: lienConceptionSignee(quoteId) };
  }
  const c = await configurateurDeSoumission(q);
  if (!c) return null;
  const envois = await db.configurateurChoix.findMany({ where: { configurateurId: c.id }, orderBy: { createdAt: "desc" }, take: 50, include: { partage: { select: { versionFigee: true } } } });
  const envoi = envoiAFiger(envois);
  const version = envoi?.partage.versionFigee ?? c.version;
  const v = await db.configurateurVersion.findUnique({ where: { configurateurId_version: { configurateurId: c.id, version } }, select: { scene: true } });
  if (!v) return null;
  const scene = configSceneSchema.parse(v.scene);
  const choix: Choix = envoi ? choixDeLigne(scene, envoi) : choixParDefaut(scene);
  const catalogue = await catalogueOrg({ inclureInactifs: true });
  const recap = texteChoix(scene, catalogue, choix);
  const dossier = { leadId: q.leadId ?? c.leadId, clientId: q.clientId ?? c.clientId, projectId: q.projectId ?? c.projectId };

  // images au dossier du projet (au mieux : une image manquante ne bloque jamais)
  const images: string[] = [];
  if (envoi?.imageDocumentId) {
    images.push(envoi.imageDocumentId);
    if (dossier.projectId) await db.document.updateMany({ where: { id: envoi.imageDocumentId, projectId: null }, data: { projectId: dossier.projectId } }).catch(ignorerErreur("configurateur-signature"));
  }
  if (opts.rendre !== false) {
    try {
      const { rendreSurServeur } = await import("./rendu-gpu");
      const vues = scene.vues.filter((x) => x.visibleClient !== false).slice(0, 4);
      const r = vues.length ? await rendreSurServeur(c.id, vues.map((x) => ({ vue: x.id })), { choix, scene }) : null;
      for (const im of r?.images ?? []) {
        const titre = scene.vues.find((x) => x.id === im.vue)?.titre ?? im.vue;
        images.push(await garderImage(im.png, im.type, `Conception signée v${version} (${q.numero}) — ${titre}.png`, dossier));
      }
    } catch (e) {
      journal.warn(`[configurateur] vues de la version signée (${q.numero}) : ${(e as Error).message}`);
    }
  }
  let planDocumentId: string | null = null;
  try {
    const svg = planSvg(scene, choix, { client: true, catalogue, largeurPx: 1600, titre: `${libelleConceptionSignee(version)}, soumission ${q.numero}` });
    const sharp = (await import("sharp")).default;
    const png = await sharp(Buffer.from(svg)).flatten({ background: "#ffffff" }).png({ compressionLevel: 9 }).toBuffer();
    planDocumentId = await garderImage(png, "image/png", `Plan coté de la conception signée v${version} (${q.numero}).png`, dossier);
  } catch (e) {
    journal.warn(`[configurateur] plan de la version signée (${q.numero}) : ${(e as Error).message}`);
  }

  const ligne = await db.configurateurSignature.create({
    data: {
      organizationId: orgId, configurateurId: c.id, quoteId, projectId: dossier.projectId, version, choixId: envoi?.id ?? null,
      choix: choix as unknown as Prisma.InputJsonValue, recapitulatif: recap.join("\n"), imageDocumentIds: images, planDocumentId,
    },
  });
  await db.activity.create({
    data: { organizationId: orgId, type: "NOTE", contenu: `${libelleConceptionSignee(version)} figée à la signature de ${q.numero} (configurateur « ${c.titre} »${envoi ? ", choix envoyés par le client" : ", choix par défaut"}) :\n- ${recap.join("\n- ")}`, leadId: dossier.leadId, clientId: dossier.leadId ? null : dossier.clientId, projectId: dossier.projectId },
  }).catch(ignorerErreur("configurateur-signature"));
  journal.info(`[configurateur] ${q.numero} : version ${version} du configurateur ${c.id} figée (${images.length} image(s), plan ${planDocumentId ? "oui" : "non"})`);
  return { id: ligne.id, configurateurId: c.id, version, images: images.length + (planDocumentId ? 1 : 0), deja: false, lien: lienConceptionSignee(quoteId) };
}

// ── Page publique ────────────────────────────────────────────────────────────

/** Ce que montre /conception/signee/<clé>/<sig> (clé : id de la soumission ou « avenant_<id> » ; organisation posée par la ligne). null = introuvable. */
export async function chargerConceptionSignee(cle: string, sig: string): Promise<{ scene: ConfigScene; choix: Choix; catalogue: FiniCatalogueEntree[]; recap: string[]; version: number; numero: string; signeeLe: Date; avenant: boolean } | null> {
  if (!verifierConceptionSignee(cle, sig)) return null;
  const { db } = await prismaOrg();
  const s = await db.configurateurSignature.findUnique({ where: ouDeCle(cle) });
  if (!s) return null;
  const [v, src] = await Promise.all([
    db.configurateurVersion.findUnique({ where: { configurateurId_version: { configurateurId: s.configurateurId, version: s.version } }, select: { scene: true } }),
    sourcesDe([cle]).then((m) => m.get(cle)),
  ]);
  if (!v || !src?.signeeLe) return null;
  const q = { numero: src.numero, signedAt: src.signeeLe };
  const scene = configSceneSchema.parse(v.scene);
  const choix = completerChoix(scene, s.choix as Partial<Choix>);
  const catalogue = catalogueClient(scene, await catalogueOrg({ inclureInactifs: true })).map((f) => ({ ...f, imageUrl: null }));
  return { scene, choix, catalogue, recap: s.recapitulatif ? s.recapitulatif.split("\n") : [], version: s.version, numero: q.numero, signeeLe: q.signedAt, avenant: !!s.changeOrderId };
}
