"use server";

import { documentsPersonnelsDe } from "@/lib/portail/operatrice";
import { effacerFichiersOrphelins } from "@/lib/fichiers/effacement";
import { z } from "zod";
import { courrielFacultatif } from "@/lib/validation-champs";
import { revalidatePath } from "next/cache";
import { prismaOrg } from "@/lib/organisation/db";
import { existeDansOrg } from "@/lib/organisation/exiger";
import { reglagesOrg } from "@/lib/reglages";
import { recordAudit } from "@/lib/audit";
import { action, type ResultatAction } from "@/server/action";
import { champsDesProblemes } from "@/components/ui/champ-logique";
import { SPECIALITES } from "@/lib/sous-traitants/specialites";
import type { EchangesSt, PieceVue } from "@/lib/sous-traitants/types-echanges";
import { requireRole } from "@/lib/session";

type ActionResult = ResultatAction;
const ROLES = { roles: ["ADMIN", "OFFICE"] } as const;

const schema = z.object({
  nom: z.string().trim().min(1, "Le nom est requis"),
  contactNom: z.string().trim().optional(),
  specialite: z.enum(SPECIALITES, { errorMap: () => ({ message: "Choisissez une spécialité de la liste" }) }),
  phone: z.string().trim().optional(),
  email: courrielFacultatif("Courriel invalide"),
  website: z.string().trim().optional(),
  facebook: z.string().trim().optional(),
  instagram: z.string().trim().optional(),
  linkedin: z.string().trim().optional(),
  ville: z.string().trim().optional(),
  statut: z.enum(["NOUVEAU", "RENCONTRE", "ACTIF", "INACTIF"]),
  tarifs: z.string().trim().optional(),
  notes: z.string().trim().optional(),
  rappelContactAt: z.string().trim().optional(),
});

function n(v: string | undefined): string | null {
  return v && v.length > 0 ? v : null;
}

function parse(formData: FormData) {
  return schema.safeParse({
    nom: formData.get("nom"),
    contactNom: formData.get("contactNom") ?? "",
    specialite: formData.get("specialite"),
    phone: formData.get("phone") ?? "",
    email: formData.get("email") ?? "",
    website: formData.get("website") ?? "",
    facebook: formData.get("facebook") ?? "",
    instagram: formData.get("instagram") ?? "",
    linkedin: formData.get("linkedin") ?? "",
    ville: formData.get("ville") ?? "",
    statut: formData.get("statut") ?? "NOUVEAU",
    tarifs: formData.get("tarifs") ?? "",
    notes: formData.get("notes") ?? "",
    rappelContactAt: formData.get("rappelContactAt") ?? "",
  });
}

function payload(d: z.infer<typeof schema>) {
  return {
    nom: d.nom,
    contactNom: n(d.contactNom),
    specialite: d.specialite,
    phone: n(d.phone),
    email: n(d.email),
    website: n(d.website),
    facebook: n(d.facebook),
    instagram: n(d.instagram),
    linkedin: n(d.linkedin),
    ville: n(d.ville),
    statut: d.statut,
    tarifs: n(d.tarifs),
    notes: n(d.notes),
    rappelContactAt: d.rappelContactAt ? new Date(`${d.rappelContactAt}T09:00:00`) : null,
  };
}

export const createSousTraitant = action({ nom: "sous-traitants.creer", roles: [...ROLES.roles] }, () => async (user, formData: FormData): Promise<ActionResult> => {
  const { db, orgId } = await prismaOrg();
  const parsed = parse(formData);
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Données invalides", champs: champsDesProblemes(parsed.error.issues) };
  const st = await db.sousTraitant.create({ data: { ...payload(parsed.data), organizationId: orgId } });
  await recordAudit({
    entityType: "SOUS_TRAITANT",
    entityId: st.id,
    action: "CREATE",
    user,
    summary: `Sous-traitant « ${st.nom} » (${st.specialite}) ajouté`,
  });
  revalidatePath("/sous-traitants");
  return { ok: true, id: st.id };
});

