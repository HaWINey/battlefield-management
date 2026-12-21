/**
 * Passe 17 (L7-09) — « Traité » pour les canaux hors leads de la boîte Messages : conversation Messenger / Instagram
 * (ChatbotX), partenaire, sous-traitant. Écrit seulement MessageTraite (canal + refId) : la ligne sort de « à répondre »
 * jusqu'au prochain message de la personne. RIEN n'est envoyé.
 *
 * Organisation = celle de la session ou du jeton MCP (getOrgId), jamais un argument du client ; écriture par prismaPourOrg.
 * Partenaire et sous-traitant : doivent être de l'organisation. Conversation ChatbotX : pas de copie locale, l'id est
 * seulement contrôlé (forme), il ne sert qu'à filtrer l'affichage de cette organisation.
 */
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import type { CanalAutre } from "./boite-logique";
import { canalTraite } from "./sources/commun";

const ID_SOCIAL = /^[A-Za-z0-9_-]{1,64}$/;

export async function marquerAutreTraite(
  canal: CanalAutre,
  refId: string,
  userId: string | null,
  orgId?: string,
): Promise<{ ok: boolean; error?: string; traiteLe?: Date }> {
  const org = orgId ?? (await getOrgId());
  const db = prismaPourOrg(prisma, org);
  if (canal === "partenaires") {
    const p = await db.referrer.findFirst({ where: { id: refId, organizationId: org }, select: { id: true } });
    if (!p) return { ok: false, error: "Partenaire introuvable." };
  } else if (canal === "sous-traitants") {
    const s = await db.sousTraitant.findFirst({ where: { id: refId, organizationId: org }, select: { id: true } });
    if (!s) return { ok: false, error: "Sous-traitant introuvable." };
  } else if (!ID_SOCIAL.test(refId)) {
    return { ok: false, error: "Conversation introuvable." };
  }
  const c = canalTraite(canal);
  const traiteLe = new Date();
  await db.messageTraite.upsert({
    where: { organizationId_canal_refId: { organizationId: org, canal: c, refId } },
    create: { organizationId: org, canal: c, refId, traiteLe, userId },
    update: { traiteLe, userId },
  });
  return { ok: true, traiteLe };
}
