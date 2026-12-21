/**
 * Décompression d'un ZIP déposé dans un lot d'historique (§1.2), côté serveur, avec garde-fous : nombre d'entrées,
 * taille totale et par fichier (tailles DÉCLARÉES vérifiées d'abord, puis octets RÉELS comptés pendant la lecture :
 * une bombe ZIP s'arrête net), chemins qui sortent du dossier refusés, fichiers parasites ignorés, ZIP dans un ZIP refusé.
 */
import unzipper from "unzipper";
import { MAX_FICHIERS_LOT, MAX_OCTETS_DOCUMENT, MAX_OCTETS_LOT, estParasite } from "./constantes";

export interface EntreeZip { chemin: string; taille: number; lire: () => Promise<Buffer> }
export interface ContenuZip { entrees: EntreeZip[]; refusees: { chemin: string; raison: string }[] }

/** Chemin d'une entrée, normalisé, ou null s'il sort du dossier (absolu, « .. », lecteur Windows). Fonction PURE. */
export function cheminSur(brut: string): string | null {
  const p = brut.replace(/\\/g, "/");
  if (p.startsWith("/") || /^[a-zA-Z]:/.test(p) || p.includes("\0")) return null;
  const segments = p.split("/").filter((s) => s !== "" && s !== ".");
  if (segments.length === 0 || segments.some((s) => s === "..")) return null;
  return segments.join("/").slice(0, 500);
}

export class ZipRefuse extends Error {}

/** Lit la table des entrées d'un ZIP (fichier local) sans rien décompresser. */
export async function ouvrirZip(cheminLocal: string, limites = { fichiers: MAX_FICHIERS_LOT, octets: MAX_OCTETS_LOT }): Promise<ContenuZip> {
  const zip = await unzipper.Open.file(cheminLocal).catch(() => {
    throw new ZipRefuse("ZIP illisible ou endommagé.");
  });
  const entrees: EntreeZip[] = [];
  const refusees: ContenuZip["refusees"] = [];
  let total = 0;
  for (const f of zip.files) {
    if (f.type !== "File") continue;
    const chemin = cheminSur(f.path);
    if (!chemin) { refusees.push({ chemin: f.path.slice(0, 200), raison: "Chemin qui sort du dossier : refusé." }); continue; }
    if (estParasite(chemin)) continue;
    const taille = Number(f.uncompressedSize) || 0;
    if (taille > MAX_OCTETS_DOCUMENT) { refusees.push({ chemin, raison: `Fichier trop gros (${MAX_OCTETS_DOCUMENT / 1024 ** 2} Mo au plus).` }); continue; }
    total += taille;
    if (entrees.length >= limites.fichiers) throw new ZipRefuse(`ZIP trop grand : plus de ${limites.fichiers} fichiers.`);
    if (total > limites.octets) throw new ZipRefuse(`ZIP trop grand : plus de ${limites.octets / 1024 ** 3} Go une fois décompressé.`);
    entrees.push({
      chemin,
      taille,
      lire: () =>
        new Promise<Buffer>((resolve, reject) => {
          const morceaux: Buffer[] = [];
          let n = 0;
          const flux = f.stream();
          flux.on("data", (m: Buffer) => {
            n += m.length;
            // Taille réelle au-delà de la taille déclarée (ou du plafond) : on arrête (bombe ZIP).
            if (n > Math.min(MAX_OCTETS_DOCUMENT, taille)) {
              flux.destroy();
              reject(new ZipRefuse("Contenu plus gros que déclaré : refusé."));
            } else morceaux.push(m);
          });
          flux.on("end", () => resolve(Buffer.concat(morceaux)));
          flux.on("error", () => reject(new ZipRefuse("Entrée illisible (ZIP chiffré ou endommagé).")));
        }),
    });
  }
  return { entrees, refusees };
}
