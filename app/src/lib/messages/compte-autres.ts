/**
 * Passe 17 — pastille du menu « Messages » : fils hors leads à répondre, PARTENAIRES et SOUS-TRAITANTS seulement (en
 * base, rapide). Messenger / Instagram n'y sont pas : ChatbotX est trop lent pour le menu (lu seulement sur la page).
 * Même règle que la boîte (lib/messages/sources/*) : STOP, réaction, réponse automatique et « Traité » exclus.
 * Jamais d'erreur : une source illisible compte 0.
 */
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { journal } from "@/lib/journal";
import { filsPartenaires } from "./sources/partenaires";
import { filsSousTraitants } from "./sources/sous-traitants";
import type { FilAutre } from "./sources/commun";

/** Même plafond que la page (PAR_SOURCE de autres-canaux.ts). */
const PAR_SOURCE = 50;

const compter = (fils: FilAutre[]) => fils.filter((f) => f.aRepondre).length;

export async function compterAutresARepondre(organizationId: string): Promise<number> {
  const db = prismaPourOrg(prisma, organizationId);
  const lire = (nom: string, f: () => Promise<FilAutre[]>) =>
    f().then(compter).catch((e) => {
      journal.warn(`[pastilles] ${nom} à répondre illisibles :`, (e as Error).message);
      return 0;
    });
  const [p, s] = await Promise.all([lire("partenaires", () => filsPartenaires(db, PAR_SOURCE)), lire("sous-traitants", () => filsSousTraitants(db, PAR_SOURCE))]);
  return p + s;
}
