"use server";

/**
 * Rapport d'accident de véhicule (module Camions et santé-sécurité, étape c, 2026-12-11).
 * - sst.accident.enregistrer : brouillon (créé au premier enregistrement, puis complété étape par étape) ;
 * - sst.accident.soumettre   : enregistre, signe (conducteur) et soumet ; avis IMMÉDIAT aux contacts d'urgence et aux
 *                              administrateurs (texto sans aucun détail de blessure) ;
 * - sst.accident.traiter     : le bureau marque le rapport traité (responsables) ;
 * - sst.accident.lire        : un rapport (employé : les siens seulement).
 * Pilotables par le MCP : lib/mcp/pont/modules/flotte_accident.ts.
 */
import { revalidatePath } from "next/cache";
import type { Role } from "@prisma/client";
import { action } from "@/server/action";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit } from "@/lib/audit";
import { journal } from "@/lib/journal";
import { aviserAccidentSoumis, lireAccident } from "@/lib/flotte/accident";
import { ecrireBrouillon } from "@/lib/flotte/accident-ecriture";
import { libelleCamion, manquantsPourSoumettre, normaliserDonnees } from "@/lib/flotte/accident-regles";

const EMPLOYES: Role[] = ["ADMIN", "OFFICE", "FIELD"];
const RESPONSABLES: Role[] = ["ADMIN", "OFFICE"];

/** Brouillon : crée (id null) ou complète le rapport. Les champs absents sont vidés : envoyer le formulaire COMPLET. */
export const enregistrerAccident = action(
  { nom: "sst.accident.enregistrer", roles: EMPLOYES },
  () => async (user, id: string | null, donnees: unknown) => {
    const r = await ecrireBrouillon(user, id, donnees);
    if (!r.ok) return r;
    return { ok: true, id: r.id };
  },
);

/**
 * Enregistre puis SOUMET le rapport, signé par le conducteur (nom + image PNG du pad). Avis immédiat aux contacts
 * d'urgence et aux administrateurs. `blesses` revient pour proposer « Inscrire au registre ».
 */
export const soumettreAccident = action(
  { nom: "sst.accident.soumettre", roles: EMPLOYES },
  () => async (user, id: string | null, donnees: unknown, signature: { nom: string; image: string }) => {
    const nom = String(signature?.nom ?? "").trim().slice(0, 200);
    const image = String(signature?.image ?? "");
    if (!nom) return { ok: false, error: "Écris ton nom pour signer." };
    if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(image) || image.length > 600_000) return { ok: false, error: "Signature manquante ou illisible : signe dans le cadre." };
    const manque = manquantsPourSoumettre(normaliserDonnees(donnees));
    if (manque.length) return { ok: false, error: `Il manque ${manque.join(", ")}.` };

    const r = await ecrireBrouillon(user, id, donnees);
    if (!r.ok) return r;
    const { db } = await prismaOrg();
    const maintenant = new Date();
    // Passage BROUILLON → SOUMIS atomique : deux envois simultanés (renvoi hors ligne) ne notifient qu'une fois.
    const fait = await db.vehicleAccident.updateMany({
      where: { id: r.id, statut: "BROUILLON" },
      data: { statut: "SOUMIS", signedName: nom, signedAt: maintenant, signatureImage: image, soumisLe: maintenant },
    });
    if (fait.count === 0) return { ok: false, error: "Ce rapport est déjà soumis." };
    const a = await db.vehicleAccident.findUnique({ where: { id: r.id }, select: { blesses: true, vehicle: { select: { nom: true, numeroUnite: true, plaque: true } } } });
    await recordAudit({ entityType: "VEHICULE", entityId: r.id, action: "UPDATE", user, summary: "Rapport d'accident de véhicule soumis et signé" });
    const avis = await aviserAccidentSoumis(r.id, libelleCamion(a?.vehicle)).catch((e: unknown) => {
      journal.error("[flotte-accident] avis de soumission impossible :", (e as Error)?.message ?? String(e));
      return { contacts: 0, erreurs: 1 };
    });
    revalidatePath("/sante-securite/accidents");
    revalidatePath("/m/sst/accident");
    return { ok: true, id: r.id, blesses: !!a?.blesses, contactsAvises: avis.contacts };
  },
);

/** Le bureau marque un rapport soumis comme traité (assurances, réparations, suivi faits). */
export const traiterAccident = action(
  { nom: "sst.accident.traiter", roles: RESPONSABLES },
  () => async (user, id: string) => {
    const { db } = await prismaOrg();
    const fait = await db.vehicleAccident.updateMany({ where: { id: String(id), statut: "SOUMIS" }, data: { statut: "TRAITE" } });
    if (fait.count === 0) return { ok: false, error: "Seul un rapport soumis (non traité) peut être marqué traité." };
    await recordAudit({ entityType: "VEHICULE", entityId: String(id), action: "UPDATE", user, summary: "Rapport d'accident de véhicule marqué traité" });
    revalidatePath("/sante-securite/accidents");
    revalidatePath(`/sante-securite/accidents/${id}`);
    return { ok: true, id: String(id) };
  },
);

/** Un rapport au complet (employé : seulement les siens). La signature (image) n'est pas renvoyée. */
export const lireAccidentAction = action(
  { nom: "sst.accident.lire", roles: EMPLOYES },
  () => async (user, id: string) => {
    const a = await lireAccident(user, String(id));
    if (!a) return { ok: false, error: "Rapport introuvable." };
    const { signatureImage: _s, ...reste } = a;
    return { ok: true, id: a.id, rapport: { ...reste, signe: !!_s } };
  },
);
