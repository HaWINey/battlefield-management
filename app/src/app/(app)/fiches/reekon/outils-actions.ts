"use server";

import { action, type ResultatAction } from "@/server/action";
import { exigerFonctionActive } from "@/lib/acces/droits";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { verifierLimite } from "@/lib/rate-limit";

/**
 * Outils de mesure connus (table `OutilMesure`, lot J — À CRÉER par l'intégrateur, voir integration/J.md).
 * Le navigateur note l'outil à chaque branchement en Bluetooth direct : type, nom, micrologiciel, pile.
 */
const ROLES = ["ADMIN", "OFFICE"] as const;

export interface OutilEnvoi {
  identifiant: string;
  identifiantSource: "outil" | "navigateur";
  typeAppareil: number | null;
  produit: string;
  nom: string | null;
  micrologiciel: string | null;
  versionProtocole: number | null;
  pile: number | null;
}

const court = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const entierOu = (v: unknown, min: number, max: number): number | null =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null;

/** Crée ou met à jour la fiche de l'outil branché (dernière connexion = maintenant). */
export const noterOutil = action({ nom: "fiches.outils.noter", roles: [...ROLES] }, () => async (
  user,
  o: OutilEnvoi,
): Promise<ResultatAction & { id?: string }> => {
  await exigerFonctionActive("fiches");
  if (!o || typeof o !== "object") return { ok: false, error: "Envoi invalide." };
  if (typeof o.identifiant !== "string" || !/^[\w+/=:.-]{1,80}$/.test(o.identifiant)) return { ok: false, error: "Identifiant d'outil invalide." };
  if (o.identifiantSource !== "outil" && o.identifiantSource !== "navigateur") return { ok: false, error: "Envoi invalide." };
  if (!verifierLimite(`reekon:outil:${user.id}`, 120, 3600_000).ok) return { ok: false, error: "Trop d'envois. Réessayez plus tard." };
  const champs = {
    identifiantSource: o.identifiantSource,
    typeAppareil: entierOu(o.typeAppareil, 0, 255),
    produit: court(o.produit, 60) ?? "Outil REEKON",
    nom: court(o.nom, 40),
    micrologiciel: court(o.micrologiciel, 30),
    versionProtocole: entierOu(o.versionProtocole, 0, 1000),
    pile: entierOu(o.pile, 0, 100),
    derniereConnexion: new Date(),
    derniereConnexionParId: user.id,
  };
  const { db } = await prismaOrg();
  const organizationId = await getOrgId();
  const r = await db.outilMesure.upsert({
    where: { organizationId_identifiant: { organizationId, identifiant: o.identifiant } },
    create: { organizationId, identifiant: o.identifiant, ...champs },
    update: champs,
    select: { id: true },
  });
  return { ok: true, id: r.id };
});
