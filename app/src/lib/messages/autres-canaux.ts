/**
 * L7-09 (vague 6) — Boîte « Messages », canaux hors leads : Messenger, Instagram (ChatbotX), partenaires, sous-traitants.
 * LECTURE seulement : une ligne par conversation et un lien vers l'écran d'origine (on y répond déjà). Aucun envoi.
 *
 * Organisation = celle de la session ou du jeton MCP (prismaOrg) ; chaque source est lue à part : une source en panne
 * (ChatbotX surtout) est listée dans `indisponibles` et n'empêche jamais les autres.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { journal } from "@/lib/journal";
import type { CanalBoite, VueBoite } from "./boite-logique";
import { CANAL_TRAITE_SOCIAL, appliquerTraite, filtrerVue, trierAutres, type FilAutre, type LectureAutres } from "./sources/commun";
import { filsPartenaires } from "./sources/partenaires";
import { filsSousTraitants } from "./sources/sous-traitants";
import { filsSociaux } from "./sources/social";

/** Lignes lues par source (les plus récentes). */
export const PAR_SOURCE = 50;

type Source = { nom: string; canaux: CanalBoite[]; lire: () => Promise<FilAutre[]> };

/** Passe 17 : « Traité » posé sur une conversation Messenger / Instagram (MessageTraite, canal SOCIAL). */
async function avecTraitesSociaux(db: Awaited<ReturnType<typeof prismaOrg>>["db"], fils: FilAutre[]): Promise<FilAutre[]> {
  if (!fils.length) return fils;
  const traites = await db.messageTraite.findMany({
    where: { canal: CANAL_TRAITE_SOCIAL, refId: { in: fils.map((f) => f.refId) } },
    select: { refId: true, traiteLe: true },
  });
  const parRef = new Map(traites.map((t) => [t.refId, t.traiteLe]));
  return fils.map((f) => appliquerTraite(f, parRef.get(f.refId) ?? null));
}

/** Canaux hors leads selon le filtre de la boîte (`tous` = tous ; texto / courriel = aucun). */
export async function lireAutresCanaux(f: { vue: VueBoite; canal: CanalBoite }): Promise<LectureAutres> {
  const { db } = await prismaOrg();
  const sources: Source[] = [
    { nom: "Messenger / Instagram", canaux: ["messenger", "instagram"], lire: async () => avecTraitesSociaux(db, await filsSociaux()) },
    { nom: "Partenaires", canaux: ["partenaires"], lire: () => filsPartenaires(db, PAR_SOURCE) },
    { nom: "Sous-traitants", canaux: ["sous-traitants"], lire: () => filsSousTraitants(db, PAR_SOURCE) },
  ];
  const choisies = sources.filter((s) => f.canal === "tous" || s.canaux.includes(f.canal));
  const resultats = await Promise.allSettled(choisies.map((s) => s.lire()));
  const fils: FilAutre[] = [];
  const indisponibles: LectureAutres["indisponibles"] = [];
  resultats.forEach((r, i) => {
    if (r.status === "fulfilled") fils.push(...r.value);
    else {
      const raison = (r.reason as Error)?.message ?? String(r.reason);
      journal.warn(`[messages] ${choisies[i].nom} illisible :`, raison);
      indisponibles.push({ canal: choisies[i].nom, raison });
    }
  });
  const duCanal = f.canal === "tous" ? fils : fils.filter((x) => x.canal === f.canal);
  return { fils: trierAutres(filtrerVue(duCanal, f.vue)), indisponibles };
}
