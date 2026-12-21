"use server";

import { Prisma } from "@prisma/client";
import { action, type ResultatAction } from "@/server/action";
import { exigerFonctionActive } from "@/lib/acces/droits";
import { prismaOrg } from "@/lib/organisation/db";
import { verifierLimite } from "@/lib/rate-limit";
import { chargerFiche } from "@/lib/fiches/donnees";
import { evaluerListe, metierDePiece, pointCochable, type ResultatListe } from "@/lib/fiches/guide/listes-controle";
import { lireCotes, validerCotes, type CotesPhoto } from "@/lib/fiches/guide/photo-cotee";

/**
 * Relevé guidé (lot D, (notes internes) § 6) : ce qui doit être GARDÉ en plus de la
 * fiche elle-même — les cotes posées sur une photo, et les points de la liste de contrôle cochés à la main.
 * Les ouvertures en rafale, les élévations et la démolition ne gardent rien à part : elles modifient ou
 * lisent la fiche par ses chemins habituels.
 *
 * Colonnes (fragment de schéma dans integration/D.md) : Document.cotesPhoto Json?, FichePiece.controleCoches Json?.
 */
const ROLES = ["ADMIN", "OFFICE"] as const;
const ID = /^[A-Za-z0-9_-]{1,40}$/;

/** Coche gardée : qui et quand (pour savoir qui a vérifié le panneau électrique, par exemple). */
interface Coche { id: string; parId: string; le: string }
function lireCoches(v: unknown): Coche[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is Coche => !!x && typeof x === "object" && typeof (x as Coche).id === "string" && ID.test((x as Coche).id))
    .map((x) => ({ id: x.id, parId: typeof x.parId === "string" ? x.parId : "", le: typeof x.le === "string" ? x.le : "" }));
}

/** Une photo d'une fiche de cette entreprise : rattachée à la fiche (photo d'ensemble) ou à un de ses murs. */
async function photoDeFiche(documentId: string): Promise<{ id: string; ficheId: string } | null> {
  const { db } = await prismaOrg();
  const d = await db.document.findUnique({ where: { id: documentId }, select: { id: true, type: true, fichePieceId: true, mur: { select: { ficheId: true } } } });
  const ficheId = d?.fichePieceId ?? d?.mur?.ficheId ?? null;
  if (!d || !ficheId) return null;
  if (d.type && !d.type.startsWith("image/")) return null;
  return { id: d.id, ficheId };
}

/** Enregistre TOUTES les cotes d'une photo (remplace les précédentes). Liste vide = toutes retirées. */
export const enregistrerCotesPhoto = action({ nom: "fiches.guide.cotesPhotoEnregistrer", roles: [...ROLES] }, () => async (
  user,
  documentId: string,
  cotes: CotesPhoto,
): Promise<ResultatAction & { nb?: number }> => {
  await exigerFonctionActive("fiches");
  if (typeof documentId !== "string" || !ID.test(documentId)) return { ok: false, error: "Photo invalide." };
  if (!verifierLimite(`guide:cotes:${user.id}`, 600, 3600_000).ok) return { ok: false, error: "Trop d'enregistrements en peu de temps. Réessayez dans quelques minutes." };
  const v = validerCotes(cotes);
  if (!v.ok) return { ok: false, error: v.error };
  const photo = await photoDeFiche(documentId);
  if (!photo) return { ok: false, error: "Photo introuvable (elle doit appartenir à une fiche de mesures)." };
  const { db } = await prismaOrg();
  // JSON simple (sérialisable) : version + cotes, déjà nettoyées et arrondies.
  await db.document.update({ where: { id: photo.id }, data: { cotesPhoto: v.cotes.cotes.length ? (JSON.parse(JSON.stringify(v.cotes)) as Prisma.InputJsonValue) : Prisma.DbNull } });
  return { ok: true, id: photo.id, nb: v.cotes.cotes.length };
});

/** Cotes des photos d'une fiche (photos d'ensemble et photos des murs), par id de document. */
export const lireCotesPhotos = action({ nom: "fiches.guide.cotesPhotoLire", roles: [...ROLES] }, () => async (
  _user,
  ficheId: string,
): Promise<ResultatAction & { photos?: { documentId: string; murId: string | null; nom: string; cotes: CotesPhoto }[] }> => {
  await exigerFonctionActive("fiches");
  if (typeof ficheId !== "string" || !ID.test(ficheId)) return { ok: false, error: "Fiche invalide." };
  const { db } = await prismaOrg();
  if (!(await db.fichePiece.findUnique({ where: { id: ficheId }, select: { id: true } }))) return { ok: false, error: "Fiche introuvable." };
  const docs = await db.document.findMany({
    where: { OR: [{ fichePieceId: ficheId }, { mur: { ficheId } }] },
    orderBy: { createdAt: "asc" },
    take: 200,
    select: { id: true, nom: true, murId: true, cotesPhoto: true },
  });
  return { ok: true, photos: docs.map((d) => ({ documentId: d.id, murId: d.murId, nom: d.nom, cotes: lireCotes(d.cotesPhoto) })) };
});

/** Coche ou décoche un point de la liste de contrôle de la pièce (points de la liste de son métier seulement). */
export const cocherControle = action({ nom: "fiches.guide.controleCocher", roles: [...ROLES] }, () => async (
  user,
  ficheId: string,
  pointId: string,
  coche: boolean,
): Promise<ResultatAction & { coches?: string[] }> => {
  await exigerFonctionActive("fiches");
  if (typeof ficheId !== "string" || !ID.test(ficheId) || typeof pointId !== "string" || !ID.test(pointId) || typeof coche !== "boolean") return { ok: false, error: "Envoi invalide." };
  const { db } = await prismaOrg();
  const f = await db.fichePiece.findUnique({ where: { id: ficheId }, select: { id: true, type: true, controleCoches: true } });
  if (!f) return { ok: false, error: "Fiche introuvable." };
  if (!pointCochable(metierDePiece(f.type), pointId)) return { ok: false, error: "Ce point n'est pas dans la liste de contrôle de cette pièce." };
  const avant = lireCoches(f.controleCoches);
  const apres = coche
    ? (avant.some((x) => x.id === pointId) ? avant : [...avant, { id: pointId, parId: user.id, le: new Date().toISOString() }])
    : avant.filter((x) => x.id !== pointId);
  await db.fichePiece.update({ where: { id: ficheId }, data: { controleCoches: apres.length ? (JSON.parse(JSON.stringify(apres)) as Prisma.InputJsonValue) : Prisma.DbNull } });
  return { ok: true, coches: apres.map((x) => x.id) };
});

/** Liste de contrôle évaluée sur la fiche ENREGISTRÉE (règles + cases cochées à la main). */
export const lireControle = action({ nom: "fiches.guide.controleLire", roles: [...ROLES] }, () => async (
  _user,
  ficheId: string,
): Promise<ResultatAction & { liste?: ResultatListe; coches?: string[] }> => {
  await exigerFonctionActive("fiches");
  if (typeof ficheId !== "string" || !ID.test(ficheId)) return { ok: false, error: "Fiche invalide." };
  const fiche = await chargerFiche(ficheId);
  if (!fiche) return { ok: false, error: "Fiche introuvable." };
  const { db } = await prismaOrg();
  const ligne = await db.fichePiece.findUnique({ where: { id: ficheId }, select: { controleCoches: true } });
  const coches = lireCoches(ligne?.controleCoches).map((x) => x.id);
  return { ok: true, liste: evaluerListe(fiche.saisie, coches), coches };
});