export const updateSousTraitant = action({ nom: "sous-traitants.modifier", roles: [...ROLES.roles] }, () => async (user, id: string, formData: FormData): Promise<ActionResult> => {
  const { db } = await prismaOrg();
  const parsed = parse(formData);
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Données invalides", champs: champsDesProblemes(parsed.error.issues) };
  const st = await db.sousTraitant.update({ where: { id }, data: payload(parsed.data) });
  await recordAudit({
    entityType: "SOUS_TRAITANT",
    entityId: id,
    action: "UPDATE",
    user,
    summary: `Sous-traitant « ${st.nom} » mis à jour`,
  });
  revalidatePath("/sous-traitants");
  return { ok: true, id };
});

export const deleteSousTraitant = action({ nom: "sous-traitants.supprimer", roles: [...ROLES.roles] }, () => async (user, id: string): Promise<ActionResult> => {
  const { db } = await prismaOrg();
  const before = await db.sousTraitant.findUnique({ where: { id } });
  // Loi 25 : ses documents personnels (conformité, son dossier) partent avec lui, fichiers compris.
  // Ses comptes du portail sont supprimés en cascade ; ses photos de chantier restent au projet.
  const personnels = await documentsPersonnelsDe(id);
  await db.$transaction([
    db.document.deleteMany({ where: { id: { in: personnels.map((d) => d.id) } } }),
    db.sousTraitant.delete({ where: { id } }),
  ]);
  await effacerFichiersOrphelins(personnels.map((d) => ({ docId: d.id, nomInterne: d.cheminFichier })));
  await recordAudit({
    entityType: "SOUS_TRAITANT",
    entityId: id,
    action: "DELETE",
    user,
    summary: `Sous-traitant « ${before?.nom ?? id} » supprimé`,
  });
  revalidatePath("/sous-traitants");
  return { ok: true };
});

/** « Contact fait » : horodate le dernier contact et repousse (ou efface) la relance. */
export const marquerContactFait = action({ nom: "sous-traitants.contact-fait", roles: [...ROLES.roles] }, () => async (
  _user,
  id: string,
  prochaineRelanceJours?: number,
): Promise<ActionResult> => {
  const rappel = prochaineRelanceJours
    ? new Date(Date.now() + prochaineRelanceJours * 86_400_000)
    : null;
  if (rappel) rappel.setHours(9, 0, 0, 0);
  const { db } = await prismaOrg();
  await db.sousTraitant.update({
    where: { id },
    data: { dernierContactAt: new Date(), rappelContactAt: rappel },
  });
  revalidatePath("/sous-traitants");
  return { ok: true, id };
});

/** Changement de statut rapide depuis la table. */
export const setSousTraitantStatut = action({ nom: "sous-traitants.statut", roles: [...ROLES.roles] }, () => async (
  _user,
  id: string,
  statut: "NOUVEAU" | "RENCONTRE" | "ACTIF" | "INACTIF",
): Promise<ActionResult> => {
  const { db } = await prismaOrg();
  await db.sousTraitant.update({ where: { id }, data: { statut } });
  revalidatePath("/sous-traitants");
  return { ok: true, id };
});

// ── Demande de prix : échanges, prix reçus, validation (2026-11-07) ──────────


const num = (d: unknown) => (d === null || d === undefined ? null : Number(d));

