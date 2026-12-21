"use server";

import { action } from "@/server/action";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { viderCacheIdentite } from "@/lib/organisation/parametres";
import { specimenEnPng } from "@/lib/pdf/specimen-cheque";
import { enregistrerFichierMarque } from "@/lib/marque/serveur";
import { AFFICHAGES_PRIX } from "@/lib/soumission-affichage-prix";
import { TYPES_RABAIS, erreurTermesRabais } from "@/lib/soumission-rabais";

const texte = z.string().trim().max(300).transform((v) => (v === "" ? null : v));
const schema = z.object({
  raisonSociale: z.string().trim().min(1, "Raison sociale requise").max(200),
  nomCommercial: z.string().trim().min(1, "Nom commercial requis").max(200),
  neq: texte, numeroTps: texte, numeroTvq: texte, licenceRbq: texte,
  adresse: texte, ville: texte, province: z.string().trim().length(2).default("QC"), codePostal: texte,
  telephone: texte, telephoneSoumissions: texte, courriel: texte, siteWeb: texte,
  couleurPrimaire: z.string().trim().regex(/^(#[0-9a-fA-F]{6})?$/, "Couleur : #RRGGBB").transform((v) => (v === "" ? null : v)),
  signatureCommunications: texte, representant: texte,
  piedFacture: z.string().trim().max(2000).transform((v) => (v === "" ? null : v)),
  // Encadré « Comment payer » des factures (virement Interac). Absent du formulaire = inchangé.
  interacCourriel: texte.optional(), interacQuestion: texte.optional(), interacReponse: texte.optional(),
  debutExercice: z.string().regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "Début d'exercice : MM-JJ"),
  conditionsPaiementJours: z.coerce.number().int().min(0).max(365),
  // Garantie par défaut des soumissions (mois ; 0 = aucune ; vide = habitude du gabarit). Absent du formulaire = inchangé.
  garantieMoisDefaut: z.string().trim().optional().transform((v, ctx) => {
    if (v === undefined) return undefined;
    if (v === "") return null;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n > 240) { ctx.addIssue({ code: "custom", message: "Garantie : nombre de mois de 0 à 240" }); return z.NEVER; }
    return n;
  }),
  garantieTexteDefaut: z.string().trim().max(600).optional().transform((v) => (v === undefined ? undefined : v === "" ? null : v)),
  // Prix de chaque option sur la page de signature des soumissions. Absent du formulaire (ou vide) = inchangé.
  // Rabais de signature rapide (décompte sur la page de signature). Absents du formulaire = inchangés.
  rabaisSignatureActif: z.preprocess((v) => (v === undefined || v === "" ? undefined : v === true || v === "true" || v === "on" || v === "1"), z.boolean().optional()),
  rabaisSignatureHeures: z.preprocess((v) => (v === undefined || v === "" ? undefined : Number(v)), z.number().int("Rabais : délai en heures entières").min(1, "Rabais : délai d'au moins 1 heure").max(1440, "Rabais : délai de 1440 heures au plus").optional()),
  rabaisSignatureType: z.preprocess((v) => (v === undefined || v === "" ? undefined : v), z.enum(TYPES_RABAIS, { message: "Rabais : POURCENTAGE ou MONTANT" }).optional()),
  rabaisSignatureValeur: z.preprocess((v) => (v === undefined || v === "" ? undefined : Number(String(v).replace(",", "."))), z.number({ message: "Rabais : valeur en chiffres" }).min(0, "Rabais : valeur positive").max(100000).optional()),
  affichagePrixOptions: z.preprocess((v) => (v === "" || v === null ? undefined : v), z.enum(AFFICHAGES_PRIX, { message: "Prix des options : Avant taxes, Taxes incluses ou Les deux" }).optional()),
});

export const enregistrerEntreprise = action({ nom: "admin.entreprise.enregistrer", roles: ["ADMIN"] }, () => async (user, formData: FormData) => {
  const p = schema.safeParse(Object.fromEntries(formData));
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Formulaire invalide" };
  const d = p.data;
  if (d.rabaisSignatureValeur !== undefined || d.rabaisSignatureType !== undefined) {
    const actuel = await prismaPourOrg(prisma, await getOrgId()).organizationSettings.findFirst({ select: { rabaisSignatureType: true, rabaisSignatureValeur: true } });
    const err = erreurTermesRabais({ type: d.rabaisSignatureType ?? actuel?.rabaisSignatureType, valeur: d.rabaisSignatureValeur ?? Number(actuel?.rabaisSignatureValeur ?? 0) });
    if (err) return { ok: false, error: err };
  }
  const organizationId = await getOrgId();
  const db = prismaPourOrg(prisma, organizationId);
  const avant = await db.organizationSettings.findUniqueOrThrow({ where: { organizationId } });
  await db.organizationSettings.update({ where: { organizationId }, data: d });
  const changes: Record<string, { from: string; to: string }> = {};
  for (const [k, v] of Object.entries(d)) {
    if (v === undefined) continue;
    const a = (avant as Record<string, unknown>)[k];
    if (String(a ?? "") !== String(v ?? "")) changes[k] = { from: String(a ?? ""), to: String(v ?? "") };
  }
  await recordAudit({ entityType: "ORGANISATION", entityId: organizationId, action: "UPDATE", user, summary: "Paramètres de l'entreprise modifiés", changes });
  viderCacheIdentite(organizationId);
  revalidatePath("/admin/entreprise");
  return { ok: true };
});

