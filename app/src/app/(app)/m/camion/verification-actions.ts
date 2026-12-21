"use server";

/**
 * Vérification hebdomadaire du camion au téléphone (module Camions et santé-sécurité, étape b, 2026-12-11).
 * - flotte.inspection.etat : points de la semaine (point mensuel la 1re semaine du mois) et vérification déjà faite ;
 * - flotte.inspection.enregistrer : enregistre les réponses, met l'odomètre du camion à jour s'il est plus élevé ; un
 *   problème exige une note, crée une tâche HAUTE pour le responsable et l'avertit tout de suite (jamais un client).
 * Contrôle MCP : lib/mcp/pont/modules/flotte_inspection.ts.
 */
import type { Prisma, Role } from "@prisma/client";
import { action } from "@/server/action";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit } from "@/lib/audit";
import { ignorerErreur } from "@/lib/journal";
import { lireReglagesFlotte } from "@/lib/flotte/reglages";
import { lundiDe } from "@/lib/flotte/dates";
import { nomCamion, pointsDeLaSemaine } from "@/lib/flotte/rappel-inspection";

/** Tout compte du CRM sauf sous-traitant et vendeur porte-à-porte (SUPERADMIN passe toujours). */
const MEMBRES: Role[] = ["ADMIN", "OFFICE", "FIELD", "CHARGE_PROJET", "COMPTABLE"];

export interface ReponsePoint {
  cle: string;
  ok: boolean;
  note?: string | null;
}

export interface EntreeVerification {
  vehicleId: string;
  odometre?: number | null;
  points: ReponsePoint[];
  /** Photos déjà téléversées (Document). */
  documentIds?: string[];
}

export interface PointEnregistre {
  cle: string;
  libelle: string;
  ok: boolean;
  note?: string;
}

export interface VerificationFaite {
  id: string;
  le: string;
  par: string | null;
  odometre: number | null;
  problemeSignale: boolean;
  points: PointEnregistre[];
  photos: number;
}

export interface EtatVerification {
  ok: boolean;
  error?: string;
  semaine?: string;
  vehicule?: { id: string; nom: string; odometre: number | null };
  points?: { cle: string; libelle: string; mensuel: boolean }[];
  faite?: VerificationFaite | null;
}

async function nomDe(db: Awaited<ReturnType<typeof prismaOrg>>["db"], userId: string | null): Promise<string | null> {
  if (!userId) return null;
  const u = await db.user.findUnique({ where: { id: userId }, select: { name: true, email: true } });
  return u ? u.name || u.email || null : null;
}

export const etatVerificationHebdo = action({ nom: "flotte.inspection.etat", roles: MEMBRES }, () => async (_user, vehicleId: string): Promise<EtatVerification> => {
  const { db, orgId } = await prismaOrg();
  const v = await db.vehicle.findFirst({ where: { id: String(vehicleId) }, select: { id: true, nom: true, numeroUnite: true, odometre: true } });
  if (!v) return { ok: false, error: "Camion introuvable." };
  const semaine = lundiDe();
  const reglages = await lireReglagesFlotte(orgId);
  const derniere = await db.vehicleInspection.findFirst({
    where: { vehicleId: v.id, semaine, genre: "HEBDO" },
    orderBy: { date: "desc" },
    select: { id: true, date: true, faitParId: true, odometre: true, problemeSignale: true, points: true, documentIds: true },
  });
  return {
    ok: true,
    semaine,
    vehicule: { id: v.id, nom: nomCamion(v), odometre: v.odometre },
    points: pointsDeLaSemaine(reglages.gabaritInspection, semaine).map((p) => ({ cle: p.cle, libelle: p.libelle, mensuel: !!p.mensuel })),
    faite: derniere
      ? {
          id: derniere.id,
          le: derniere.date.toISOString(),
          par: await nomDe(db, derniere.faitParId),
          odometre: derniere.odometre,
          problemeSignale: derniere.problemeSignale,
          points: (Array.isArray(derniere.points) ? derniere.points : []) as unknown as PointEnregistre[],
          photos: derniere.documentIds.length,
        }
      : null,
  };
});

