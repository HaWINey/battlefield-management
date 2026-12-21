/**
 * BrandKit — lecture et écriture (module 13 T13.7). Une ligne par organisation (table d'organisation, RLS) ;
 * toute écriture passe par prismaPourOrg et vide le cache de l'identité (getIdentite porte la marque).
 */
import { z } from "zod";
import type { BrandKit, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { getIdentite, viderCacheIdentite } from "@/lib/organisation/parametres";
import { normaliserHex, texteSur } from "./couleurs";
import { lirePolice, PREFIXE_FICHIER } from "./polices";

export const lireBrandKit = (org: string): Promise<BrandKit | null> =>
  prismaPourOrg(prisma, org).brandKit.findUnique({ where: { organizationId: org } });

const hexOuVide = z.string().trim().transform((v, ctx) => {
  if (v === "") return null;
  const h = normaliserHex(v);
  if (!h) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Couleur invalide : ${v} (#RRGGBB)` });
  return h;
});
const police = z.string().trim().max(80).transform((v, ctx) => {
  if (v === "") return null;
  if (!lirePolice(v)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Police non permise : ${v}` });
  return v.startsWith(PREFIXE_FICHIER) ? v : lirePolice(v)?.type === "google" ? (lirePolice(v) as { nom: string }).nom : null;
});
const texte = (max: number) => z.string().trim().max(max).transform((v) => (v === "" ? null : v));

/** Valeurs saisies sur /parametres/marque (chaque champ validé ou corrigé par l'utilisateur). */
export const schemaValeursMarque = z.object({
  couleurPrimaire: z.string().trim().transform((v, ctx) => {
    const h = normaliserHex(v);
    if (!h) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Couleur primaire requise (#RRGGBB)" });
    return h ?? "";
  }),
  couleurSecondaire: hexOuVide,
  couleurAccent: hexOuVide,
  /** « auto » : calculée (R20) ; sinon imposée. */
  couleurTexteSurPrimaire: z.string().trim().transform((v, ctx) => {
    if (v === "" || v === "auto") return "auto" as const;
    const h = normaliserHex(v);
    if (h !== "#ffffff" && h !== "#000000") ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Texte sur primaire : blanc ou noir" });
    return h ?? "auto";
  }),
  policeTitres: police,
  policeTexte: police,
  rayonBordure: z.string().trim().transform((v, ctx) => {
    if (v === "") return null;
    if (!/^(0|\d{1,2}(\.\d{1,3})?(rem|px))$/.test(v)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Rayon : ex. 0.5rem ou 8px" });
    return v;
  }),
  tonCommunication: texte(600),
  signatureCourriel: texte(80),
});
export type ValeursMarque = z.output<typeof schemaValeursMarque>;

/** Polices « fichier:<id> » : le document doit appartenir à l'organisation. */
async function verifierPolicesFichier(org: string, v: ValeursMarque): Promise<string | null> {
  for (const p of [v.policeTitres, v.policeTexte]) {
    const l = lirePolice(p);
    if (l?.type !== "fichier") continue;
    const d = await prismaPourOrg(prisma, org).document.findFirst({ where: { id: l.documentId }, select: { id: true } });
    if (!d) return "Fichier de police introuvable.";
  }
  return null;
}

/** Enregistre (crée au besoin) le BrandKit validé par l'utilisateur. */
export async function enregistrerValeursMarque(org: string, v: ValeursMarque): Promise<{ ok: true; kit: BrandKit } | { ok: false; error: string }> {
  const err = await verifierPolicesFichier(org, v);
  if (err) return { ok: false, error: err };
  const data = {
    couleurPrimaire: v.couleurPrimaire,
    couleurSecondaire: v.couleurSecondaire,
    couleurAccent: v.couleurAccent,
    couleurTexteSurPrimaire: v.couleurTexteSurPrimaire === "auto" ? texteSur(v.couleurPrimaire) : v.couleurTexteSurPrimaire,
    policeTitres: v.policeTitres,
    policeTexte: v.policeTexte,
    rayonBordure: v.rayonBordure,
    tonCommunication: v.tonCommunication,
    signatureCourriel: v.signatureCourriel,
    valideLe: new Date(),
  };
  const kit = await prismaPourOrg(prisma, org).brandKit.upsert({
    where: { organizationId: org },
    create: { organizationId: org, ...data },
    update: data,
  });
  viderCacheIdentite(org);
  return { ok: true, kit };
}

/** Champs d'un BrandKit modifiables hors du formulaire (fichiers, extraction). */
type Partiel = Partial<Pick<BrandKit, "logoDocumentId" | "logoSombreDocumentId" | "iconeDocumentId" | "policeTitres" | "policeTexte" | "sourceDocumentIds">> & {
  extractionIa?: Prisma.InputJsonValue;
};

/** Met à jour quelques champs ; sans BrandKit, le crée à partir de la marque courante (couleur des paramètres). */
export async function majBrandKit(org: string, champs: Partiel): Promise<BrandKit> {
  const db = prismaPourOrg(prisma, org);
  const existant = await db.brandKit.findUnique({ where: { organizationId: org } });
  const kit = existant
    ? await db.brandKit.update({ where: { organizationId: org }, data: champs })
    : await (async () => {
        const m = (await getIdentite(org)).marque;
        return db.brandKit.create({ data: { organizationId: org, couleurPrimaire: m.primaire, couleurTexteSurPrimaire: m.texteSurPrimaire, ...champs } });
      })();
  viderCacheIdentite(org);
  return kit;
}
