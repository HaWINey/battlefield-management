/**
 * Audit « 2e organisation » (2026-12-19), constats E1, E7, M1 — un identifiant reçu d'un formulaire ou d'un outil est
 * une DONNÉE : avant de l'écrire comme lien (clientId, projectId, vendorId, responsableId…), on vérifie qu'il existe
 * dans l'organisation courante. Postgres ne vérifie PAS le RLS sur une clé étrangère : sans ce contrôle, une ligne de
 * l'organisation B peut pointer vers l'objet d'une autre.
 *
 * `db` = le client de l'organisation (`(await prismaOrg()).db`) : la lecture est donc filtrée par organisation (garde
 * Prisma + RLS). Réponse voulue pour un objet étranger : « introuvable », jamais « interdit ».
 */
import type { PrismaClient } from "@prisma/client";

/** Modèles vérifiables : nom du délégué Prisma (camelCase), ex. « client », « project », « vendor ». */
export type ModeleOrg = Exclude<keyof PrismaClient, `$${string}` | symbol>;

export class ObjetIntrouvable extends Error {
  constructor(public readonly libelle: string) {
    super(`${libelle} introuvable.`);
    this.name = "ObjetIntrouvable";
  }
}

type Delegue = { findFirst(args: { where: { id: string }; select: { id: true } }): Promise<{ id: string } | null> };

/** Vrai si l'objet existe dans l'organisation du client `db`. Un id vide rend vrai (« pas de lien »). */
export async function existeDansOrg(db: PrismaClient, modele: ModeleOrg, id: string | null | undefined): Promise<boolean> {
  if (id === null || id === undefined || id === "") return true;
  if (typeof id !== "string") return false;
  const delegue = (db as unknown as Record<string, Delegue | undefined>)[modele as string];
  if (!delegue || typeof delegue.findFirst !== "function") throw new Error(`exigerDansOrg : modèle inconnu « ${String(modele)} »`);
  return !!(await delegue.findFirst({ where: { id }, select: { id: true } }));
}

/** Lève `ObjetIntrouvable` si l'id (non vide) n'existe pas dans l'organisation. À appeler AVANT toute écriture. */
export async function exigerDansOrg(db: PrismaClient, modele: ModeleOrg, id: string | null | undefined, libelle: string): Promise<void> {
  if (!(await existeDansOrg(db, modele, id))) throw new ObjetIntrouvable(libelle);
}

/** Plusieurs liens d'un coup : `[["client", clientId, "Client"], ["project", projectId, "Projet"]]`. Rend le premier libellé introuvable, ou null. */
export async function premierIntrouvable(db: PrismaClient, liens: readonly (readonly [ModeleOrg, string | null | undefined, string])[]): Promise<string | null> {
  const res = await Promise.all(liens.map(([m, id]) => existeDansOrg(db, m, id)));
  const i = res.findIndex((ok) => !ok);
  return i === -1 ? null : `${liens[i][2]} introuvable.`;
}

/**
 * Un utilisateur (table User, commune à la plateforme : PAS de RLS) est-il membre ACTIF de l'organisation ?
 * À utiliser pour tout id d'utilisateur reçu (responsableId, assignedToId, assigneId…).
 */
export async function membreActif(db: PrismaClient, organizationId: string, userId: string | null | undefined): Promise<boolean> {
  if (userId === null || userId === undefined || userId === "") return true;
  if (typeof userId !== "string") return false;
  return !!(await db.membership.findFirst({ where: { userId, organizationId, actif: true }, select: { userId: true } }));
}
