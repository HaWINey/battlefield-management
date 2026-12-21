"use server";

import { action } from "@/server/action";
import { revalidatePath } from "next/cache";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { syncMetaInsights } from "@/lib/marketing/meta-ads";
import { syncGoogleInsights } from "@/lib/marketing/google-ads";
import { saveBrandProfile, type BrandProfile } from "@/lib/marketing/brand";
import type { ContentPlateforme, ContentPostStatus } from "@prisma/client";
import { getIdentite } from "@/lib/organisation/parametres";
import { invaliderCacheOrganisation } from "@/lib/cache/organisation";

export interface ActionResult {
  ok: boolean;
  error?: string;
  id?: string;
  message?: string;
}

/** Synchronise Meta et Google Ads; tolère qu'une seule des deux soit connectée. */
export const syncAdsAction = action({ nom: "marketing.syncAdsAction", roles: ["ADMIN", "OFFICE"] }, () => async (_user): Promise<ActionResult> => {
  const results: string[] = [];
  const errors: string[] = [];

  for (const [nom, sync] of [
    ["Meta", syncMetaInsights],
    ["Google", syncGoogleInsights],
  ] as const) {
    try {
      const { rows } = await sync();
      results.push(`${nom} : ${rows} lignes`);
    } catch (e) {
      errors.push(`${nom} : ${(e as Error).message.slice(0, 200)}`);
    }
  }

  revalidatePath("/marketing");
  // Nouvelles données de pub : l'état Meta et les statistiques des réseaux (/marketing-analyse) se relisent.
  const org = await getOrgId();
  invaliderCacheOrganisation(org, "meta-systeme");
  invaliderCacheOrganisation(org, "reseaux");
  if (results.length === 0) return { ok: false, error: errors.join(" · ") };
  return {
    ok: true,
    message: [results.join(" · "), errors.length ? `⚠️ ${errors.join(" · ")}` : null]
      .filter(Boolean)
      .join(" — "),
  };
});

// ── Calendrier de contenu ─────────────────────────────────────────────────────

export const createContentPost = action({ nom: "marketing.createContentPost", roles: ["ADMIN", "OFFICE"] }, () => async (_user, input: {
  titre: string;
  plateforme: ContentPlateforme;
  datePrevue?: string;
  contenu?: string;
  hashtags?: string;
  projectId?: string;
}): Promise<ActionResult> => {
  const titre = input.titre.trim().slice(0, 200);
  if (!titre) return { ok: false, error: "Titre requis" };

  const post = await (await prismaOrg()).db.contentPost.create({
    data: {
      organizationId: await getOrgId(),
      titre,
      plateforme: input.plateforme,
      datePrevue: input.datePrevue ? new Date(input.datePrevue) : null,
      contenu: input.contenu?.trim() || null,
      hashtags: input.hashtags?.trim() || null,
      projectId: input.projectId || null,
      statut: input.datePrevue ? "PLANIFIE" : "IDEE",
    },
  });
  revalidatePath("/marketing");
  return { ok: true, id: post.id };
});

export const setContentPostStatus = action({ nom: "marketing.setContentPostStatus", roles: ["ADMIN", "OFFICE"] }, () => async (_user, id: string, statut: ContentPostStatus): Promise<ActionResult> => {
  await (await prismaOrg()).db.contentPost.update({ where: { id }, data: { statut } });
  revalidatePath("/marketing");
  return { ok: true };
});

export const deleteContentPost = action({ nom: "marketing.deleteContentPost", roles: ["ADMIN", "OFFICE"] }, () => async (_user, id: string): Promise<ActionResult> => {
  await (await prismaOrg()).db.contentPost.delete({ where: { id } });
  revalidatePath("/marketing");
  return { ok: true };
});

// ── Profil de marque ──────────────────────────────────────────────────────────

export const saveBrandAction = action({ nom: "marketing.saveBrandAction", roles: ["ADMIN", "OFFICE"] }, () => async (_user, profile: BrandProfile): Promise<ActionResult> => {
  await saveBrandProfile({
    nomAffichage: profile.nomAffichage.trim().slice(0, 100) || (await getIdentite()).nom,
    slogan: profile.slogan.trim().slice(0, 200),
    couleurs: profile.couleurs.map((c) => c.trim()).filter(Boolean).slice(0, 6),
    polices: profile.polices.trim().slice(0, 200),
    tonVoix: profile.tonVoix.trim().slice(0, 500),
    valeurs: profile.valeurs.trim().slice(0, 500),
    publicCible: profile.publicCible.trim().slice(0, 500),
    interdits: profile.interdits.trim().slice(0, 500),
  });
  revalidatePath("/marketing");
  return { ok: true };
});