/** Conversation, pièces jointes et prix d'un sous-traitant (fenêtre « Échanges & prix »). */
export async function echangesSousTraitant(id: string): Promise<EchangesSt> {
  const { db } = await prismaOrg();
  await requireRole("ADMIN", "OFFICE");
  const [st, messages, prix, relances, coupee] = await Promise.all([
    db.sousTraitant.findUnique({ where: { id }, select: { gamme: true, descriptionService: true } }),
    db.sousTraitantMessage.findMany({ where: { sousTraitantId: id }, orderBy: { createdAt: "asc" }, take: 200 }),
    db.prixSousTraitant.findMany({ where: { sousTraitantId: id }, orderBy: [{ statut: "asc" }, { createdAt: "desc" }] }),
    (await prismaOrg()).db.scheduledJob.count({ where: { type: "DEMANDE_PRIX_ST", status: "PENDING", payload: { path: ["sousTraitantId"], equals: id } } }),
    (await reglagesOrg()).lire(`st-ia-off:${id}`),
  ]);
  return {
    gamme: st?.gamme ?? null,
    descriptionService: st?.descriptionService ?? null,
    relances,
    iaCoupee: coupee !== null,
    messages: messages.map((m) => ({
      id: m.id, sens: m.sens, sujet: m.sujet, corps: m.corps, providerId: m.providerId, createdAt: m.createdAt.toISOString(),
      pieces: ((m.piecesJointes as unknown as PieceVue[] | null) ?? []).map((p) => ({ nom: p.nom, fichier: p.fichier, mime: p.mime, taille: p.taille })),
    })),
    prix: prix.map((p) => ({
      id: p.id, cle: p.cle, libelle: p.libelle, unite: p.unite, prix: num(p.prix), prixMin: num(p.prixMin), prixMax: num(p.prixMax),
      note: p.note, source: p.source, statut: p.statut, prefere: p.prefere, createdAt: p.createdAt.toISOString(),
    })),
  };
}

/** Valider / rejeter / corriger un prix reçu. Valider avec `prefere` = sous-traitant préféré pour cet article. */
export const majPrixSousTraitant = action({ nom: "sous-traitants.prix", roles: [...ROLES.roles] }, () => async (
  user,
  prixId: string,
  m: { statut?: "VALIDE" | "REJETE" | "A_VALIDER"; prix?: number | null; unite?: string; prefere?: boolean },
): Promise<ActionResult> => {
  const { db } = await prismaOrg();
  const p = await db.prixSousTraitant.findUniqueOrThrow({ where: { id: prixId } });
  if (m.prefere && p.cle) {
    await db.prixSousTraitant.updateMany({ where: { cle: p.cle, prefere: true, id: { not: p.id } }, data: { prefere: false } });
  }
  const statut = m.prefere ? "VALIDE" : m.statut;
  await db.prixSousTraitant.update({
    where: { id: prixId },
    data: {
      ...(statut ? { statut, valideAt: statut === "VALIDE" ? new Date() : null } : {}),
      ...(m.prix !== undefined ? { prix: m.prix } : {}),
      ...(m.unite ? { unite: m.unite.slice(0, 30) } : {}),
      ...(m.prefere !== undefined ? { prefere: m.prefere } : statut && statut !== "VALIDE" ? { prefere: false } : {}),
    },
  });
  await recordAudit({ entityType: "SOUS_TRAITANT", entityId: p.sousTraitantId, action: "UPDATE", user, summary: `Prix « ${p.libelle} » : ${statut ?? "modifié"}${m.prefere ? " (préféré)" : ""}` });
  revalidatePath("/sous-traitants");
  return { ok: true, id: prixId };
});

/** Arrêter (ou reprendre) la demande de prix et l'IA pour un sous-traitant. */
export const couperIaSousTraitant = action({ nom: "sous-traitants.ia", roles: [...ROLES.roles] }, () => async (user, id: string, couper: boolean): Promise<ActionResult> => {
  // Audit « 2e organisation » (ISO-OBJ-MODIF-77) : l'id vient du client ; un sous-traitant d'une autre compagnie = introuvable.
  if (!(await existeDansOrg((await prismaOrg()).db, "sousTraitant", id || "?"))) return { ok: false, error: "Sous-traitant introuvable." };
  const cle = `st-ia-off:${id}`;
  if (couper) {
    await (await reglagesOrg()).creerSiAbsent(cle, new Date().toISOString());
    await (await prismaOrg()).db.scheduledJob.updateMany({ where: { type: { in: ["DEMANDE_PRIX_ST", "REPONSE_SOUS_TRAITANT"] }, status: "PENDING", payload: { path: ["sousTraitantId"], equals: id } }, data: { status: "CANCELLED" } });
  } else {
    await (await reglagesOrg()).supprimer(cle);
  }
  await recordAudit({ entityType: "SOUS_TRAITANT", entityId: id, action: "UPDATE", user, summary: couper ? "Demande de prix et IA arrêtées" : "IA reprise" });
  revalidatePath("/sous-traitants");
  return { ok: true, id };
});
