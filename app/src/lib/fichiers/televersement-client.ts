/**
 * Téléversement par jeton depuis le navigateur (zone glisser-déposer de la vidéothèque) : exactement le chemin du
 * connecteur (préparer → PUT sur le lien à usage unique → confirmer), en morceaux de 8 Mo pour la barre de progression
 * et pour passer le tunnel (~100 Mo par requête).
 */
import { confirmerTeleversementFichier, preparerTeleversementFichier } from "@/app/(app)/documents/televersement-actions";

const MORCEAU = 8 * 1024 * 1024;
const PAR_EXTENSION: Record<string, string> = { mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png" };

export type FichierTeleverse = { ok: true; documentId: string; posterId: string | null; nom: string; duree: number | null } | { ok: false; error: string };

export function typeDuFichier(f: { name: string; type: string }): string {
  return f.type || PAR_EXTENSION[f.name.split(".").pop()?.toLowerCase() ?? ""] || "";
}

export async function televerserParJeton(fichier: File, onProgres?: (fraction: number) => void): Promise<FichierTeleverse> {
  try {
    const p = await preparerTeleversementFichier({ nom: fichier.name, mime: typeDuFichier(fichier), taille: fichier.size });
    if (!p.ok) return { ok: false, error: p.error };
    for (let debut = 0; debut < fichier.size; debut += MORCEAU) {
      const res = await fetch(`${new URL(p.uploadUrl).pathname}?debut=${debut}`, { method: "PUT", body: fichier.slice(debut, Math.min(fichier.size, debut + MORCEAU)) });
      if (!res.ok) {
        const corps = (await res.json().catch(() => null)) as { error?: string } | null;
        return { ok: false, error: corps?.error ?? `Envoi refusé (${res.status}).` };
      }
      onProgres?.(Math.min(1, (debut + MORCEAU) / fichier.size));
    }
    const c = await confirmerTeleversementFichier(p.uploadId);
    return c.ok ? { ok: true, documentId: c.documentId, posterId: c.posterId, nom: c.nom, duree: c.duree } : { ok: false, error: c.error };
  } catch (e) {
    return { ok: false, error: (e as Error).message || "Envoi impossible." };
  }
}
