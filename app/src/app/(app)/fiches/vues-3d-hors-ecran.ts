/**
 * Vues 3D du dossier de plans, dessinées HORS ÉCRAN dans le navigateur.
 *
 * Chargé SEULEMENT par import dynamique au clic sur « Dossier de plans (PDF) » : three.js (via
 * moteur-3d.ts) n'entre pas dans le paquet initial des pages lead et client.
 *
 * Les scènes viennent du SERVEUR (construireScene3d, la même fonction que l'écran) : ici on ne fait
 * que dessiner : vue d'ensemble et vue intérieure (les cadrages de l'écran), puis le MIROIR de la vue
 * intérieure (côté opposé). SANS PLAFOND (option du moteur, réservée à ces captures).
 * Aucune exception ne remonte : WebGL absent ou capture ratée → liste vide (le dossier part avec
 * les plans seuls).
 */

import type { Scene3d } from "@/lib/fiches/scene-3d";
import type { ChoixFinis } from "@/lib/fiches/finis";
import { VUES_3D_PAR_PAGE } from "@/lib/fiches/format-vues-3d";
import { Moteur, type Mode } from "./[id]/moteur-3d";

export interface SceneADessiner {
  cle: string;
  scene: Scene3d;
  finis: ChoixFinis;
}

export interface VueCapturee {
  cle: string;
  image: string; // data:image/png;base64,…
}

const LARGEUR_PX = 1600;
const HAUTEUR_PX = 1000;
/** Ordre = LEGENDES_VUES_3D (lib/fiches/format-vues-3d.ts). */
const CADRAGES: [Mode, 1 | -1][] = [["ensemble", 1], ["interieur", 1], ["interieur", -1]];

/**
 * Dessine chaque scène (vue d'ensemble, vue intérieure, vue intérieure opposée) et renvoie les images.
 * `budget` borne le nombre d'images et la taille totale (le serveur refuse au-delà de 36 images
 * et 16 Mo) : on s'arrête AVANT de dépasser, les pages restantes partent sans vues 3D.
 */
export async function dessinerVues3d(
  scenes: SceneADessiner[],
  /** Appelé avant chaque page : (dernière image de la page en cours, total prévu). */
  surProgression: (enCours: number, total: number) => void = () => {},
  budget: { images: number; octets: number } = { images: 36, octets: 15 * 1024 * 1024 },
): Promise<VueCapturee[]> {
  const total = Math.min(scenes.length * VUES_3D_PAR_PAGE, budget.images);
  const vues: VueCapturee[] = [];
  let octets = 0;
  let hote: HTMLDivElement | null = null;
  try {
    // Une VRAIE taille (surtout pas display:none : le moteur en a besoin), hors du champ de vision.
    hote = document.createElement("div");
    hote.setAttribute("aria-hidden", "true");
    Object.assign(hote.style, {
      position: "fixed",
      left: "-20000px",
      top: "0",
      width: `${LARGEUR_PX}px`,
      height: `${HAUTEUR_PX}px`,
      pointerEvents: "none",
    });
    document.body.appendChild(hote);

    for (const s of scenes) {
      if (vues.length + VUES_3D_PAR_PAGE > budget.images) break;
      let moteur: Moteur | null = null;
      // Annoncé AVANT de dessiner la page (ses images sur le total) : visible pendant le travail.
      surProgression(vues.length + VUES_3D_PAR_PAGE, total);
      try {
        moteur = new Moteur(hote, { captureActivee: true, sansPlafond: true });
        moteur.redimensionner();
        moteur.reconstruire(s.scene, s.finis);
        const images: string[] = [];
        for (const [mode, sens] of CADRAGES) {
          moteur.cadrer(mode, sens);
          await new Promise((r) => requestAnimationFrame(() => r(null))); // laisse respirer l'interface
          const image = moteur.capturerPng();
          if (!image.startsWith("data:image/png;base64,") || image.length < 2000) throw new Error("capture vide");
          images.push(image);
        }
        const taille = images.reduce((t, i) => t + i.length, 0);
        if (octets + taille > budget.octets) break;
        octets += taille;
        for (const image of images) vues.push({ cle: s.cle, image });
      } catch {
        // WebGL indisponible ou capture ratée : on abandonne les vues 3D (plans seuls).
        return [];
      } finally {
        if (moteur) {
          const r = moteur.renderer;
          moteur.detruire();
          r.forceContextLoss(); // libère le contexte WebGL tout de suite (limite du navigateur)
        }
      }
    }
    return vues;
  } catch {
    return [];
  } finally {
    hote?.remove();
  }
}
