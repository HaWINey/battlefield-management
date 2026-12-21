"use server";

import { pagePermise } from "@/lib/securite/permissions";
import { action } from "@/server/action";
import { requireUser } from "@/lib/session";
import { lireEmplacement } from "@/lib/fichiers/emplacements";
import { ErreurPartage, creerPartage, listerPartages, revoquerPartage, type Cible, type LienPartage } from "@/lib/fichiers/partage";

/** Cible d'un partage à partir de ce que l'écran envoie : un fichier, ou un emplacement (dossier libre / client / section). */
function cibleDe(arg: { documentId?: string; emplacement?: string }): Cible | null {
  if (arg.documentId) return { documentId: String(arg.documentId) };
  const e = lireEmplacement(arg.emplacement);
  if (e.type === "dossier") return { folderId: e.id };
  if (e.type === "client") return { clientId: e.id, categorie: e.cat };
  return null;
}

export async function liensDe(arg: { documentId?: string; emplacement?: string } | null): Promise<LienPartage[]> {
  const user = await requireUser();
  if (!pagePermise(user.role, "/documents")) return [];
  if (!arg) return listerPartages(user);
  const c = cibleDe(arg);
  return c ? listerPartages(user, c) : [];
}

export const creerLien = action({ nom: "documents.partage.creerLien", roles: "connecte" }, () => async (user, arg: { documentId?: string; emplacement?: string }, telechargement: boolean, jours: number | null): Promise<{ ok: boolean; url?: string; error?: string }> => {
  const c = cibleDe(arg);
  if (!c) return { ok: false, error: "On ne peut pas partager cet élément." };
  try {
    const { urlPartage } = await import("@/lib/fichiers/partage");
    const p = await creerPartage(user, c, { telechargement: !!telechargement, jours: jours === null ? null : Number(jours) });
    return { ok: true, url: urlPartage(p.jeton) };
  } catch (e) {
    if (e instanceof ErreurPartage) return { ok: false, error: e.message };
    throw e;
  }
});

export const revoquerLien = action({ nom: "documents.partage.revoquerLien", roles: "connecte" }, () => async (user, id: string): Promise<{ ok: boolean; error?: string }> => {
  try {
    await revoquerPartage(user, String(id));
    return { ok: true };
  } catch (e) {
    if (e instanceof ErreurPartage) return { ok: false, error: e.message };
    throw e;
  }
});
