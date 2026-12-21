"use server";
// Types de travaux des leads (plan 18 « Porte-à-porte », ticket T1.6) : choix à la main sur la fiche, réglage des types.
// Actions « leads.* » : sous la fonction « crm » (lib/acces/fonctions.ts).
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { action } from "@/server/action";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit } from "@/lib/audit";
import { classerALArrivee, assurerCategories } from "@/lib/leads/categorie";
import { avecMarqueCategorie, codeDepuisLibelle, COULEUR_VALIDE, ICONES_TYPES, lireMotsCles } from "@/lib/leads/categorie-regles";

interface Resultat {
  ok: boolean;
  error?: string;
  id?: string;
}

/**
 * Type de travaux choisi à la main (fiche du lead) : marqué dans details pour que le classement automatique ne le
 * remplace jamais. categorieId null = « Automatique » : la marque est retirée et le lead est reclassé (règles, IA en job).
 */
export const changerCategorie = action({ nom: "leads.changerCategorie", roles: ["ADMIN", "OFFICE"] }, () => async (user, leadId: string, categorieId: string | null): Promise<Resultat> => {
  const { db, orgId } = await prismaOrg();
  const lead = await db.lead.findFirst({ where: { id: leadId, organizationId: orgId }, select: { id: true, title: true, details: true, categorieTravauxId: true } });
  if (!lead) return { ok: false, error: "Lead introuvable." };
  let libelle = "Automatique";
  if (categorieId) {
    const c = await db.categorieTravaux.findFirst({ where: { id: categorieId, organizationId: orgId }, select: { id: true, libelle: true } });
    if (!c) return { ok: false, error: "Type de travaux introuvable." };
    libelle = c.libelle;
    await db.lead.update({
      where: { id: lead.id },
      data: { categorieTravauxId: c.id, details: avecMarqueCategorie(lead.details, true) as Prisma.InputJsonValue },
    });
  } else {
    await db.lead.update({ where: { id: lead.id }, data: { details: avecMarqueCategorie(lead.details, false) as Prisma.InputJsonValue } });
    await classerALArrivee(lead.id);
  }
  await recordAudit({ entityType: "LEAD", entityId: lead.id, action: "UPDATE", user, summary: `Type de travaux de « ${lead.title} » : ${libelle}` });
  revalidatePath(`/leads/${lead.id}`);
  revalidatePath("/clients");
  return { ok: true };
});

export interface SaisieCategorie {
  libelle: string;
  couleur: string;
  icone: string | null;
  ordre: number;
  actif: boolean;
  /** Mots-clés séparés par des virgules ou des lignes. */
  motsCles: string;
}

function valider(s: SaisieCategorie): { ok: true; data: Omit<SaisieCategorie, "motsCles"> & { motsCles: string[] } } | { ok: false; error: string } {
  const libelle = (s.libelle ?? "").trim().slice(0, 60);
  if (!libelle) return { ok: false, error: "Le libellé est obligatoire." };
  if (!COULEUR_VALIDE.test(s.couleur ?? "")) return { ok: false, error: "Couleur invalide (format #rrggbb)." };
  const icone = s.icone && (ICONES_TYPES as readonly string[]).includes(s.icone) ? s.icone : null;
  const ordre = Number.isFinite(Number(s.ordre)) ? Math.max(0, Math.min(999, Math.round(Number(s.ordre)))) : 0;
  return { ok: true, data: { libelle, couleur: s.couleur.toLowerCase(), icone, ordre, actif: !!s.actif, motsCles: lireMotsCles(s.motsCles ?? "").slice(0, 200) } };
}

/** Réglage d'un type (libellé, couleur, pictogramme, ordre, actif, mots-clés). On désactive, on ne supprime pas. */
export const enregistrerCategorie = action({ nom: "leads.enregistrerCategorie", roles: ["ADMIN"] }, () => async (user, id: string, saisie: SaisieCategorie): Promise<Resultat> => {
  const v = valider(saisie);
  if (!v.ok) return v;
  const { db, orgId } = await prismaOrg();
  const c = await db.categorieTravaux.findFirst({ where: { id, organizationId: orgId }, select: { id: true } });
  if (!c) return { ok: false, error: "Type de travaux introuvable." };
  await db.categorieTravaux.update({ where: { id: c.id }, data: v.data });
  await recordAudit({ entityType: "ORGANISATION", entityId: c.id, action: "UPDATE", user, summary: `Type de travaux « ${v.data.libelle} » modifié` });
  revalidatePath("/reglages/types-travaux");
  revalidatePath("/clients");
  return { ok: true, id: c.id };
});

/** Nouveau type (code tiré du libellé, unique dans l'organisation). */
export const ajouterCategorie = action({ nom: "leads.ajouterCategorie", roles: ["ADMIN"] }, () => async (user, saisie: SaisieCategorie): Promise<Resultat> => {
  const v = valider(saisie);
  if (!v.ok) return v;
  const { db, orgId } = await prismaOrg();
  await assurerCategories(orgId);
  const base = codeDepuisLibelle(v.data.libelle);
  let code = base;
  for (let i = 2; await db.categorieTravaux.findFirst({ where: { organizationId: orgId, code }, select: { id: true } }); i++) code = `${base}_${i}`;
  const c = await db.categorieTravaux.create({ data: { organizationId: orgId, code, ...v.data } });
  await recordAudit({ entityType: "ORGANISATION", entityId: c.id, action: "CREATE", user, summary: `Type de travaux « ${v.data.libelle} » ajouté` });
  revalidatePath("/reglages/types-travaux");
  return { ok: true, id: c.id };
});
