import { prisma } from "@/lib/prisma";
import { reglagesDe } from "@/lib/reglages";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";

/**
 * Assistant de démarrage (module 13 R14) : au premier login du propriétaire d'une organisation NON opératrice.
 * Étapes : infos de l'entreprise → image de marque → équipe → clients (CSV) → taxes et premier compte bancaire.
 * Progression enregistrée dans les réglages de l'organisation (AppSetting « demarrage:etat », JSON) : reprenable,
 * chaque étape peut être « passée ». Jamais pour l'organisation opératrice (Exemple) ni pendant une session support.
 */

export const ETAPES = ["infos", "marque", "equipe", "clients", "finances"] as const;
export type Etape = (typeof ETAPES)[number];
export const LIBELLE_ETAPE: Record<Etape, string> = {
  infos: "Infos de l'entreprise",
  marque: "Image de marque",
  equipe: "Inviter l'équipe",
  clients: "Importer vos clients",
  finances: "Taxes et compte bancaire",
};
export type EtatEtape = "fait" | "passe";

export interface EtatDemarrage {
  etapes: Partial<Record<Etape, EtatEtape>>;
  /** Première ouverture de l'assistant (le premier login y mène une seule fois). */
  vuLe?: string;
  termineLe?: string;
  /** « Plus tard » : le bandeau de rappel est masqué (l'assistant reste ouvert depuis Paramètres). */
  masqueLe?: string;
}

export const CLE_DEMARRAGE = "demarrage:etat";
export const estEtape = (v: unknown): v is Etape => typeof v === "string" && (ETAPES as readonly string[]).includes(v);

export function lireJson(v: string | null): EtatDemarrage {
  if (!v) return { etapes: {} };
  try {
    const o = JSON.parse(v) as Partial<EtatDemarrage>;
    const etapes: EtatDemarrage["etapes"] = {};
    for (const e of ETAPES) if (o.etapes?.[e] === "fait" || o.etapes?.[e] === "passe") etapes[e] = o.etapes[e];
    return {
      etapes,
      ...(typeof o.vuLe === "string" ? { vuLe: o.vuLe } : {}),
      ...(typeof o.termineLe === "string" ? { termineLe: o.termineLe } : {}),
      ...(typeof o.masqueLe === "string" ? { masqueLe: o.masqueLe } : {}),
    };
  } catch {
    return { etapes: {} };
  }
}

/** Première étape ni faite ni passée ; null = toutes traitées. */
export function prochaineEtape(e: EtatDemarrage): Etape | null {
  return ETAPES.find((x) => !e.etapes[x]) ?? null;
}

export const nbTraitees = (e: EtatDemarrage) => ETAPES.filter((x) => e.etapes[x]).length;

/** L'assistant s'applique-t-il ? Organisation non opératrice, rôle ADMIN (propriétaire) ou SUPERADMIN, hors session support. */
export function assistantApplicable(u: { role: string; orgId?: string; support?: unknown }): boolean {
  const org = u.orgId ?? ORG_OPERATEUR_ID;
  if (org === ORG_OPERATEUR_ID || u.support) return false;
  return u.role === "ADMIN" || u.role === "SUPERADMIN";
}

export async function lireEtat(orgId: string): Promise<EtatDemarrage> {
  if (orgId === ORG_OPERATEUR_ID) return { etapes: {}, termineLe: "operatrice" };
  return lireJson(await reglagesDe(orgId).lire(CLE_DEMARRAGE));
}

async function ecrireEtat(orgId: string, e: EtatDemarrage): Promise<void> {
  if (orgId === ORG_OPERATEUR_ID) throw new Error("Assistant de démarrage : jamais pour l'organisation opératrice.");
  await reglagesDe(orgId).ecrire(CLE_DEMARRAGE, JSON.stringify(e));
}

export async function marquerEtape(orgId: string, etape: Etape, etat: EtatEtape): Promise<EtatDemarrage> {
  const e = await lireEtat(orgId);
  // « fait » ne redevient jamais « passé ».
  if (!(e.etapes[etape] === "fait" && etat === "passe")) e.etapes[etape] = etat;
  if (!prochaineEtape(e) && !e.termineLe) e.termineLe = new Date().toISOString();
  await ecrireEtat(orgId, e);
  return e;
}

export async function marquerVu(orgId: string): Promise<void> {
  const e = await lireEtat(orgId);
  if (e.vuLe) return;
  e.vuLe = new Date().toISOString();
  await ecrireEtat(orgId, e);
}

export async function terminer(orgId: string): Promise<void> {
  const e = await lireEtat(orgId);
  e.termineLe ??= new Date().toISOString();
  await ecrireEtat(orgId, e);
}

export async function masquer(orgId: string, masque: boolean): Promise<void> {
  const e = await lireEtat(orgId);
  if (masque) e.masqueLe = new Date().toISOString();
  else delete e.masqueLe;
  await ecrireEtat(orgId, e);
}

/** Bandeau de rappel / renvoi au premier login : propriétaire, assistant ni terminé ni masqué. */
export async function rappelDemarrage(u: { id: string; role: string; orgId?: string; support?: unknown }): Promise<{ etat: EtatDemarrage; premiereFois: boolean } | null> {
  if (!assistantApplicable(u) || !u.orgId) return null;
  const m = await prisma.membership.findUnique({ where: { userId_organizationId: { userId: u.id, organizationId: u.orgId } }, select: { role: true } });
  if (m?.role !== "ADMIN") return null;
  const etat = await lireEtat(u.orgId);
  if (etat.termineLe || etat.masqueLe) return null;
  return { etat, premiereFois: !etat.vuLe };
}
