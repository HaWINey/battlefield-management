/**
 * Progression du client gardée sur le serveur (A3) : lecture, sauvegarde (fusion « le plus récent par élément ») et
 * images de la galerie du brouillon, liées au lien (ConfigurateurPartage.brouillon / brouillonLe).
 *
 * Ce n'est PAS un envoi : aucune activité, aucune tâche, aucun texto ; les images restent au stockage (pas de Document
 * au dossier) jusqu'à « Envoyer mes choix », qui les envoie comme avant. Organisation déjà posée par la ligne.
 * Écriture concurrente (deux appareils, image + choix) : mise à jour conditionnelle sur `brouillonLe`, 4 essais.
 */

import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { stockage, nouvelleCle } from "@/lib/storage";
import { ignorerErreur } from "@/lib/journal";
import { verifierChoixClient } from "../scene/client";
import { MAX_IMAGE_GALERIE, MAX_IMAGES_GALERIE } from "../notes-client";
import {
  brouillonPublic, brouillonVide, fusionnerBrouillons, imagesActives, lireBrouillon, MAX_BROUILLON, memeBrouillon, resumeBrouillon, type BrouillonClient,
} from "../brouillon-client";
import { catalogueOrg, ErreurConfigurateur, estJpeg, estPng } from "./service";
import { resoudreToken } from "./flux";

type Resolu = NonNullable<Awaited<ReturnType<typeof resoudreToken>>>;

async function verificateur(r: Resolu) {
  const catalogue = await catalogueOrg();
  return (c: unknown) => verifierChoixClient(r.scene, catalogue, c);
}

/** Brouillon gardé d'un lien (clés de stockage comprises : serveur seulement). */
function brouillonDe(p: { brouillon?: unknown }): BrouillonClient {
  return p.brouillon ? lireBrouillon(p.brouillon, { garderCles: true, maintenant: Number.MAX_SAFE_INTEGER }) : brouillonVide();
}

/** Brouillon d'un partage déjà lu, version page (sans clé de stockage) ; null = rien de gardé. */
export function brouillonPublicDe(p: { brouillon?: unknown }): BrouillonClient | null {
  return p.brouillon ? brouillonPublic(brouillonDe(p)) : null;
}

/** Brouillon montré à la page d'un lien (sans clé de stockage). null = lien invalide. */
export async function brouillonPourPage(token: string): Promise<{ brouillon: BrouillonClient; le: string | null } | null> {
  const r = await resoudreToken(token);
  if (!r) return null;
  const p = r.partage as typeof r.partage & { brouillon?: unknown; brouillonLe?: Date | null };
  return { brouillon: brouillonPublic(brouillonDe(p)), le: p.brouillonLe?.toISOString() ?? null };
}

/** Lit, transforme et réécrit le brouillon d'un lien sans écraser une écriture concurrente. */
async function modifier(r: Resolu, f: (actuel: BrouillonClient) => Promise<BrouillonClient> | BrouillonClient): Promise<{ avant: BrouillonClient; apres: BrouillonClient; change: boolean }> {
  const { db } = await prismaOrg();
  for (let essai = 0; essai < 4; essai++) {
    const p = await db.configurateurPartage.findUnique({ where: { id: r.partage.id }, select: { brouillon: true, brouillonLe: true } });
    if (!p) throw new ErreurConfigurateur("Ce lien n'est plus valide.");
    const avant = brouillonDe(p);
    const apres = await f(avant);
    if (memeBrouillon(avant, apres)) return { avant, apres, change: false };
    const json = JSON.stringify(apres);
    if (json.length > MAX_BROUILLON) throw new ErreurConfigurateur("Progression trop volumineuse : retirez une combinaison ou une image.");
    const n = await db.configurateurPartage.updateMany({ where: { id: r.partage.id, brouillonLe: p.brouillonLe }, data: { brouillon: apres as unknown as Prisma.InputJsonValue, brouillonLe: new Date() } });
    if (n.count === 1) return { avant, apres, change: true };
  }
  throw new ErreurConfigurateur("Sauvegarde occupée : réessayez dans un instant.");
}

/** Efface du stockage les images qui viennent d'être supprimées (au mieux). */
function effacerImagesRetirees(avant: BrouillonClient, apres: BrouillonClient): void {
  for (const [id, im] of Object.entries(avant.images)) {
    if (im.cle && !apres.images[id]?.cle) void stockage().delete(im.cle).catch(ignorerErreur("configurateur-brouillon"));
  }
}

/**
 * Sauvegarde automatique de la page : fusion du brouillon reçu avec celui du serveur (le plus récent par élément).
 * Renvoie le brouillon fusionné (version page). Rien d'autre n'est écrit.
 */
