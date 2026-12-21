"use server";
import { exigerFonctionActive } from "@/lib/acces/droits";

import { prisma } from "@/lib/prisma";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { requireRole } from "@/lib/session";
import { recordAudit } from "@/lib/audit";
import { chargerVariantes } from "@/lib/fiches/variantes-donnees";
import { estCleFini, nomParDefaut, type VarianteSaisie } from "@/lib/fiches/variantes";
import type { CategorieFini } from "@/lib/fiches/finis";
import type { ElementSaisie } from "@/lib/fiches/types";
import { cyclesDePlacement, ficheSaisieSchema } from "@/lib/fiches/validation";
import { synchroniserElementsVariante } from "@/lib/fiches/donnees";

/**
 * Actions des variantes (lot 1). Une variante ne porte que des CHOIX : jamais une
 * mesure. Toutes renvoient la liste à jour des variantes de la fiche.
 */
type Resultat = { ok: boolean; error?: string; variantes?: VarianteSaisie[]; id?: string };

const ROLES = ["ADMIN", "OFFICE"] as const;

async function varianteDe(id: string) {
  return (await prismaOrg()).db.variantePiece.findUnique({ where: { id }, select: { id: true, ficheId: true, nom: true } });
}

async function journal(user: { id: string; name?: string | null; email?: string | null }, ficheId: string, summary: string) {
  await recordAudit({ entityType: "FICHE_PIECE", entityId: ficheId, action: "UPDATE", user, summary });
}

export async function creerVariante(ficheId: string): Promise<Resultat> {
  await exigerFonctionActive("fiches"); // module 13 R6 (fonction incluse, côté serveur)
  const user = await requireRole(...ROLES);
  const fiche = await (await prismaOrg()).db.fichePiece.findUnique({ where: { id: ficheId }, select: { id: true } });
  if (!fiche) return { ok: false, error: "Fiche introuvable." };
  const existantes = await (await prismaOrg()).db.variantePiece.findMany({ where: { ficheId }, select: { nom: true, ordre: true } });
  const nom = nomParDefaut(existantes.map((v) => v.nom));
  const ordre = Math.max(0, ...existantes.map((v) => v.ordre)) + 1;
  const v = await (await prismaOrg()).db.variantePiece.create({ data: { organizationId: await getOrgId(), ficheId, nom, ordre } });
  await journal(user, ficheId, `Variante « ${nom} » créée`);
  return { ok: true, id: v.id, variantes: await chargerVariantes(ficheId) };
}

export async function renommerVariante(id: string, nom: string): Promise<Resultat> {
  await exigerFonctionActive("fiches"); // module 13 R6 (fonction incluse, côté serveur)
  const user = await requireRole(...ROLES);
  const propre = nom.trim().slice(0, 80);
  if (!propre) return { ok: false, error: "Donnez un nom à la variante." };
  const v = await varianteDe(id);
  if (!v) return { ok: false, error: "Variante introuvable." };
  await (await prismaOrg()).db.variantePiece.update({ where: { id }, data: { nom: propre } });
  if (propre !== v.nom) await journal(user, v.ficheId, `Variante « ${v.nom} » renommée « ${propre} »`);
  return { ok: true, variantes: await chargerVariantes(v.ficheId) };
}

export async function supprimerVariante(id: string): Promise<Resultat> {
  await exigerFonctionActive("fiches"); // module 13 R6 (fonction incluse, côté serveur)
  const user = await requireRole(...ROLES);
  const v = await varianteDe(id);
  if (!v) return { ok: false, error: "Variante introuvable." };
  // Cascade : ses marques « retiré » et ses éléments propres. Jamais une mesure de la pièce.
  await (await prismaOrg()).db.variantePiece.delete({ where: { id } });
  await journal(user, v.ficheId, `Variante « ${v.nom} » supprimée`);
  return { ok: true, variantes: await chargerVariantes(v.ficheId) };
}

/** Échange la variante avec sa voisine (gauche = -1, droite = +1). L'ordre est unique par fiche. */
export async function deplacerVariante(id: string, sens: -1 | 1): Promise<Resultat> {
  await exigerFonctionActive("fiches"); // module 13 R6 (fonction incluse, côté serveur)
  await requireRole(...ROLES);
  const v = await (await prismaOrg()).db.variantePiece.findUnique({ where: { id }, select: { ficheId: true, ordre: true } });
  if (!v) return { ok: false, error: "Variante introuvable." };
  const voisine = await (await prismaOrg()).db.variantePiece.findFirst({
    where: { ficheId: v.ficheId, ordre: sens < 0 ? { lt: v.ordre } : { gt: v.ordre } },
    orderBy: { ordre: sens < 0 ? "desc" : "asc" },
    select: { id: true, ordre: true },
  });
  if (voisine) {
    await prisma.$transaction([
      (await prismaOrg()).db.variantePiece.update({ where: { id }, data: { ordre: -1 } }),
      (await prismaOrg()).db.variantePiece.update({ where: { id: voisine.id }, data: { ordre: v.ordre } }),
      (await prismaOrg()).db.variantePiece.update({ where: { id }, data: { ordre: voisine.ordre } }),
    ]);
  }
  return { ok: true, variantes: await chargerVariantes(v.ficheId) };
}

