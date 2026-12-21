"use server";
import { exigerFonctionActive } from "@/lib/acces/droits";

import { revalidatePath } from "next/cache";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { requireRole } from "@/lib/session";
import { recordAudit } from "@/lib/audit";
import { ficheSaisieSchema, validerFiche, type Probleme } from "@/lib/fiches/validation";
import { synchroniserContenu } from "@/lib/fiches/donnees";
import type { FicheSaisie, TypePiece } from "@/lib/fiches/types";

const ROLES = ["ADMIN", "OFFICE"] as const; // + SUPERADMIN (toujours admis par requireRole)

function revalider(f: { id: string; clientId: string | null; leadId: string | null }) {
  revalidatePath(`/fiches/${f.id}`);
  if (f.clientId) revalidatePath(`/clients/${f.clientId}`);
  if (f.leadId) revalidatePath(`/leads/${f.leadId}`);
}

/**
 * Crée une fiche rattachée à un lead et/ou un client (au moins un).
 * Lead déjà converti → la fiche est aussi rattachée à son client (cascade à la suppression du client).
 * Démarre avec un rectangle de 4 murs non mesurés.
 */
export async function creerFiche(input: {
  type: TypePiece;
  leadId?: string | null;
  clientId?: string | null;
}): Promise<{ ok: boolean; id?: string; error?: string }> {
  await exigerFonctionActive("fiches"); // module 13 R6 (fonction incluse, côté serveur)
  const user = await requireRole(...ROLES);
  if (input.type !== "CUISINE" && input.type !== "SALLE_DE_BAIN") return { ok: false, error: "Type de pièce invalide." };
  let clientId = input.clientId || null;
  const leadId = input.leadId || null;
  if (!clientId && !leadId) return { ok: false, error: "Une fiche doit être rattachée à un client ou à un lead." };
  if (leadId) {
    const lead = await (await prismaOrg()).db.lead.findUnique({ where: { id: leadId }, select: { clientId: true } });
    if (!lead) return { ok: false, error: "Lead introuvable." };
    clientId = clientId ?? lead.clientId;
  }
  if (clientId && !(await (await prismaOrg()).db.client.findUnique({ where: { id: clientId }, select: { id: true } }))) {
    return { ok: false, error: "Client introuvable." };
  }

  const nom = input.type === "CUISINE" ? "Cuisine" : "Salle de bain";
  const organizationId = await getOrgId();
  const fiche = await (await prismaOrg()).db.fichePiece.create({
    data: {
      organizationId,
      type: input.type,
      nom,
      clientId,
      leadId,
      murs: {
        create: (["E", "S", "O", "N"] as const).map((direction, i) => ({ organizationId, ordre: i + 1, direction })),
      },
    },
  });
  await recordAudit({ entityType: "FICHE_PIECE", entityId: fiche.id, action: "CREATE", user, summary: `Fiche « ${nom} » créée` });
  revalider(fiche);
  return { ok: true, id: fiche.id };
}

/** Une entrée d'audit « modifiée » par fiche au plus toutes les 15 min (la sauvegarde est automatique). */
const AUDIT_FENETRE_MS = 15 * 60 * 1000;

/**
 * Enregistre toute la saisie (appelé par la SAUVEGARDE AUTOMATIQUE de l'éditeur).
 *
 * - Forme (Zod : types, entiers en mm, bornes) invalide → refus, rien n'est écrit.
 * - Erreurs de COHÉRENCE (contour pas encore refermé, élément qui dépasse…) →
 *   ENREGISTRÉ QUAND MÊME et renvoyées : pendant une saisie mur par mur le
 *   contour est forcément incomplet, et une valeur tapée sur un chantier ne
 *   doit jamais être perdue parce que la fiche n'est pas encore cohérente.
 *   Les erreurs restent affichées dans l'éditeur. Les cycles de placement ne
 *   peuvent pas être créés par l'interface (options désactivées) ; s'il en
 *   arrivait un, le plan ne boucle pas (geometrie.ts).
 */
export async function enregistrerFiche(
  id: string,
  saisie: FicheSaisie,
): Promise<{ ok: boolean; error?: string; erreurs?: Probleme[]; enregistreLe?: string; idsAttribues?: Record<string, string> }> {
  await exigerFonctionActive("fiches"); // module 13 R6 (fonction incluse, côté serveur)
  const user = await requireRole(...ROLES);
  const forme = ficheSaisieSchema.safeParse(saisie);
  if (!forme.success) {
    return { ok: false, error: "Saisie invalide : " + forme.error.issues.slice(0, 3).map((i) => `${i.path.join(".")} — ${i.message}`).join(" ; ") };
  }
  const avant = await (await prismaOrg()).db.fichePiece.findUnique({ where: { id }, select: { id: true, clientId: true, leadId: true } });
  if (!avant) return { ok: false, error: "Fiche introuvable." };

  const d = forme.data as FicheSaisie;
  // Un identifiant = une ligne : deux murs (ou deux éléments) avec la même ref écraseraient la même ligne.
  const enDouble = (refs: string[]) => refs.length !== new Set(refs).size;
  if (enDouble(d.murs.map((m) => m.ref)) || enDouble(d.elements.map((e) => e.ref))) {
    return { ok: false, error: "Saisie invalide : identifiant de mur ou d'élément en double." };
  }
  const { erreurs } = validerFiche(d);
  const { idsAttribues } = await (await prismaOrg()).db.$transaction((tx) => synchroniserContenu(tx, id, d, user.id));

  const recent = await (await prismaOrg()).db.auditLog.findFirst({
    where: { entityType: "FICHE_PIECE", entityId: id, action: "UPDATE", createdAt: { gte: new Date(Date.now() - AUDIT_FENETRE_MS) } },
    select: { id: true },
  });
  if (!recent) {
    await recordAudit({
      entityType: "FICHE_PIECE",
      entityId: id,
      action: "UPDATE",
      user,
      summary: `Fiche « ${d.nom} » modifiée — ${d.murs.length} murs, ${d.elements.length} éléments`,
    });
  }
  // La page de la fiche est toujours rendue à neuf (force-dynamic) : on ne la revalide pas
  // à chaque sauvegarde automatique, seulement les listes du lead et du client.
  if (avant.clientId) revalidatePath(`/clients/${avant.clientId}`);
  if (avant.leadId) revalidatePath(`/leads/${avant.leadId}`);
  return { ok: true, erreurs, enregistreLe: new Date().toISOString(), idsAttribues };
}

export async function supprimerFiche(id: string): Promise<{ ok: boolean; error?: string }> {
  await exigerFonctionActive("fiches"); // module 13 R6 (fonction incluse, côté serveur)
  const user = await requireRole(...ROLES);
  const f = await (await prismaOrg()).db.fichePiece.findUnique({ where: { id }, select: { id: true, nom: true, clientId: true, leadId: true } });
  if (!f) return { ok: false, error: "Fiche introuvable." };
  await (await prismaOrg()).db.fichePiece.delete({ where: { id } }); // murs et éléments : Cascade
  await recordAudit({ entityType: "FICHE_PIECE", entityId: id, action: "DELETE", user, summary: `Fiche « ${f.nom} » supprimée` });
  revalider(f);
  return { ok: true };
}