export async function sauverBrouillon(token: string, recu: unknown, opts: { lectureSeule?: boolean } = {}): Promise<{ brouillon: BrouillonClient; le: string | null }> {
  const r = await resoudreToken(token);
  if (!r) throw new ErreurConfigurateur("Ce lien n'est plus valide.");
  const lu = lireBrouillon(recu, { verifierChoix: await verificateur(r) });
  for (const im of Object.values(lu.images)) delete im.enLigne; // seule la clé gardée par le serveur fait foi
  if (opts.lectureSeule) {
    // équipe connectée qui regarde la page du client : on montre, on n'enregistre rien
    const p = r.partage as typeof r.partage & { brouillon?: unknown; brouillonLe?: Date | null };
    return { brouillon: brouillonPublic(fusionnerBrouillons(brouillonDe(p), lu)), le: p.brouillonLe?.toISOString() ?? null };
  }
  // une image annoncée par la page n'existe sur le serveur que si elle y a été téléversée (clé gardée par la fusion)
  const { avant, apres } = await modifier(r, (actuel) => fusionnerBrouillons(actuel, lu));
  effacerImagesRetirees(avant, apres);
  const { db } = await prismaOrg();
  const p = await db.configurateurPartage.findUnique({ where: { id: r.partage.id }, select: { brouillonLe: true } });
  return { brouillon: brouillonPublic(apres), le: p?.brouillonLe?.toISOString() ?? null };
}

/** Téléverse une image de la galerie du brouillon (JPEG ou PNG, 1,5 Mo au plus, 6 images actives au plus). */
export async function ajouterImageBrouillon(token: string, id: string, meta: { source?: unknown; le?: unknown }, octets: Buffer): Promise<{ ok: true }> {
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) throw new ErreurConfigurateur("Image invalide.");
  if ((!estJpeg(octets) && !estPng(octets)) || octets.length > MAX_IMAGE_GALERIE) throw new ErreurConfigurateur("Image invalide (JPEG ou PNG de 1,5 Mo au plus).");
  const r = await resoudreToken(token);
  if (!r) throw new ErreurConfigurateur("Ce lien n'est plus valide.");
  const png = estPng(octets);
  let cle: string | null = null;
  const { avant, apres } = await modifier(r, async (actuel) => {
    const deja = actuel.images[id];
    if (deja?.supprime) throw new ErreurConfigurateur("Image retirée.");
    if (deja?.cle) return actuel; // déjà en ligne
    if (imagesActives(actuel).filter(([k]) => k !== id).length >= MAX_IMAGES_GALERIE) throw new ErreurConfigurateur(`${MAX_IMAGES_GALERIE} images au plus.`);
    if (!cle) {
      cle = await nouvelleCle(`${randomUUID()}.${png ? "png" : "jpg"}`);
      await stockage().put(cle, octets, png ? "image/png" : "image/jpeg");
    }
    const le = typeof meta.le === "number" && Number.isFinite(meta.le) ? Math.min(Math.round(meta.le), Date.now()) : Date.now();
    return { ...actuel, images: { ...actuel.images, [id]: { ...(deja ?? {}), source: meta.source === "realiste" ? "realiste" : "vue", le: Math.max(le, deja?.le ?? 0), cle } } };
  }).catch(async (e) => { if (cle) await stockage().delete(cle).catch(ignorerErreur("configurateur-brouillon")); throw e; });
  // image déjà en ligne (autre téléversement gagnant) : la copie de trop est effacée
  if (cle && apres.images[id]?.cle !== cle) await stockage().delete(cle).catch(ignorerErreur("configurateur-brouillon"));
  effacerImagesRetirees(avant, apres);
  return { ok: true };
}

/** Octets d'une image du brouillon (page du client sur un autre appareil). null = introuvable. */
export async function imageBrouillon(token: string, id: string): Promise<{ octets: Buffer; type: string } | null> {
  const r = await resoudreToken(token);
  if (!r) return null;
  const p = r.partage as typeof r.partage & { brouillon?: unknown };
  const im = brouillonDe(p).images[id];
  if (!im?.cle || im.supprime) return null;
  const octets = await stockage().get(im.cle).catch(() => null);
  if (!octets) return null;
  return { octets, type: estPng(octets) ? "image/png" : "image/jpeg" };
}

/** Pour l'équipe (éditeur, MCP) : « le client a commencé », dernière activité et ce qui est en cours (sans contenu). */
export function etatBrouillon(p: { brouillon?: unknown; brouillonLe?: Date | null }): { derniereActivite: string; favoris: number; notesNonEnvoyees: number; imagesNonEnvoyees: number; choixEnCours: boolean } | null {
  if (!p.brouillonLe || !p.brouillon) return null;
  return { derniereActivite: p.brouillonLe.toISOString(), ...resumeBrouillon(brouillonDe(p)) };
}
