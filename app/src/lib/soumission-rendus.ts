import sharp from "sharp";
import { stockage } from "@/lib/storage";
import { journal } from "@/lib/journal";
import type { SoumissionDraft } from "@/lib/soumission-ai";
import { MAX_RENDUS_SOUMISSION } from "@/lib/soumission-rendus-texte";

/** Rendu prêt pour le PDF et le Word : JPEG réduit (PDF léger) + dimensions pour garder le ratio. */
export interface RenduCharge { src: Buffer; legende: string; largeur: number; hauteur: number }


/**
 * Charge les rendus IA joints au brouillon (draft.rendus = clés de stockage) : chacun réduit à 1600 px, JPEG 80.
 * Un fichier illisible est sauté (journalisé) : la soumission se génère quand même, sans cette image.
 */
export async function chargerRendusSoumission(draft: SoumissionDraft): Promise<RenduCharge[]> {
  const liste = (draft.rendus ?? []).slice(0, MAX_RENDUS_SOUMISSION);
  const lus = await Promise.all(liste.map(async (r) => {
    try {
      const brut = await stockage().get(r.cle);
      if (!brut) return null;
      const { data, info } = await sharp(brut).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer({ resolveWithObject: true });
      return { src: data, legende: r.legende, largeur: info.width, hauteur: info.height };
    } catch (e) {
      journal.warn("[soumission] rendu illisible, sauté", { cle: r.cle, erreur: (e as Error).message });
      return null;
    }
  }));
  const charges: RenduCharge[] = [];
  for (const r of lus) if (r) charges.push({ src: Buffer.from(r.src), legende: r.legende, largeur: r.largeur, hauteur: r.hauteur });
  return charges;
}
