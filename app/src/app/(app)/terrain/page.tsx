import type { Viewport } from "next";
import { requireRole } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg, getOrgId } from "@/lib/organisation/contexte";
import { TerrainClient } from "@/components/pap/terrain/terrain-client";

export const metadata = { title: "Ma tournée" };
export const dynamic = "force-dynamic";

/** iPhone : plein écran jusqu'aux bords (zones sûres gérées par la page), pas de zoom de page (plan 18 §9). */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

/**
 * Plan 18 (docs/plan/18-porte-a-porte.md §8, §9, T2.1 à T2.14, T4.1) — appli du vendeur porte-à-porte (iPhone d'abord,
 * iPad en mise en page élargie). Le layout garde la fonction « porte_a_porte ». Tout le reste est côté client
 * (components/pap/terrain/) : carte, file hors ligne, feuille d'une porte, fiche lead rapide.
 */
export default async function PageTerrain() {
  const user = await requireRole("VENDEUR_PAP", "ADMIN", "OFFICE");
  const orgId = await getOrgId();
  const profil = await prismaPourOrg(prisma, orgId).vendeurPap.findFirst({ where: { userId: user.id, organizationId: orgId }, select: { slug: true } }).catch(() => null);
  return <TerrainClient vendeur={{ id: user.id, nom: user.name ?? null, slug: profil?.slug ?? null }} />;
}
