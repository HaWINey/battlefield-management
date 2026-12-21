/**
 * Écriture du brouillon d'un rapport d'accident de véhicule (étape c, 2026-12-11), appelée par les actions
 * sst.accident.enregistrer / sst.accident.soumettre APRÈS leur contrôle de rôle. Hors du fichier "use server" exprès :
 * une fonction async de ce fichier recevant `user` ne doit jamais devenir une action appelable directement.
 */
import type { Role } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit } from "@/lib/audit";
import { estResponsableFlotte } from "./acces";
import { dateDuJour } from "./accident";
import { normaliserDonnees, noteDePhoto, peutModifierAccident, type DonneesAccident } from "./accident-regles";

export type Utilisateur = { id: string; role: Role; name?: string | null; email?: string | null };

/** Écrit le brouillon (création si `id` est null). Renvoie l'id, ou une erreur lisible. */
export async function ecrireBrouillon(user: Utilisateur, id: string | null, brut: unknown): Promise<{ ok: true; id: string; donnees: DonneesAccident; cree: boolean } | { ok: false; error: string }> {
  const { db, orgId } = await prismaOrg();
  const d = normaliserDonnees(brut);
  const existant = id ? await db.vehicleAccident.findUnique({ where: { id }, select: { id: true, creeParId: true, conducteurId: true, statut: true, documentIds: true } }) : null;
  if (id && !existant) return { ok: false, error: "Rapport introuvable." };
  if (existant && !peutModifierAccident(user, existant)) {
    return { ok: false, error: existant.statut === "BROUILLON" ? "Ce rapport n'est pas le tien." : "Ce rapport est déjà soumis : il ne se modifie plus." };
  }
  if (d.vehicleId) {
    const v = await db.vehicle.findUnique({ where: { id: d.vehicleId }, select: { id: true } });
    if (!v) d.vehicleId = null;
  }
  // Photos : seulement des documents de l'entreprise déjà liés au rapport, ou envoyés par l'utilisateur (responsable : tous).
  const demandes = d.photos.map((p) => p.id);
  const deja = new Set(existant?.documentIds ?? []);
  const trouves = demandes.length
    ? await db.document.findMany({ where: { id: { in: demandes } }, select: { id: true, uploadedById: true, note: true } })
    : [];
  const permis = new Map(trouves.filter((t) => deja.has(t.id) || estResponsableFlotte(user.role) || t.uploadedById === user.id).map((t) => [t.id, t]));
  d.photos = d.photos.filter((p) => permis.has(p.id));
  for (const p of d.photos) {
    const note = noteDePhoto(p.categorie);
    if (permis.get(p.id)?.note !== note) await db.document.update({ where: { id: p.id }, data: { note } });
  }

  const champs = {
    vehicleId: d.vehicleId,
    date: dateDuJour(d.date),
    heure: d.heure,
    lieu: d.lieu,
    conducteurNom: d.conducteurNom,
    passagers: d.passagers,
    meteoChaussee: d.meteoChaussee,
    remorqueAttelee: d.remorqueAttelee,
    autreConducteur: d.autreConducteur,
    autreTelephone: d.autreTelephone,
    autrePermis: d.autrePermis,
    autreProprietaire: d.autreProprietaire,
    autreVehicule: d.autreVehicule,
    autrePlaque: d.autrePlaque,
    autreAssureur: d.autreAssureur,
    autrePolice: d.autrePolice,
    policeSurPlace: d.policeSurPlace,
    numeroEvenement: d.numeroEvenement,
    agent: d.agent,
    blesses: d.blesses,
    blessesDetail: d.blessesDetail,
    temoins: d.temoins.map((t) => ({ nom: t.nom, telephone: t.telephone })),
    description: d.description,
    dommages: d.dommages,
    documentIds: d.photos.map((p) => p.id),
    constatRempli: d.constatRempli,
    camionRemorque: d.camionRemorque,
  };
  if (existant) {
    await db.vehicleAccident.update({ where: { id: existant.id }, data: champs });
    return { ok: true, id: existant.id, donnees: d, cree: false };
  }
  const cree = await db.vehicleAccident.create({
    data: { ...champs, organizationId: orgId, creeParId: user.id, conducteurId: user.id, conducteurNom: d.conducteurNom ?? user.name ?? user.email ?? null },
    select: { id: true },
  });
  await recordAudit({ entityType: "VEHICULE", entityId: cree.id, action: "CREATE", user, summary: "Rapport d'accident de véhicule commencé (brouillon)" });
  return { ok: true, id: cree.id, donnees: d, cree: true };
}