/**
 * Spécimen de chèque imprimé au bas des factures (« Paiement par dépôt direct ») : image (PNG, JPEG, WebP) ou PDF
 * (1re page), converti en PNG et rangé au stockage de l'organisation.
 */
export const deposerSpecimenCheque = action({ nom: "admin.entreprise.deposerSpecimen", roles: ["ADMIN"] }, () => async (user, fd: FormData) => {
  const f = fd.get("fichier");
  if (!(f instanceof File) || f.size === 0) return { ok: false, error: "Aucun fichier." };
  if (f.size > 10 * 1024 * 1024) return { ok: false, error: "Fichier trop gros (10 Mo au plus)." };
  const r = await specimenEnPng(Buffer.from(await f.arrayBuffer()), f.type);
  if (!r.ok) return r;
  const organizationId = await getOrgId();
  const id = await enregistrerFichierMarque({ org: organizationId, userId: user.id, nom: `Spécimen de chèque — ${f.name.slice(0, 150)}`, type: "image/png", contenu: r.png, extension: ".png" });
  await prismaPourOrg(prisma, organizationId).organizationSettings.update({ where: { organizationId }, data: { specimenChequeDocumentId: id } });
  await recordAudit({ entityType: "ORGANISATION", entityId: organizationId, action: "UPDATE", user, summary: "Spécimen de chèque déposé (imprimé au bas des factures)" });
  viderCacheIdentite(organizationId);
  revalidatePath("/admin/entreprise");
  revalidatePath("/reglages", "layout");
  return { ok: true };
});

/**
 * Prend comme spécimen de chèque un fichier DÉJÀ dans les Fichiers du CRM (image ou PDF) : même conversion que le dépôt.
 * Sert au connecteur MCP, qui ne peut pas téléverser de fichier.
 */
export const choisirSpecimenCheque = action({ nom: "admin.entreprise.choisirSpecimen", roles: ["ADMIN"] }, () => async (user, documentId: string) => {
  const organizationId = await getOrgId();
  const db = prismaPourOrg(prisma, organizationId);
  const doc = await db.document.findFirst({ where: { id: String(documentId ?? "") }, select: { nom: true, cheminFichier: true, type: true, taille: true } });
  if (!doc) return { ok: false, error: "Fichier introuvable dans les Fichiers de l'entreprise." };
  if ((doc.taille ?? 0) > 10 * 1024 * 1024) return { ok: false, error: "Fichier trop gros (10 Mo au plus)." };
  const { stockage } = await import("@/lib/storage");
  const brut = await stockage(organizationId).get(doc.cheminFichier).catch(() => null);
  if (!brut) return { ok: false, error: "Contenu du fichier illisible." };
  const r = await specimenEnPng(brut, doc.type ?? "");
  if (!r.ok) return r;
  const id = await enregistrerFichierMarque({ org: organizationId, userId: user.id, nom: `Spécimen de chèque — ${doc.nom.slice(0, 150)}`, type: "image/png", contenu: r.png, extension: ".png" });
  await db.organizationSettings.update({ where: { organizationId }, data: { specimenChequeDocumentId: id } });
  await recordAudit({ entityType: "ORGANISATION", entityId: organizationId, action: "UPDATE", user, summary: `Spécimen de chèque choisi parmi les fichiers (« ${doc.nom.slice(0, 80)} »)` });
  viderCacheIdentite(organizationId);
  revalidatePath("/admin/entreprise");
  revalidatePath("/reglages", "layout");
  return { ok: true };
});

/** Retire le spécimen des factures (le fichier reste dans les documents de l'entreprise). */
export const retirerSpecimenCheque = action({ nom: "admin.entreprise.retirerSpecimen", roles: ["ADMIN"] }, () => async (user) => {
  const organizationId = await getOrgId();
  await prismaPourOrg(prisma, organizationId).organizationSettings.update({ where: { organizationId }, data: { specimenChequeDocumentId: null } });
  await recordAudit({ entityType: "ORGANISATION", entityId: organizationId, action: "UPDATE", user, summary: "Spécimen de chèque retiré des factures" });
  viderCacheIdentite(organizationId);
  revalidatePath("/admin/entreprise");
  revalidatePath("/reglages", "layout");
  return { ok: true };
});
