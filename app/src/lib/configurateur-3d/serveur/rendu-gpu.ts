/**
 * Rendu 3D sur la carte graphique du serveur (service crm-rendu3d, Chromium sans écran) :
 * - captures des vues de la version courante (choix par défaut) sans que personne ouvre l'éditeur ;
 * - vues avec d'autres choix pour Claude (non enregistrées) ;
 * - image réaliste (lancer de rayons) d'une vue.
 * Service absent ou en panne : null, et on retombe sur l'existant (plan vu de haut, captures de l'éditeur).
 */

import { journal } from "@/lib/journal";
import type { Ambiance } from "../rendu/moteur";
import type { Choix, ConfigScene } from "../scene/schema";
import { capturesCourantes, catalogueOrg, chargerConfigurateur, enregistrerCapture } from "./service";

export const VUE_IMAGE_REALISTE = "image-realiste";

export interface TravailRendu { vue: string; photo?: { echantillons?: number; delaiMaxMs?: number; largeur?: number; hauteur?: number } }
export interface ImageRendue { vue: string; photo: boolean; png: Buffer; type: string; ms: number }

const url = () => (process.env.RENDU3D_URL ?? "").replace(/\/$/, "");

/** Le service est-il configuré ? (RENDU3D_URL, ex. http://crm-rendu3d:8095) */
export function renduServeurActif(): boolean {
  return !!url();
}

/** Rend des vues (et images réalistes) d'un configurateur. Rien d'enregistré. null = service indisponible. */
export async function rendreSurServeur(id: string, travaux: TravailRendu[], opts: { choix?: Partial<Choix> | null; ambiance?: Ambiance; /** Scène d'une autre version (ex. version signée) ; défaut : la courante. */ scene?: ConfigScene | null } = {}): Promise<{ images: ImageRendue[]; erreurs: string[]; version: number } | null> {
  if (!renduServeurActif() || !travaux.length) return null;
  const c = await chargerConfigurateur(id);
  if (!c) return null;
  const catalogue = await catalogueOrg({ inclureInactifs: true });
  const delai = 60_000 + travaux.reduce((n, t) => n + (t.photo ? Math.min(240_000, t.photo.delaiMaxMs ?? 120_000) : 15_000), 0);
  try {
    const r = await fetch(`${url()}/rendre`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ scene: opts.scene ?? c.scene, choix: opts.choix ?? null, catalogue, ambiance: opts.ambiance, largeur: 1600, hauteur: 1000, travaux }),
      signal: AbortSignal.timeout(delai),
    });
    const d = (await r.json().catch(() => null)) as { ok?: boolean; images?: { vue: string; photo?: boolean; type?: string; base64?: string; ms?: number; erreur?: string }[]; erreurs?: string[]; erreur?: string } | null;
    if (!r.ok || !d?.ok) {
      journal.warn(`[configurateur] rendu serveur refusé (${r.status}) : ${d?.erreur ?? "?"}`);
      return null;
    }
    const images: ImageRendue[] = [];
    const erreurs = [...(d.erreurs ?? [])];
    for (const x of d.images ?? []) {
      if (x.base64) images.push({ vue: x.vue, photo: !!x.photo, png: Buffer.from(x.base64, "base64"), type: x.type ?? "image/png", ms: x.ms ?? 0 });
      else if (x.erreur) erreurs.push(`${x.vue} : ${x.erreur}`);
    }
    return { images, erreurs, version: c.version };
  } catch (e) {
    journal.warn(`[configurateur] rendu serveur indisponible : ${(e as Error).message}`);
    return null;
  }
}

const enCours = new Map<string, Promise<string[]>>();

/** Fait et enregistre les captures manquantes de la version courante (choix par défaut). Renvoie les vues faites. */
export function capturerVersion(id: string, opts: { toutes?: boolean } = {}): Promise<string[]> {
  // une seule passe à la fois par configurateur (la capture d'arrière-plan et l'aperçu de Claude se suivent souvent)
  const deja = enCours.get(id);
  if (deja) return deja;
  const p = capturer(id, opts).finally(() => enCours.delete(id));
  enCours.set(id, p);
  return p;
}

async function capturer(id: string, opts: { toutes?: boolean }): Promise<string[]> {
  if (!renduServeurActif()) return [];
  const c = await chargerConfigurateur(id);
  if (!c) return [];
  const deja = new Set(opts.toutes ? [] : (await capturesCourantes(id)).map((x) => x.vue));
  const manquantes = c.scene.vues.map((v) => v.id).filter((v) => !deja.has(v)).slice(0, 8);
  if (!manquantes.length) return [];
  const r = await rendreSurServeur(id, manquantes.map((vue) => ({ vue })));
  if (!r) return [];
  const faites: string[] = [];
  for (const im of r.images) {
    const e = await enregistrerCapture(id, im.vue, im.png, r.version).catch(() => ({ ignoree: true }));
    if (!e.ignoree) faites.push(im.vue);
  }
  return faites;
}

/** Image réaliste d'une vue (choix donnés, sinon par défaut) ; avec les choix par défaut, jointe aux captures. */
export async function imageRealisteServeur(id: string, opts: { vue?: string | null; choix?: Partial<Choix> | null; echantillons?: number; enregistrer?: boolean; ambiance?: Ambiance } = {}): Promise<ImageRendue | null> {
  const c = await chargerConfigurateur(id);
  if (!c) return null;
  const vue = c.scene.vues.find((v) => v.id === opts.vue)?.id ?? c.scene.vues[0]?.id ?? "principale";
  // 1280×800, 55 s au plus (≈ 120 échantillons sur la RX 580, débruités) : l'appel MCP passe par Cloudflare (≈ 100 s max)
  const r = await rendreSurServeur(id, [{ vue, photo: { echantillons: opts.echantillons ?? 200, delaiMaxMs: 55_000, largeur: 1280, hauteur: 800 } }], { choix: opts.choix, ...(opts.ambiance ? { ambiance: opts.ambiance } : {}) });
  const im = r?.images[0];
  if (!im) return null;
  if (opts.enregistrer && r) await enregistrerCapture(id, VUE_IMAGE_REALISTE, im.png, r.version).catch(() => undefined);
  return im;
}

/** Après une nouvelle version : captures en arrière-plan (au mieux). */
export function capturerEnFond(id: string): void {
  if (!renduServeurActif()) return;
  capturerVersion(id).catch((e) => journal.warn(`[configurateur] captures serveur : ${(e as Error).message}`));
}
