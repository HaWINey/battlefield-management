/**
 * Pilote « local » : comportement historique, fichiers sur le disque sous UPLOAD_DIR
 * (défaut /app/uploads, volume crm_uploads). La clé EST le chemin relatif : « uuid.png » →
 * /app/uploads/uuid.png, « rendus-ia/x.jpg » → /app/uploads/rendus-ia/x.jpg.
 * UPLOAD_DIR est relu à chaque appel (les tests le changent à la volée).
 */
import { createReadStream, createWriteStream } from "node:fs";
import { copyFile, link, mkdir, readdir, readFile, rename, rm, stat, unlink, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { normaliserCle, normaliserPrefixe } from "./cle";
import { FichierExiste, FichierIntrouvable, estIntrouvable, type Contenu, type EntreeListe, type InfosFichier, type OptionsPut, type Stockage } from "./types";

export function racineLocale(): string {
  return path.resolve(process.env.UPLOAD_DIR ?? "/app/uploads");
}

/** Chemin absolu d'une clé ; une clé qui sortirait de la racine est refusée (double garde). */
export function cheminLocal(cle: string): string {
  const racine = racineLocale();
  const chemin = path.resolve(racine, normaliserCle(cle));
  if (!chemin.startsWith(racine + path.sep)) throw new Error("Clé hors du dossier des téléversements");
  return chemin;
}

/**
 * Dossier de TRAVAIL sur le disque local (assemblage des envois par morceaux…), quel que soit le
 * pilote : ce ne sont pas des fichiers stockés, seulement des temporaires. Créé au besoin.
 */
export async function dossierDeTravail(nom: string): Promise<string> {
  const d = path.join(racineLocale(), normaliserCle(nom));
  await mkdir(d, { recursive: true });
  return d;
}

const temporaire = (chemin: string) => path.join(path.dirname(chemin), `.tmp-${randomUUID()}`);

/** Écrit dans un temporaire du même dossier, puis le publie (renommage, ou lien exclusif sans écrasement). */
async function publier(tmp: string, chemin: string, sansEcrasement: boolean | undefined, cle: string): Promise<void> {
  try {
    if (sansEcrasement) {
      await link(tmp, chemin).catch((e: NodeJS.ErrnoException) => {
        throw e.code === "EEXIST" ? new FichierExiste(cle) : e;
      });
      await unlink(tmp);
    } else {
      await rename(tmp, chemin);
    }
  } catch (e) {
    await unlink(tmp).catch(() => undefined);
    throw e;
  }
}

async function infos(chemin: string): Promise<InfosFichier | null> {
  try {
    const s = await stat(chemin);
    if (!s.isFile()) return null;
    return { taille: s.size, modifieLeMs: Math.trunc(s.mtimeMs) };
  } catch (e) {
    if (estIntrouvable(e) || (e as NodeJS.ErrnoException).code === "ENOTDIR") return null;
    throw e;
  }
}

async function parcourir(dossier: string, prefixeCle: string, sortie: EntreeListe[]): Promise<void> {
  let entrees;
  try {
    entrees = await readdir(dossier, { withFileTypes: true });
  } catch (e) {
    if (estIntrouvable(e) || (e as NodeJS.ErrnoException).code === "ENOTDIR") return;
    throw e;
  }
  for (const en of entrees) {
    const cle = prefixeCle + en.name;
    const chemin = path.join(dossier, en.name);
    if (en.isDirectory()) await parcourir(chemin, `${cle}/`, sortie);
    else if (en.isFile()) {
      const s = await stat(chemin).catch(() => null);
      if (s) sortie.push({ cle, taille: s.size, modifieLeMs: Math.trunc(s.mtimeMs) });
    }
  }
}

export function creerStockageLocal(): Stockage {
  return {
    pilote: "local",

    async put(cle: string, contenu: Contenu, _type?: string | null, options?: OptionsPut) {
      const chemin = cheminLocal(cle);
      await mkdir(path.dirname(chemin), { recursive: true });
      const tmp = temporaire(chemin);
      if (contenu instanceof Readable) await pipeline(contenu, createWriteStream(tmp, { flags: "wx" }));
      else await writeFile(tmp, contenu, { flag: "wx" });
      await publier(tmp, chemin, options?.sansEcrasement, cle);
    },

    async putFichier(cle: string, source: string, _type?: string | null, options?: OptionsPut & { deplacer?: boolean }) {
      const chemin = cheminLocal(cle);
      await mkdir(path.dirname(chemin), { recursive: true });
      if (options?.deplacer && !options.sansEcrasement) {
        try {
          await rename(source, chemin);
          return;
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== "EXDEV") throw e; // autre disque : copie puis effacement
        }
      }
      const tmp = temporaire(chemin);
      await copyFile(source, tmp);
      await publier(tmp, chemin, options?.sansEcrasement, cle);
      if (options?.deplacer) await rm(source, { force: true });
    },

    async get(cle: string) {
      try {
        return await readFile(cheminLocal(cle));
      } catch (e) {
        if (estIntrouvable(e)) throw new FichierIntrouvable(cle);
        throw e;
      }
    },

    async getStream(cle: string, plage?: { debut: number; fin: number }) {
      const chemin = cheminLocal(cle);
      if (!(await infos(chemin))) throw new FichierIntrouvable(cle);
      return plage ? createReadStream(chemin, { start: plage.debut, end: plage.fin }) : createReadStream(chemin);
    },

    async exists(cle: string) {
      return (await infos(cheminLocal(cle))) !== null;
    },

    async delete(cle: string) {
      try {
        await unlink(cheminLocal(cle));
        return true;
      } catch (e) {
        if (estIntrouvable(e)) return false;
        throw e;
      }
    },

    async deletePrefix(prefixe: string) {
      const p = normaliserPrefixe(prefixe);
      if (p === "") throw new Error("deletePrefix : un préfixe vide effacerait tout");
      await rm(cheminLocal(p.slice(0, -1)), { recursive: true, force: true });
    },

    async stat(cle: string) {
      return infos(cheminLocal(cle));
    },

    async list(prefixe: string) {
      const p = normaliserPrefixe(prefixe);
      const sortie: EntreeListe[] = [];
      await parcourir(p === "" ? racineLocale() : cheminLocal(p.slice(0, -1)), p, sortie);
      return sortie.sort((a, b) => (a.cle < b.cle ? -1 : a.cle > b.cle ? 1 : 0));
    },

    async getSignedUrl() {
      throw new Error("URL signée indisponible avec le pilote local (STORAGE_DRIVER=s3 requis) : servir le fichier par une route authentifiée.");
    },

    async versFichierLocal(cle: string) {
      const chemin = cheminLocal(cle);
      if (!(await infos(chemin))) throw new FichierIntrouvable(cle);
      return { chemin, nettoyer: async () => undefined };
    },
  };
}
