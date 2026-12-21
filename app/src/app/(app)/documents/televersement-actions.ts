"use server";
// Téléversement par jeton (vidéothèque, phase 1 — lib/fichiers/televersement-jeton.ts) : préparer un envoi, le
// confirmer, ou importer un fichier d'un lien https. Même chemin pour Claude (connecteur : fichier_televerser_preparer,
// fichier_televerser_confirmer, fichier_importer_url — lib/mcp/pont/modules/documents.ts) et pour la zone
// glisser-déposer des réglages de la vidéothèque. Interne : rien ne sort du CRM, rien n'est envoyé à un client.
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { recordAudit } from "@/lib/audit";
import { getOrgId } from "@/lib/organisation/contexte";
import { confirmerTeleversement, importerDepuisUrl, preparerTeleversement, type Rangement, type ResultatFichier, type ResultatPreparation } from "@/lib/fichiers/televersement-jeton";

interface DemandePreparation extends Rangement {
  nom: string;
  mime: string;
  taille: number;
  sha256?: string | null;
}

/** Étape 1 : lien d'envoi à usage unique (15 min) pour un fichier annoncé (nom, type, taille). Rien n'est encore rangé. */
export const preparerTeleversementFichier = action({ nom: "documents.televerserPreparer", roles: ["ADMIN", "OFFICE"] }, () => async (user, demande: DemandePreparation): Promise<ResultatPreparation> => {
  return preparerTeleversement(demande ?? {}, { id: user.id, role: user.role });
});

async function noter(user: Parameters<typeof recordAudit>[0]["user"], r: ResultatFichier, origine: string): Promise<void> {
  if (!r.ok) return;
  await recordAudit({
    entityType: "ORGANISATION",
    entityId: await getOrgId(),
    action: "CREATE",
    user,
    summary: `Fichier ajouté (${origine}) : « ${r.nom} », ${Math.ceil(r.taille / (1024 * 1024))} Mo${r.duree ? `, ${r.duree} s` : ""}`,
  });
  revalidatePath("/documents");
  revalidatePath("/reglages/disponibilites");
}

/** Étape 2 : le fichier reçu est vérifié (taille, type réel, sha256), préparé (vidéo : lecture immédiate, image d'aperçu) et rangé dans Fichiers. */
export const confirmerTeleversementFichier = action({ nom: "documents.televerserConfirmer", roles: ["ADMIN", "OFFICE"] }, () => async (user, uploadId: string): Promise<ResultatFichier> => {
  const r = await confirmerTeleversement(String(uploadId ?? "").trim(), { id: user.id, role: user.role });
  await noter(user, r, "téléversement");
  return r;
});

/** Même résultat depuis un lien https public vers le FICHIER (pas une page YouTube) : 300 Mo et 60 s au plus. */
export const importerFichierUrl = action({ nom: "documents.importerUrl", roles: ["ADMIN", "OFFICE"] }, () => async (user, demande: { url: string; nom?: string | null } & Rangement): Promise<ResultatFichier> => {
  const r = await importerDepuisUrl(demande ?? {}, { id: user.id, role: user.role });
  await noter(user, r, "lien");
  return r;
});
