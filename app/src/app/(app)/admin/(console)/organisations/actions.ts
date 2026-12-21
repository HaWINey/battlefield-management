"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { prisma } from "@/lib/prisma";
import { journal } from "@/lib/journal";
import { creerOrganisation, CreationOrganisationRefusee } from "@/lib/organisation/creation";
import { envoyerAvis, envoyerInvitation, renvoyerInvitation } from "@/lib/organisation/invitation";

const schema = z.object({
  nom: z.string().trim().min(2, "Nom requis").max(200),
  raisonSociale: z.string().trim().max(200).optional(),
  courrielProprietaire: z.string().trim().max(200).optional(),
  nomProprietaire: z.string().trim().max(200).optional(),
});

/**
 * Nouvelle organisation (T7.9, R6 ; T13.5) — console de la plateforme seulement (roles: "plateforme").
 * Propriétaire : courriel OBLIGATOIRE (le compte de la plateforme n'appartient à aucune entreprise) ; compte existant → Membership ADMIN + courriel d'avis ;
 * courriel inconnu → nouveau compte + invitation à usage unique (72 h) par courriel.
 */
export const creerOrganisationAdmin = action({ nom: "admin.organisations.creer", roles: "plateforme" }, () => async (user, formData: FormData) => {
  const p = schema.safeParse(Object.fromEntries(formData));
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Formulaire invalide" };
  const courriel = p.data.courrielProprietaire?.toLowerCase() || "";
  if (!courriel) return { ok: false, error: "Courriel du propriétaire requis." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(courriel)) return { ok: false, error: "Courriel du propriétaire invalide." };
  const existant = await prisma.user.findUnique({ where: { email: courriel }, select: { id: true, name: true, email: true, platformRole: true } });
  if (existant?.platformRole) return { ok: false, error: "Ce courriel est celui d'un compte de la plateforme : il ne peut pas être propriétaire d'une entreprise." };
  try {
    const r = await creerOrganisation({
      nom: p.data.nom,
      raisonSociale: p.data.raisonSociale || null,
      proprietaireId: existant?.id,
      nouveauProprietaire: !existant ? { courriel, nom: p.data.nomProprietaire || "" } : undefined,
      par: user,
    });
    journal.info(`[organisations] ${p.data.nom} créée (${r.organizationId}) par ${user.id}`);
    let envoye: boolean | null = null;
    if (r.invitation) {
      const u = await prisma.user.findUniqueOrThrow({ where: { id: r.invitation.userId }, select: { name: true, email: true } });
      envoye = await envoyerInvitation({ organizationId: r.organizationId, organisation: p.data.nom, nom: u.name, courriel: u.email, jeton: r.invitation.jeton }, user);
    } else if (existant) {
      envoye = await envoyerAvis({ organizationId: r.organizationId, organisation: p.data.nom, nom: existant.name, courriel: existant.email }, user);
    }
    revalidatePath("/admin/organisations");
    return { ok: true, id: r.organizationId, invitation: !!r.invitation, envoye };
  } catch (e) {
    if (e instanceof CreationOrganisationRefusee) return { ok: false, error: e.message };
    throw e;
  }
});

/** Nouveau lien d'invitation (l'ancien est annulé) et nouveau courriel — SUPERADMIN seulement. */
export const renvoyerInvitationAdmin = action({ nom: "admin.organisations.renvoyerInvitation", roles: "plateforme" }, () => async (user, organizationId: string) => {
  if (typeof organizationId !== "string" || !organizationId) return { ok: false, error: "Organisation introuvable." };
  const r = await renvoyerInvitation(organizationId, user);
  if (!r.ok) return r;
  revalidatePath("/admin/organisations");
  return { ok: true, envoye: r.envoye };
});