export const enregistrerVerificationHebdo = action({ nom: "flotte.inspection.enregistrer", roles: MEMBRES }, () => async (user, entree: EntreeVerification) => {
  const { db, orgId } = await prismaOrg();
  const v = await db.vehicle.findFirst({
    where: { id: String(entree?.vehicleId ?? "") },
    select: { id: true, nom: true, numeroUnite: true, odometre: true, statut: true },
  });
  if (!v) return { ok: false, error: "Camion introuvable." };
  if (v.statut !== "ACTIF") return { ok: false, error: "Ce camion n'est pas actif." };

  const semaine = lundiDe();
  const reglages = await lireReglagesFlotte(orgId);
  const attendus = pointsDeLaSemaine(reglages.gabaritInspection, semaine);
  const reponses = new Map((Array.isArray(entree?.points) ? entree.points : []).map((p) => [String(p.cle), p]));
  const points: PointEnregistre[] = [];
  for (const p of attendus) {
    const r = reponses.get(p.cle);
    if (!r || typeof r.ok !== "boolean") return { ok: false, error: `Réponds « OK » ou « Problème » pour : ${p.libelle}.` };
    const note = String(r.note ?? "").trim().slice(0, 1000);
    if (!r.ok && !note) return { ok: false, error: `Décris le problème pour : ${p.libelle}.` };
    points.push({ cle: p.cle, libelle: p.libelle, ok: r.ok, ...(note ? { note } : {}) });
  }

  let odometre: number | null = null;
  if (entree?.odometre !== undefined && entree.odometre !== null && String(entree.odometre) !== "") {
    const n = Math.round(Number(entree.odometre));
    if (!Number.isFinite(n) || n < 0 || n > 3_000_000) return { ok: false, error: "Odomètre invalide (en km)." };
    odometre = n;
  }

  // Photos : seulement des documents de l'entreprise (prismaOrg filtre l'organisation).
  const demandes = [...new Set((entree?.documentIds ?? []).map(String).filter(Boolean))].slice(0, 20);
  const documentIds = demandes.length ? (await db.document.findMany({ where: { id: { in: demandes } }, select: { id: true } })).map((d) => d.id) : [];

  const problemes = points.filter((p) => !p.ok);
  const insp = await db.vehicleInspection.create({
    data: {
      organizationId: orgId, vehicleId: v.id, semaine, odometre, faitParId: user.id,
      points: points as unknown as Prisma.InputJsonValue, documentIds, problemeSignale: problemes.length > 0,
    },
    select: { id: true },
  });
  if (odometre !== null && (v.odometre === null || odometre > v.odometre)) {
    await db.vehicle.update({ where: { id: v.id }, data: { odometre } });
  }
  const nom = nomCamion(v);
  await recordAudit({
    entityType: "VEHICULE", entityId: v.id, action: "CREATE", user,
    summary: `Vérification hebdomadaire de ${nom} (semaine du ${semaine})${problemes.length ? ` : ${problemes.length} problème(s)` : " : tout est OK"}`,
  });

  if (problemes.length) {
    const liste = problemes.map((p) => p.libelle).join(", ");
    const responsable = await db.membership.findFirst({
      where: { organizationId: orgId, actif: true, role: { in: ["SUPERADMIN", "ADMIN"] }, user: { active: true, platformRole: null } },
      orderBy: { createdAt: "asc" },
      select: { userId: true },
    });
    const par = user.name || user.email || "un employé";
    const description = [
      `Signalé par ${par} lors de la vérification hebdomadaire (semaine du ${semaine}).`,
      ...problemes.map((p) => `• ${p.libelle} : ${p.note ?? ""}`),
      odometre !== null ? `Odomètre : ${odometre.toLocaleString("fr-CA")} km` : null,
      documentIds.length ? `${documentIds.length} photo${documentIds.length > 1 ? "s" : ""} jointe${documentIds.length > 1 ? "s" : ""}.` : null,
      `Fiche : /equipe/vehicules/${v.id}`,
    ].filter(Boolean).join("\n");
    await db.todo.create({
      data: {
        organizationId: orgId, titre: `⚠️ Problème au camion ${nom} : ${liste}`.slice(0, 200), description,
        priorite: "HAUTE", statut: "A_FAIRE", echeance: new Date(), assignedToId: responsable?.userId ?? null,
        createdById: user.id, origine: "FLOTTE", sourceRef: `inspection:${insp.id}`,
      },
    });
    // Alerte interne immédiate (responsable de l'entreprise) : jamais un client, jamais un montant.
    const { lienCrm, texterAdmin } = await import("@/lib/notify-admin");
    void texterAdmin(`⚠️ Problème au camion ${nom} signalé par ${par} : ${problemes.map((p) => `${p.libelle} (${(p.note ?? "").slice(0, 80)})`).join(" ; ")}. ${lienCrm(`/equipe/vehicules/${v.id}`)}`, { cle: `flotte:inspection:${insp.id}`, equipe: false })
      .catch(ignorerErreur("flotte:inspection:alerte"));
  }
  return { ok: true, id: insp.id, problemes: problemes.length };
});