/** Marque (ou démarque) un MUR de la pièce comme retiré dans la variante. */
export async function basculerMurRetire(varianteId: string, murId: string, retire: boolean): Promise<Resultat> {
  await exigerFonctionActive("fiches"); // module 13 R6 (fonction incluse, côté serveur)
  await requireRole(...ROLES);
  const v = await varianteDe(varianteId);
  if (!v) return { ok: false, error: "Variante introuvable." };
  const mur = await (await prismaOrg()).db.murPiece.findUnique({ where: { id: murId }, select: { ficheId: true } });
  if (!mur || mur.ficheId !== v.ficheId) return { ok: false, error: "Ce mur n'appartient pas à cette pièce (enregistrez la pièce, puis réessayez)." };
  if (retire) await (await prismaOrg()).db.varianteMurRetire.upsert({ where: { varianteId_murId: { varianteId, murId } }, create: { organizationId: await getOrgId(), varianteId, murId }, update: {} });
  else await (await prismaOrg()).db.varianteMurRetire.deleteMany({ where: { varianteId, murId } });
  return { ok: true, variantes: await chargerVariantes(v.ficheId) };
}

/** Masque (ou réaffiche) un élément de la PIÈCE dans la variante. */
export async function basculerElementRetire(varianteId: string, elementId: string, retire: boolean): Promise<Resultat> {
  await exigerFonctionActive("fiches"); // module 13 R6 (fonction incluse, côté serveur)
  await requireRole(...ROLES);
  const v = await varianteDe(varianteId);
  if (!v) return { ok: false, error: "Variante introuvable." };
  const el = await (await prismaOrg()).db.elementPiece.findUnique({ where: { id: elementId }, select: { ficheId: true, varianteId: true } });
  if (!el || el.ficheId !== v.ficheId || el.varianteId !== null) {
    return { ok: false, error: "Cet élément n'appartient pas à cette pièce (enregistrez la pièce, puis réessayez)." };
  }
  if (retire) await (await prismaOrg()).db.varianteElementRetire.upsert({ where: { varianteId_elementId: { varianteId, elementId } }, create: { organizationId: await getOrgId(), varianteId, elementId }, update: {} });
  else await (await prismaOrg()).db.varianteElementRetire.deleteMany({ where: { varianteId, elementId } });
  return { ok: true, variantes: await chargerVariantes(v.ficheId) };
}

const COLONNE_FINI: Record<CategorieFini, "finiArmoires" | "finiComptoir" | "finiPlancher"> = {
  armoires: "finiArmoires",
  comptoir: "finiComptoir",
  plancher: "finiPlancher",
};

/** « Partir de zéro », finis, notes. Les clés de finis sont validées contre le catalogue. */
export async function majVariante(
  id: string,
  champs: { partirDeZero?: boolean; finis?: Partial<Record<CategorieFini, string>>; notes?: string | null },
): Promise<Resultat> {
  await exigerFonctionActive("fiches"); // module 13 R6 (fonction incluse, côté serveur)
  await requireRole(...ROLES);
  const v = await varianteDe(id);
  if (!v) return { ok: false, error: "Variante introuvable." };
  const data: Record<string, unknown> = {};
  if (typeof champs.partirDeZero === "boolean") data.partirDeZero = champs.partirDeZero;
  for (const [cat, cle] of Object.entries(champs.finis ?? {}) as [CategorieFini, string][]) {
    if (!(cat in COLONNE_FINI) || !estCleFini(cat, cle)) return { ok: false, error: "Fini inconnu." };
    data[COLONNE_FINI[cat]] = cle;
  }
  if (champs.notes !== undefined) data.notes = champs.notes?.trim().slice(0, 4000) || null;
  await (await prismaOrg()).db.variantePiece.update({ where: { id }, data });
  return { ok: true, variantes: await chargerVariantes(v.ficheId) };
}

/** Même fenêtre que la Pièce : au plus une entrée « modifiée » par fiche toutes les 15 min. */
const AUDIT_FENETRE_MS = 15 * 60 * 1000;

/**
 * Éléments PROPRES à une variante (sauvegarde automatique de l'onglet de la variante).
 * Ne touche QUE les éléments de cette variante — jamais la pièce, jamais une autre variante.
 */
export async function enregistrerElementsVariante(
  varianteId: string,
  elements: ElementSaisie[],
): Promise<{ ok: boolean; error?: string; enregistreLe?: string; idsAttribues?: Record<string, string> }> {
  await exigerFonctionActive("fiches"); // module 13 R6 (fonction incluse, côté serveur)
  const user = await requireRole(...ROLES);
  const forme = ficheSaisieSchema.shape.elements.safeParse(elements);
  if (!forme.success) {
    return { ok: false, error: "Saisie invalide : " + forme.error.issues.slice(0, 3).map((i) => `${i.path.join(".")} — ${i.message}`).join(" ; ") };
  }
  const d = forme.data as ElementSaisie[];
  if (d.length !== new Set(d.map((e) => e.ref)).size) return { ok: false, error: "Saisie invalide : identifiant d'élément en double." };
  // Les éléments de la pièce ne visent jamais un élément de variante : une boucle ne peut venir que d'ici.
  if (cyclesDePlacement({ elements: d }).length) return { ok: false, error: "Placement en boucle entre éléments de la variante." };
  const v = await varianteDe(varianteId);
  if (!v) return { ok: false, error: "Variante introuvable." };

  const { idsAttribues } = await (await prismaOrg()).db.$transaction((tx) => synchroniserElementsVariante(tx, v.ficheId, varianteId, d));

  const recent = await (await prismaOrg()).db.auditLog.findFirst({
    where: { entityType: "FICHE_PIECE", entityId: v.ficheId, action: "UPDATE", createdAt: { gte: new Date(Date.now() - AUDIT_FENETRE_MS) } },
    select: { id: true },
  });
  if (!recent) await journal(user, v.ficheId, `Variante « ${v.nom} » — ${d.length} élément${d.length > 1 ? "s" : ""} proposé${d.length > 1 ? "s" : ""}`);
  return { ok: true, enregistreLe: new Date().toISOString(), idsAttribues };
}
