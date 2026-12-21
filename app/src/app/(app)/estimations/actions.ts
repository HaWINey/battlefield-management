"use server";

import { contenuPourCopie } from "@/lib/soumissions/contenu-pdf";
import { rendusDuDossier } from "@/lib/rendus/lister";
import type { ResultatApplication } from "@/lib/materiaux/soumission";
import { calculerApplication, planchesDuDossierEstimation } from "@/lib/materiaux/estimation";
import { MAX_RENDUS_SOUMISSION } from "@/lib/soumission-rendus-texte";
import { getIdentite } from "@/lib/organisation/parametres";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { idReglage, reglagesOrg } from "@/lib/reglages";
import { Prisma } from "@prisma/client";
import { recordAudit } from "@/lib/audit";
import { action, type ResultatAction } from "@/server/action";
import { genererSoumissionDepuisEstimation, type ChoixAvantGeneration, type ResultatGenerationEstimation } from "@/lib/estimate/generer-soumission";
import { requireRole } from "@/lib/session";
import { lireRefReleve, mesuresPourAssemblage } from "@/lib/estimate/releve";
import { PARAMETRES_DU_RELEVE } from "@/lib/estimate/releve-carte";
import { releveComplet } from "@/lib/estimate/releve-complet";
import { lignesDepuisVerifications } from "@/lib/estimate/verifications-lignes";
import { rapportVerifications } from "@/lib/fiches/verifications/rapport";
import { lireRefImage, type RefImage } from "@/lib/estimate/mesure-image";
import { sourceApresSaisie } from "@/lib/estimate/source-mesure";
import { chargerFiche } from "@/lib/fiches/donnees";
import type { AjustementLigne, AjustementOption, ResultatEstimation } from "@/lib/estimate/types";
import { etapesPersoValides } from "@/lib/estimate/etapes-client";
import { cleMemo, mesuresPourGamme, titreAvecGamme, titreSansGamme, type Gamme } from "@/lib/estimate/gammes";

const ROLES = ["ADMIN", "OFFICE"] as const;
type Mesures = Record<string, number | string | boolean>;

/** Une estimation verrouillée (soumission ENVOYÉE au client ; un brouillon ne verrouille plus) ne se modifie plus : on en crée une nouvelle version (R29). */
async function modifiable(estimateId: string) {
  const e = await (await prismaOrg()).db.estimate.findUniqueOrThrow({ where: { id: estimateId }, select: { statut: true } });
  if (e.statut === "VERROUILLE") throw new Error("Estimation verrouillée (soumission envoyée) : créez une nouvelle version.");
}
const estimateDeOption = async (optionId: string) => (await (await prismaOrg()).db.estimateOption.findUniqueOrThrow({ where: { id: optionId }, select: { estimateId: true } })).estimateId;

export async function creerEstimation(formData: FormData) {
  const user = await requireRole("ADMIN", "OFFICE");
  const titre = String(formData.get("titre") ?? "").trim() || "Nouvelle estimation";
  const typeSoumission = formData.get("typeSoumission") === "RENOVATION_INTERIEURE" ? "RENOVATION_INTERIEURE" : "EXTERIEUR";
  // Lead (audit 2e organisation, M1) : vérifié dans l'organisation courante comme le client, sinon ignoré.
  const leadBrut = String(formData.get("leadId") ?? "") || null;
  const leadId = leadBrut ? (await (await prismaOrg()).db.lead.findUnique({ where: { id: leadBrut }, select: { id: true } }))?.id ?? null : null;
  // Client (estimation partie de sa fiche) : vérifié dans l'organisation courante, sinon ignoré.
  const clientBrut = String(formData.get("clientId") ?? "") || null;
  const clientId = clientBrut ? (await (await prismaOrg()).db.client.findUnique({ where: { id: clientBrut }, select: { id: true } }))?.id ?? null : null;
  const organizationId = await getOrgId();
  // Depuis une planche de matériaux (parcours matériaux, lot 3) : planche du même dossier, ses rendus joints d'office.
  const plancheBrut = String(formData.get("plancheId") ?? "") || null;
  const planche = plancheBrut ? await (await prismaOrg()).db.plancheMateriaux.findUnique({ where: { id: plancheBrut }, select: { id: true, leadId: true, clientId: true, renduIds: true, avisStatut: true } }) : null;
  const plancheOk = planche && ((leadId && planche.leadId === leadId) || (clientId && planche.clientId === clientId) || (!leadId && !clientId)) ? planche : null;
  const e = await (await prismaOrg()).db.estimate.create({
    data: {
      organizationId, titre, typeSoumission, leadId: leadId ?? plancheOk?.leadId ?? null, clientId: clientId ?? (leadId ? null : plancheOk?.clientId ?? null),
      plancheIds: plancheOk ? [plancheOk.id] : [], renduIds: plancheOk ? plancheOk.renduIds.slice(0, MAX_RENDUS_SOUMISSION) : [],
      options: { create: { organizationId, numero: 1, titre: "Option 1" } },
    },
  });
  await recordAudit({ entityType: "QUOTE", entityId: e.id, action: "CREATE", user, summary: `Estimation V2 « ${titre} » créée${plancheOk ? " depuis une planche de matériaux" : ""}` });
  redirect(`/estimations/${e.id}`);
}

export const majEstimation = action({ nom: "estimations.modifier", roles: [...ROLES] }, () => async (_u, id: string, p: { titre?: string; facteurs?: Record<string, string>; contingencePct?: number | null; distanceKm?: number | null; tempsTrajetMin?: number | null; adresse?: string | null }): Promise<ResultatAction> => {
  await modifiable(id);
  await (await prismaOrg()).db.estimate.update({
    where: { id },
    data: {
      ...(p.titre !== undefined ? { titre: p.titre.slice(0, 200) } : {}),
      ...(p.facteurs !== undefined ? { facteurs: p.facteurs } : {}),
      ...(p.contingencePct !== undefined ? { contingencePct: p.contingencePct } : {}),
      ...(p.distanceKm !== undefined ? { distanceKm: p.distanceKm } : {}),
      ...(p.tempsTrajetMin !== undefined ? { tempsTrajetMin: p.tempsTrajetMin } : {}),
      ...(p.adresse !== undefined ? { adresse: p.adresse } : {}),
    },
  });
  return { ok: true, id };
});

export const ajouterOption = action({ nom: "estimations.ajouterOption", roles: [...ROLES] }, () => async (_u, estimateId: string): Promise<ResultatAction> => {
  await modifiable(estimateId);
  const n = await (await prismaOrg()).db.estimateOption.count({ where: { estimateId } });
  const o = await (await prismaOrg()).db.estimateOption.create({ data: { organizationId: await getOrgId(), estimateId, numero: n + 1, titre: `Option ${n + 1}` } });
  return { ok: true, id: o.id };
});

export const majOption = action({ nom: "estimations.modifierOption", roles: [...ROLES] }, () => async (_u, optionId: string, p: { titre?: string; description?: string | null; inclusDansForfait?: boolean; etapesClientPerso?: string[] | null }): Promise<ResultatAction> => {
  await modifiable(await estimateDeOption(optionId));
  // Étapes « Travaux inclus » écrites à la main : liste vide ou null = revenir aux étapes des recettes.
  const etapes = p.etapesClientPerso !== undefined ? etapesPersoValides(p.etapesClientPerso) : undefined;
  await (await prismaOrg()).db.estimateOption.update({ where: { id: optionId }, data: { ...(p.titre !== undefined ? { titre: p.titre.slice(0, 200) } : {}), ...(p.description !== undefined ? { description: p.description } : {}), ...(p.inclusDansForfait !== undefined ? { inclusDansForfait: p.inclusDansForfait } : {}), ...(etapes !== undefined ? { etapesClientPerso: etapes ?? Prisma.DbNull } : {}) } });
  return { ok: true, id: optionId };
});

export const supprimerOption = action({ nom: "estimations.supprimerOption", roles: [...ROLES] }, () => async (_u, optionId: string): Promise<ResultatAction> => {
  const estimateId = await estimateDeOption(optionId);
  await modifiable(estimateId);
  await (await prismaOrg()).db.estimateOption.delete({ where: { id: optionId } });
  const restantes = await (await prismaOrg()).db.estimateOption.findMany({ where: { estimateId }, orderBy: { numero: "asc" } });
  for (const [i, o] of restantes.entries()) if (o.numero !== i + 1) await (await prismaOrg()).db.estimateOption.update({ where: { id: o.id }, data: { numero: i + 1 } });
  return { ok: true };
});

export const ajouterLigne = action({ nom: "estimations.ajouterLigne", roles: [...ROLES] }, () => async (_u, optionId: string, assemblyCode: string): Promise<ResultatAction> => {
  const { db } = await prismaOrg();
  await modifiable(await estimateDeOption(optionId));
  const a = await db.assembly.findFirstOrThrow({ where: { code: assemblyCode, actif: true }, orderBy: { version: "desc" } });
  const ordre = (await (await prismaOrg()).db.estimateLine.aggregate({ where: { optionId }, _max: { ordre: true } }))._max.ordre ?? 0;
  const l = await (await prismaOrg()).db.estimateLine.create({ data: { organizationId: await getOrgId(), optionId, assemblyCode: a.code, assemblyVersion: a.version, mesures: {}, ordre: ordre + 1 } });
  return { ok: true, id: l.id };
});

export const majLigne = action({ nom: "estimations.modifierLigne", roles: [...ROLES] }, () => async (_u, ligneId: string, p: { mesures?: Mesures; facteursLigne?: Record<string, string> | null; sourceMesure?: string }): Promise<ResultatAction> => {
  const l = await (await prismaOrg()).db.estimateLine.findUniqueOrThrow({ where: { id: ligneId }, select: { optionId: true, mesures: true, sourceMesure: true, sourceRef: true } });
  await modifiable(await estimateDeOption(l.optionId));
  let source: { sourceMesure: string; sourceRef?: string | null } | null = p.sourceMesure ? { sourceMesure: p.sourceMesure } : null;
  if (p.mesures !== undefined && !p.sourceMesure) source = sourceApresSaisie(l.sourceMesure, l.sourceRef, (l.mesures as Mesures) ?? {}, p.mesures);
  await (await prismaOrg()).db.estimateLine.update({
    where: { id: ligneId },
    data: { ...(p.mesures !== undefined ? { mesures: p.mesures } : {}), ...(source ?? {}), ...(p.facteursLigne !== undefined ? { facteursLigne: p.facteursLigne ?? undefined } : {}) },
  });
  return { ok: true, id: ligneId };
});

/**
 * Ajustement manuel d'une ligne (heures d'une tâche, quantité ou prix unitaire d'un matériau, montant +/− du prix) — motif
 * obligatoire, tracé (AuditLog + par/le dans la ligne). `valeur` null = retirer l'ajustement de cette cible.
 */
export const ajusterLigne = action({ nom: "estimations.ajusterLigne", roles: [...ROLES] }, () => async (user, ligneId: string, p: { type: "TACHE" | "MATERIAU" | "PRIX"; ref: string; champ?: AjustementLigne["champ"]; valeur: number | null; motif?: string }): Promise<ResultatAction> => {
  const l = await (await prismaOrg()).db.estimateLine.findUniqueOrThrow({ where: { id: ligneId }, select: { optionId: true, ajustements: true } });
  const estimateId = await estimateDeOption(l.optionId);
  await modifiable(estimateId);
  if (p.type !== "TACHE" && p.type !== "MATERIAU" && p.type !== "PRIX") return { ok: false, error: "Type d'ajustement invalide" };
  const defaut = (t: string): AjustementLigne["champ"] => (t === "TACHE" ? "heures" : t === "PRIX" ? "montant" : "quantite");
  const champ: AjustementLigne["champ"] = p.type === "MATERIAU" && p.champ === "prixUnitaire" ? "prixUnitaire" : defaut(p.type);
  const ref = p.type === "PRIX" ? "LIGNE" : p.ref;
  const actuels = ((l.ajustements as AjustementLigne[] | null) ?? []).filter((a) => !(a.type === p.type && a.ref === ref && (a.champ ?? defaut(a.type)) === champ));
  let nouveau: AjustementLigne | null = null;
  if (p.valeur !== null) {
    const motif = (p.motif ?? "").trim() || "Ajusté à l'écran";
    if (!Number.isFinite(p.valeur) || (champ !== "montant" && p.valeur < 0)) return { ok: false, error: "Valeur invalide" };
    nouveau = { type: p.type, ref, champ, valeur: p.valeur, motif: motif.slice(0, 300), par: user.name ?? user.email ?? null, le: new Date().toISOString() };
  }
  const liste = nouveau ? [...actuels, nouveau] : actuels;
  await (await prismaOrg()).db.estimateLine.update({ where: { id: ligneId }, data: { ajustements: liste.length ? (liste as never) : Prisma.DbNull } });
  const quoi = { heures: "heures", quantite: "quantité", prixUnitaire: "prix unitaire", montant: "prix de la ligne" }[champ];
  await recordAudit({
    entityType: "QUOTE", entityId: estimateId, action: "UPDATE", user,
    summary: nouveau ? `Estimation : ${quoi} de « ${ref} » ajusté(e) à ${p.valeur} (${nouveau.motif})` : `Estimation : ajustement (${quoi}) de « ${ref} » retiré`,
  });
  return { ok: true, id: ligneId };
});

/**
 * Ajustement au niveau de l'OPTION (éditeur) : prix cible, équipe, jours/coût d'un équipement, coût d'un sous-traitant.
 * `valeur: null` retire l'ajustement (retour au calcul). `motif` seul (valeur absente) change le motif.
 */
export const ajusterOption = action({ nom: "estimations.ajusterOption", roles: [...ROLES] }, () => async (user, optionId: string, p: { type: AjustementOption["type"]; ref?: string; champ?: "jours" | "cout"; valeur: number | null; motif?: string }): Promise<ResultatAction> => {
  const o = await (await prismaOrg()).db.estimateOption.findUniqueOrThrow({ where: { id: optionId }, select: { estimateId: true, ajustements: true, titre: true } });
  await modifiable(o.estimateId);
  if (!["PRIX_CIBLE", "EQUIPE", "EQUIPEMENT", "SOUS_TRAITANCE"].includes(p.type)) return { ok: false, error: "Type d'ajustement invalide" };
  const global = p.type === "PRIX_CIBLE" || p.type === "EQUIPE";
  const ref = global ? "OPTION" : (p.ref ?? "").trim();
  if (!ref) return { ok: false, error: "Référence manquante" };
  const champ: "jours" | "cout" | undefined = p.type === "EQUIPEMENT" ? (p.champ === "jours" ? "jours" : "cout") : p.type === "SOUS_TRAITANCE" ? "cout" : undefined;
  const meme = (a: AjustementOption) => a.type === p.type && a.ref === ref && (a.champ ?? (a.type === "EQUIPEMENT" || a.type === "SOUS_TRAITANCE" ? "cout" : undefined)) === champ;
  const tous = (o.ajustements as AjustementOption[] | null) ?? [];
  const actuels = tous.filter((a) => !meme(a));
  let nouveau: AjustementOption | null = null;
  if (p.valeur !== null) {
    if (!Number.isFinite(p.valeur) || p.valeur < 0) return { ok: false, error: "Valeur invalide" };
    if (p.type === "PRIX_CIBLE" && !(p.valeur > 0)) return { ok: false, error: "Le prix doit être plus grand que 0" };
    if (p.type === "EQUIPE" && (p.valeur < 1 || p.valeur > 20)) return { ok: false, error: "Équipe : entre 1 et 20 personnes" };
    nouveau = { type: p.type, ref, ...(champ ? { champ } : {}), valeur: p.type === "EQUIPE" ? Math.round(p.valeur) : p.valeur, motif: ((p.motif ?? "").trim() || tous.find(meme)?.motif || "Ajusté à l'écran").slice(0, 300), par: user.name ?? user.email ?? null, le: new Date().toISOString() };
  }
  const liste = nouveau ? [...actuels, nouveau] : actuels;
  await (await prismaOrg()).db.estimateOption.update({ where: { id: optionId }, data: { ajustements: liste.length ? (liste as never) : Prisma.DbNull } });
  const quoi = { PRIX_CIBLE: "prix de vente", EQUIPE: "équipe", EQUIPEMENT: champ === "jours" ? `jours de l'équipement « ${ref} »` : `coût de l'équipement « ${ref} »`, SOUS_TRAITANCE: `coût du sous-traitant « ${ref} »` }[p.type];
  await recordAudit({ entityType: "QUOTE", entityId: o.estimateId, action: "UPDATE", user, summary: nouveau ? `Estimation, option « ${o.titre} » : ${quoi} fixé à ${nouveau.valeur} (${nouveau.motif})` : `Estimation, option « ${o.titre} » : ${quoi} remis au calcul` });
  return { ok: true, id: optionId };
});

/**
 * 3 gammes : l'option devient « Standard » et deux copies sont créées, « Économique » et « Haut de gamme », avec les
 * matériaux choisis (`choix` : par ligne et paramètre « materiau »). Mêmes travaux, mesures, heures ajustées et
 * équipe ; les ajustements de matériaux et le prix cible ne sont PAS copiés (ils valaient pour l'option d'origine).
 * Les 3 options partagent un groupe : au choix du client, hors forfait. Les choix sont gardés pour la prochaine fois.
 */
export const genererGammes = action({ nom: "estimations.genererGammes", roles: [...ROLES] }, () => async (user, optionId: string, choix: { ligneId: string; cle: string; eco: string; haut: string }[]): Promise<ResultatAction> => {
  const { db } = await prismaOrg();
  const o = await (await prismaOrg()).db.estimateOption.findUniqueOrThrow({ where: { id: optionId }, include: { lignes: { orderBy: { ordre: "asc" } } } });
  await modifiable(o.estimateId);
  if (o.groupeGamme) return { ok: false, error: "Cette option fait déjà partie d'un groupe de gammes." };
  const codes = [...new Set(choix.flatMap((c) => [c.eco, c.haut]).filter(Boolean))];
  const connus = new Set((await db.material.findMany({ where: { code: { in: codes }, actif: true }, select: { code: true } })).map((m) => m.code));
  const inconnu = codes.find((c) => !connus.has(c));
  if (inconnu) return { ok: false, error: `Matériau inconnu : ${inconnu}` };
  const groupe = `g_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const lignesPour = (g: "eco" | "haut") => o.lignes.map((l) => {
    const remplacements = Object.fromEntries(choix.filter((c) => c.ligneId === l.id && c[g]).map((c) => [c.cle, c[g]]));
    const change = Object.entries(remplacements).some(([cle, code]) => (l.mesures as Mesures)?.[cle] !== code);
    // Ajustements de matériaux (quantité, prix entré à la main) : valables pour le matériau d'origine seulement.
    const aj = ((l.ajustements as AjustementLigne[] | null) ?? []).filter((a) => !(change && a.type === "MATERIAU"));
    return {
      assemblyCode: l.assemblyCode, assemblyVersion: l.assemblyVersion, mesures: mesuresPourGamme((l.mesures as Mesures) ?? {}, remplacements),
      organizationId: o.organizationId, sourceMesure: l.sourceMesure, sourceRef: l.sourceRef, facteursLigne: l.facteursLigne ?? undefined, ajustements: aj.length ? (aj as never) : undefined, ordre: l.ordre,
    };
  });
  const ajOption = ((o.ajustements as AjustementOption[] | null) ?? []).filter((a) => a.type !== "PRIX_CIBLE");
  await (await prismaOrg()).db.$transaction(async (tx) => {
    // L'ordre voulu : Économique, Standard, Haut de gamme → les options suivantes sont décalées de 2.
    await tx.estimateOption.updateMany({ where: { estimateId: o.estimateId, numero: { gt: o.numero } }, data: { numero: { increment: 2 } } });
    await tx.estimateOption.update({ where: { id: o.id }, data: { numero: o.numero + 1, titre: titreAvecGamme(o.titre, "STANDARD"), gamme: "STANDARD", groupeGamme: groupe, inclusDansForfait: false } });
    for (const [g, cle, numero] of [["ECONOMIQUE", "eco", o.numero], ["HAUT_DE_GAMME", "haut", o.numero + 2]] as [Gamme, "eco" | "haut", number][]) {
      await tx.estimateOption.create({ data: { organizationId: o.organizationId, estimateId: o.estimateId, numero, titre: titreAvecGamme(o.titre, g), description: o.description, inclusDansForfait: false, gamme: g, groupeGamme: groupe, ajustements: ajOption.length ? (ajOption as never) : undefined, lignes: { create: lignesPour(cle) } } });
    }
    // Choix gardés par recette et paramètre (proposés la prochaine fois).
    for (const c of choix) {
      const l = o.lignes.find((x) => x.id === c.ligneId);
      if (!l) continue;
      const key = cleMemo(l.assemblyCode, c.cle);
      const value = JSON.stringify({ eco: c.eco, haut: c.haut });
      await tx.appSetting.upsert({ where: idReglage(o.organizationId, key), create: { organizationId: o.organizationId, key, value }, update: { value } });
    }
  });
  await recordAudit({ entityType: "QUOTE", entityId: o.estimateId, action: "UPDATE", user, summary: `Estimation : 3 gammes créées pour l'option « ${titreSansGamme(o.titre)} »` });
  return { ok: true, id: o.estimateId };
});

/** Retire un groupe de gammes : garde l'option cliquée (redevient une option ordinaire), supprime les autres. */
export const retirerGammes = action({ nom: "estimations.retirerGammes", roles: [...ROLES] }, () => async (user, optionId: string): Promise<ResultatAction> => {
  const o = await (await prismaOrg()).db.estimateOption.findUniqueOrThrow({ where: { id: optionId }, select: { id: true, estimateId: true, titre: true, groupeGamme: true } });
  await modifiable(o.estimateId);
  if (!o.groupeGamme) return { ok: false, error: "Cette option n'a pas de gammes." };
  await (await prismaOrg()).db.$transaction(async (tx) => {
    await tx.estimateOption.deleteMany({ where: { estimateId: o.estimateId, groupeGamme: o.groupeGamme, id: { not: o.id } } });
    await tx.estimateOption.update({ where: { id: o.id }, data: { gamme: null, groupeGamme: null, titre: titreSansGamme(o.titre), inclusDansForfait: true } });
    const reste = await tx.estimateOption.findMany({ where: { estimateId: o.estimateId }, orderBy: { numero: "asc" }, select: { id: true } });
    for (const [i, x] of reste.entries()) await tx.estimateOption.update({ where: { id: x.id }, data: { numero: i + 1 } });
  });
  await recordAudit({ entityType: "QUOTE", entityId: o.estimateId, action: "UPDATE", user, summary: `Estimation : gammes retirées, option « ${titreSansGamme(o.titre)} » gardée` });
  return { ok: true, id: o.estimateId };
});

/** Change seulement le motif d'un ajustement de ligne existant (puces de motif de l'éditeur). */
export const motifAjustementLigne = action({ nom: "estimations.motifAjustement", roles: [...ROLES] }, () => async (_u, ligneId: string, p: { type: AjustementLigne["type"]; ref: string; champ: AjustementLigne["champ"]; motif: string }): Promise<ResultatAction> => {
  const l = await (await prismaOrg()).db.estimateLine.findUniqueOrThrow({ where: { id: ligneId }, select: { optionId: true, ajustements: true } });
  await modifiable(await estimateDeOption(l.optionId));
  const motif = p.motif.trim().slice(0, 300);
  if (!motif) return { ok: false, error: "Motif vide" };
  const defaut = (t: string): AjustementLigne["champ"] => (t === "TACHE" ? "heures" : t === "PRIX" ? "montant" : "quantite");
  const liste = ((l.ajustements as AjustementLigne[] | null) ?? []).map((a) => (a.type === p.type && a.ref === p.ref && (a.champ ?? defaut(a.type)) === p.champ ? { ...a, motif } : a));
  await (await prismaOrg()).db.estimateLine.update({ where: { id: ligneId }, data: { ajustements: liste.length ? (liste as never) : Prisma.DbNull } });
  return { ok: true, id: ligneId };
});

/** T12.8 — Remplit les mesures d'une ligne depuis un relevé de pièces (les autres paramètres restent). */
export const remplirDepuisReleve = action({ nom: "estimations.remplirDepuisReleve", roles: [...ROLES] }, () => async (user, ligneId: string, ficheId: string): Promise<ResultatAction & { manquants?: string[]; estimees?: string[] }> => {
  const l = await (await prismaOrg()).db.estimateLine.findUniqueOrThrow({ where: { id: ligneId }, select: { optionId: true, assemblyCode: true, mesures: true } });
  const estimateId = await estimateDeOption(l.optionId);
  await modifiable(estimateId);
  const fiche = await chargerFiche(ficheId);
  if (!fiche) return { ok: false, error: "Relevé introuvable" };
  const r = releveComplet(fiche.saisie);
  const m = mesuresPourAssemblage(l.assemblyCode, r, PARAMETRES_DU_RELEVE);
  if (!m) return { ok: false, error: "Ce travail ne se mesure pas depuis un relevé de pièces." };
  if (!Object.keys(m.mesures).length) return { ok: false, error: `Rien à tirer du relevé : ${r.manques.join(" ; ") || "élément(s) manquant(s) dans le relevé"}.` };
  await (await prismaOrg()).db.estimateLine.update({
    where: { id: ligneId },
    data: { mesures: { ...((l.mesures as Mesures) ?? {}), ...m.mesures }, sourceMesure: "RELEVE", sourceRef: JSON.stringify({ ficheId, nom: fiche.saisie.nom, estimees: m.estimees }) },
  });
  await (await prismaOrg()).db.estimate.update({ where: { id: estimateId }, data: { ficheIds: { push: ficheId } } }).catch(() => null);
  await recordAudit({ entityType: "QUOTE", entityId: estimateId, action: "UPDATE", user, summary: `Estimation : mesures de ${l.assemblyCode} tirées du relevé « ${fiche.saisie.nom} »` });
  return { ok: true, id: ligneId, manquants: m.manquants, estimees: m.estimees };
});

/**
 * Ajoute à une option les lignes PROPOSÉES par les vérifications d'un relevé (autonivelant, ajustement des armoires,
 * redressement de mur). Une ligne déjà ajoutée depuis le même relevé est mise à jour, jamais doublée. Les fileurs ne
 * deviennent jamais une ligne (commandés chez le fabricant). Toutes les quantités sont marquées « à vérifier sur place ».
 */
export const ajouterDepuisVerifications = action({ nom: "estimations.ajouterDepuisVerifications", roles: [...ROLES] }, () => async (user, optionId: string, ficheId: string): Promise<ResultatAction & { ajoutees?: string[]; majs?: string[]; fileurs?: number; sansRecette?: string[]; absentes?: string[] }> => {
  const estimateId = await estimateDeOption(optionId);
  await modifiable(estimateId);
  const fiche = await chargerFiche(ficheId);
  if (!fiche) return { ok: false, error: "Relevé introuvable" };
  const { db } = await prismaOrg();
  const surface = releveComplet(fiche.saisie).quantites.surfacePlancher?.valeur ?? null;
  const r = lignesDepuisVerifications(rapportVerifications(fiche.saisie).lignes, surface);
  if (!r.lignes.length) return { ok: false, error: r.fileurs ? `Rien à ajouter : seulement ${r.fileurs} fileur(s), à commander chez le fabricant avec les armoires.` : "Rien à ajouter : les vérifications de ce relevé ne proposent aucune ligne." };
  const existantes = await db.estimateLine.findMany({ where: { optionId, sourceMesure: "RELEVE", assemblyCode: { in: r.lignes.map((l) => l.assemblyCode) } }, select: { id: true, assemblyCode: true, sourceRef: true, mesures: true } });
  let ordre = (await db.estimateLine.aggregate({ where: { optionId }, _max: { ordre: true } }))._max.ordre ?? 0;
  const ajoutees: string[] = [], majs: string[] = [], absentes: string[] = [];
  for (const l of r.lignes) {
    const a = await db.assembly.findFirst({ where: { code: l.assemblyCode, actif: true }, orderBy: { version: "desc" }, select: { code: true, version: true, nom: true } });
    if (!a) { absentes.push(l.assemblyCode); continue; }
    const sourceRef = JSON.stringify({ ficheId, nom: fiche.saisie.nom, estimees: Object.keys(l.mesures), verifications: true });
    const deja = existantes.find((e) => e.assemblyCode === l.assemblyCode && lireRefReleve("RELEVE", e.sourceRef)?.ficheId === ficheId);
    if (deja) {
      await db.estimateLine.update({ where: { id: deja.id }, data: { mesures: { ...((deja.mesures as Mesures) ?? {}), ...l.mesures }, sourceRef } });
      majs.push(a.nom);
    } else {
      await db.estimateLine.create({ data: { organizationId: await getOrgId(), optionId, assemblyCode: a.code, assemblyVersion: a.version, mesures: l.mesures, ordre: ++ordre, sourceMesure: "RELEVE", sourceRef } });
      ajoutees.push(a.nom);
    }
  }
  if (!ajoutees.length && !majs.length) return { ok: false, error: `Recettes absentes du catalogue : ${absentes.join(", ")}. Installer le catalogue de l'estimateur.` };
  await db.estimate.update({ where: { id: estimateId }, data: { ficheIds: { push: ficheId } } }).catch(() => null);
  await recordAudit({ entityType: "QUOTE", entityId: estimateId, action: "UPDATE", user, summary: `Estimation : lignes proposées par les vérifications du relevé « ${fiche.saisie.nom} » (${[...ajoutees, ...majs].join(", ")})` });
  return { ok: true, ajoutees, majs, fileurs: r.fileurs, sansRecette: r.sansRecette, absentes };
});

/** T12.9 — Mesure prise sur la carte satellite ou sur un plan : écrit le paramètre, garde les formes dessinées. */
export const mesurerSurImage = action({ nom: "estimations.mesurerSurImage", roles: [...ROLES] }, () => async (user, ligneId: string, param: string, valeur: number, ref: RefImage): Promise<ResultatAction> => {
  const { db } = await prismaOrg();
  const l = await (await prismaOrg()).db.estimateLine.findUniqueOrThrow({ where: { id: ligneId }, select: { optionId: true, assemblyCode: true, mesures: true, sourceMesure: true, sourceRef: true } });
  const estimateId = await estimateDeOption(l.optionId);
  await modifiable(estimateId);
  if (!(valeur > 0) || !Number.isFinite(valeur) || valeur > 1e6) return { ok: false, error: "Mesure invalide" };
  if (ref?.source !== "CARTE" && ref?.source !== "PLAN") return { ok: false, error: "Source invalide" };
  const a = await db.assembly.findFirst({ where: { code: l.assemblyCode, actif: true }, orderBy: { version: "desc" }, select: { parametres: true } });
  if (!((a?.parametres as { cle: string; type: string }[] | null) ?? []).some((p) => p.cle === param && p.type === "nombre")) return { ok: false, error: "Paramètre inconnu pour ce travail" };
  // Une autre mesure de la même source sur la même ligne s'ajoute à la référence (formes par paramètre).
  const avant = lireRefImage(l.sourceMesure, l.sourceRef);
  const params = avant && avant.source === ref.source ? [...new Set([...avant.params, param])] : [param];
  const formes = (ref.formes ?? []).slice(0, 50).map((f) => ({ type: f.type === "longueur" ? "longueur" : "surface", points: (f.points ?? []).slice(0, 200).map((p) => [Number(p[0]), Number(p[1])]) }));
  const sourceRef = JSON.stringify({ source: ref.source, params, formes, centre: ref.centre ?? null, piParPx: ref.piParPx ?? null }).slice(0, 60000);
  await (await prismaOrg()).db.estimateLine.update({ where: { id: ligneId }, data: { mesures: { ...((l.mesures as Mesures) ?? {}), [param]: Math.round(valeur * 10) / 10 }, sourceMesure: ref.source, sourceRef } });
  await recordAudit({ entityType: "QUOTE", entityId: estimateId, action: "UPDATE", user, summary: `Estimation : ${l.assemblyCode}.${param} = ${Math.round(valeur * 10) / 10} mesuré sur ${ref.source === "CARTE" ? "la carte satellite" : "un plan"}` });
  return { ok: true, id: ligneId };
});

export const supprimerLigne = action({ nom: "estimations.supprimerLigne", roles: [...ROLES] }, () => async (_u, ligneId: string): Promise<ResultatAction> => {
  const l = await (await prismaOrg()).db.estimateLine.findUniqueOrThrow({ where: { id: ligneId }, select: { optionId: true } });
  await modifiable(await estimateDeOption(l.optionId));
  await (await prismaOrg()).db.estimateLine.delete({ where: { id: ligneId } });
  return { ok: true };
});

/** Recalcul côté serveur (moteur pur + catalogue à jour) ; le résultat est gardé sur l'estimation (statut CALCULE). */
export async function calculerEstimation(id: string): Promise<{ ok: true; resultat: ResultatEstimation } | { ok: false; error: string }> {
  await requireRole("ADMIN", "OFFICE");
  const { recalculerEstimation } = await import("@/lib/estimate/recalcul");
  const r = await recalculerEstimation(id);
  if (r.ok) revalidatePath("/estimations");
  return r;
}

/**
 * R27/R29 — Génère la soumission CLIENT (même PDF, même page de signature, même forfait que l'existant) depuis le
 * résultat recalculé, puis VERROUILLE l'estimation (snapshot figé). Refusé tant qu'il reste un bloquant (R14, R17).
 */
export const genererSoumissionClient = action({ nom: "estimations.genererSoumission", roles: [...ROLES] }, () => async (user, id: string, gammesEnvoyees?: number[], choix?: ChoixAvantGeneration): Promise<ResultatGenerationEstimation> =>
  genererSoumissionDepuisEstimation(user, id, gammesEnvoyees, choix ?? {}));

/** R29 — Nouvelle version d'une estimation verrouillée : copie modifiable (version + 1), l'ancienne reste consultable. */
/** Copie modifiable d'une estimation (version + 1) : options, lignes, ajustements et gammes repris. */
async function copierEnNouvelleVersion(id: string, user: Parameters<typeof recordAudit>[0]["user"]): Promise<string> {
  const e = await (await prismaOrg()).db.estimate.findUniqueOrThrow({ where: { id }, include: { options: { include: { lignes: true } } } });
  const copie = await (await prismaOrg()).db.estimate.create({
    data: {
      organizationId: await getOrgId(),
      titre: e.titre.replace(/ \(v\d+\)$/, "") + ` (v${e.version + 1})`, typeSoumission: e.typeSoumission, version: e.version + 1, leadId: e.leadId, clientId: e.clientId,
      adresse: e.adresse, distanceKm: e.distanceKm, tempsTrajetMin: e.tempsTrajetMin, facteurs: e.facteurs ?? {}, contingencePct: e.contingencePct, ficheIds: e.ficheIds, renduIds: e.renduIds, renduFinalId: e.renduFinalId, plancheIds: e.plancheIds,
      // Plan 25 : contenu du PDF détaillé (soumission et options) suit la nouvelle version.
      contenuPdf: contenuPourCopie(e.contenuPdf) as never,
      options: { create: e.options.map((o) => ({ organizationId: e.organizationId, numero: o.numero, titre: o.titre, description: o.description, inclusDansForfait: o.inclusDansForfait, ajustements: o.ajustements ?? undefined, gamme: o.gamme, groupeGamme: o.groupeGamme, etapesClientPerso: o.etapesClientPerso ?? undefined, contenuPdf: contenuPourCopie(o.contenuPdf) as never, lignes: { create: o.lignes.map((l) => ({ organizationId: e.organizationId, assemblyCode: l.assemblyCode, assemblyVersion: l.assemblyVersion, mesures: l.mesures ?? {}, sourceMesure: l.sourceMesure, sourceRef: l.sourceRef, facteursLigne: l.facteursLigne ?? undefined, ajustements: l.ajustements ?? undefined, ordre: l.ordre })) } })) },
    },
  });
  await recordAudit({ entityType: "QUOTE", entityId: copie.id, action: "CREATE", user, summary: `Estimation « ${e.titre} » : nouvelle version ${e.version + 1}` });
  return copie.id;
}

export const nouvelleVersion = action({ nom: "estimations.nouvelleVersion", roles: [...ROLES] }, () => async (user, id: string): Promise<ResultatAction> => {
  return { ok: true, id: await copierEnNouvelleVersion(id, user) };
});

/**
 * Depuis une soumission (devis) tirée d'une estimation : renvoie l'estimation à modifier avec le chat de Claude.
 * L'estimation d'origine est verrouillée ; on reprend une version plus récente encore modifiable si elle existe
 * (même lead, même titre de base), sinon on en crée une.
 */
export const ouvrirVersionModifiable = action({ nom: "estimations.ouvrirVersionModifiable", roles: [...ROLES] }, () => async (user, quoteId: string): Promise<ResultatAction> => {
  const e = await (await prismaOrg()).db.estimate.findFirst({ where: { quoteId }, orderBy: { version: "desc" }, select: { id: true, statut: true, titre: true, version: true, leadId: true } });
  if (!e) return { ok: false, error: "Cette soumission ne vient pas d'une estimation : utilisez « Modifier avec l'IA »." };
  if (e.statut !== "VERROUILLE") return { ok: true, id: e.id };
  const base = e.titre.replace(/ \(v\d+\)$/, "");
  const ouverte = await (await prismaOrg()).db.estimate.findFirst({ where: { leadId: e.leadId, statut: { not: "VERROUILLE" }, quoteId: null, version: { gt: e.version }, titre: { startsWith: base } }, orderBy: { version: "desc" }, select: { id: true } });
  return { ok: true, id: ouverte?.id ?? (await copierEnNouvelleVersion(e.id, user)) };
});

/**
 * Rendus IA joints à la soumission (page « Votre projet en images » du PDF). Seuls les rendus du dossier de
 * l'estimation (son lead, son client, les leads de ce client) sont acceptés ; ordre gardé, 4 au plus.
 */
export const choisirRendus = action({ nom: "estimations.choisirRendus", roles: [...ROLES] }, () => async (_u, id: string, ids: string[]): Promise<ResultatAction> => {
  await modifiable(id);
  const db = (await prismaOrg()).db;
  const e = await db.estimate.findUniqueOrThrow({ where: { id }, select: { leadId: true, clientId: true } });
  const clientId = e.clientId ?? (e.leadId ? (await db.lead.findUnique({ where: { id: e.leadId }, select: { clientId: true } }))?.clientId ?? null : null);
  const permis = new Set((await rendusDuDossier({ leadId: e.leadId, clientId })).map((r) => r.id));
  const choisis = [...new Set(Array.isArray(ids) ? ids : [])].filter((x) => typeof x === "string" && permis.has(x)).slice(0, MAX_RENDUS_SOUMISSION);
  await db.estimate.update({ where: { id }, data: { renduIds: choisis } });
  revalidatePath(`/estimations/${id}`);
  return { ok: true, id };
});

/** Applique les matériaux des planches de l'estimation aux lignes (voir lib/materiaux/estimation.ts). */
async function appliquerPlanchesA(id: string): Promise<ResultatApplication> {
  const r = await calculerApplication(id);
  const db = (await prismaOrg()).db;
  for (const m of r.maj) await db.estimateLine.update({ where: { id: m.ligneId }, data: { mesures: m.mesures } });
  return r;
}

/**
 * Planches de matériaux reprises par l'estimation (étape ② → ④) : choix gardés dans l'ordre, du dossier seulement.
 * Les rendus des planches ajoutées sont joints (4 au plus), puis leurs matériaux sont appliqués aux lignes.
 */
export const choisirPlanches = action({ nom: "estimations.choisirPlanches", roles: [...ROLES] }, () => async (user, id: string, ids: string[]): Promise<ResultatAction & Partial<ResultatApplication>> => {
  await modifiable(id);
  const db = (await prismaOrg()).db;
  const permises = await planchesDuDossierEstimation(id);
  const choisies = [...new Set(Array.isArray(ids) ? ids : [])].filter((x) => typeof x === "string" && permises.some((p) => p.id === x));
  const e = await db.estimate.findUniqueOrThrow({ where: { id }, select: { plancheIds: true, renduIds: true } });
  const nouvelles = choisies.filter((x) => !e.plancheIds.includes(x));
  const rendus = [...e.renduIds];
  for (const pid of nouvelles) for (const r of permises.find((p) => p.id === pid)?.renduIds ?? []) if (!rendus.includes(r) && rendus.length < MAX_RENDUS_SOUMISSION) rendus.push(r);
  // Rendus d'une planche = rendus du même dossier (vérifié à l'enregistrement du rendu, api/ai/rendu/save).
  await db.estimate.update({ where: { id }, data: { plancheIds: choisies, renduIds: rendus } });
  const r = await appliquerPlanchesA(id);
  await recordAudit({ entityType: "QUOTE", entityId: id, action: "UPDATE", user, summary: `Estimation : ${choisies.length} planche(s) de matériaux reprise(s), ${r.maj.length} ligne(s) mise(s) à jour` });
  revalidatePath(`/estimations/${id}`);
  return { ok: true, id, ...r };
});

/** Réapplique les matériaux des planches de l'estimation (après l'ajout de lignes, ou un changement sur la planche). */
export const appliquerPlanches = action({ nom: "estimations.appliquerPlanches", roles: [...ROLES] }, () => async (user, id: string): Promise<ResultatAction & Partial<ResultatApplication>> => {
  await modifiable(id);
  const r = await appliquerPlanchesA(id);
  await recordAudit({ entityType: "QUOTE", entityId: id, action: "UPDATE", user, summary: `Estimation : matériaux des planches appliqués (${r.maj.length} ligne(s))` });
  revalidatePath(`/estimations/${id}`);
  return { ok: true, id, ...r };
});

export const rattacherLead = action({ nom: "estimations.rattacherLead", roles: [...ROLES] }, () => async (_u, id: string, leadId: string | null): Promise<ResultatAction> => {
  await modifiable(id);
  const { db } = await prismaOrg();
  // Audit 2e organisation (M1) : le lead est vérifié dans l'entreprise courante, comme le client ci-dessous.
  if (leadId && !(await db.lead.findUnique({ where: { id: leadId }, select: { id: true } }))) return { ok: false, error: "Lead introuvable." };
  await db.estimate.update({ where: { id }, data: { leadId } });
  return { ok: true, id };
});

/** Rattache l'estimation à une fiche client (vérifiée dans l'entreprise courante) ; null = détacher. */
export const rattacherClient = action({ nom: "estimations.rattacherClient", roles: [...ROLES] }, () => async (_u, id: string, clientId: string | null): Promise<ResultatAction> => {
  await modifiable(id);
  const { db } = await prismaOrg();
  if (clientId && !(await db.client.findUnique({ where: { id: clientId }, select: { id: true } }))) return { ok: false, error: "Client introuvable." };
  await db.estimate.update({ where: { id }, data: { clientId } });
  return { ok: true, id };
});

/**
 * Supprime une estimation de travail (avec ses options et lignes). Jamais une estimation verrouillée, ni celle d'une
 * soumission envoyée, signée ou encore en brouillon (règles : lib/estimate/suppression.ts). La soumission annulée ou
 * refusée, elle, reste au dossier.
 */
export const supprimerEstimation = action({ nom: "estimations.supprimer", roles: [...ROLES] }, () => async (user, id: string): Promise<ResultatAction> => {
  const { db } = await prismaOrg();
  const e = await db.estimate.findUnique({ where: { id }, select: { id: true, titre: true, statut: true, quoteId: true, _count: { select: { demandesPrix: true } } } });
  if (!e) return { ok: false, error: "Estimation introuvable." };
  const quote = e.quoteId ? await db.quote.findUnique({ where: { id: e.quoteId }, select: { numero: true, status: true, signedAt: true } }) : null;
  const { refusSuppressionEstimation } = await import("@/lib/estimate/suppression");
  const refus = refusSuppressionEstimation({ statut: e.statut, quote, nbDemandesPrix: e._count.demandesPrix });
  if (refus) return { ok: false, error: refus };
  await db.estimate.delete({ where: { id } });
  await recordAudit({ entityType: "QUOTE", entityId: id, action: "DELETE", user, summary: `Estimation « ${e.titre} » supprimée${quote ? ` (soumission ${quote.numero} gardée)` : ""}` });
  revalidatePath("/estimations");
  return { ok: true, id };
});

/**
 * R30–R33 — L'IA propose des options et des lignes (assemblages EXISTANTS + mesures) à partir de la demande du client.
 * Aucune valeur de prix, taux ou durée acceptée ; lignes marquées « IA » (à confirmer, R25) ; questions et hypothèses gardées.
 */
export const proposerAvecIa = action({ nom: "estimations.proposerIa", roles: [...ROLES] }, () => async (user, id: string, demande: string): Promise<ResultatAction & { questions?: string[]; hypotheses?: string[]; inconnus?: string[] }> => {
  const { db } = await prismaOrg();
  await modifiable(id);
  const texte = demande.trim().slice(0, 6000);
  if (texte.length < 10) return { ok: false, error: "Décrivez la demande du client (au moins une phrase)." };
  const e = await (await prismaOrg()).db.estimate.findUniqueOrThrow({ where: { id }, include: { options: { include: { lignes: true } } } });
  const [rows, facteurs] = await Promise.all([
    db.assembly.findMany({ where: { actif: true }, orderBy: [{ code: "asc" }, { version: "desc" }] }),
    db.estimateFactor.findMany(),
  ]);
  const vus = new Set<string>();
  const assemblages = rows.filter((a) => (vus.has(a.code) ? false : (vus.add(a.code), true))).map((a) => ({ code: a.code, nom: a.nom, typeSoumission: a.typeSoumission, unite: a.uniteMesure, parametres: a.parametres as never }));
  const { consigneIa, lireProposition } = await import("@/lib/estimate/ia");
  const { appelOpenRouterChat, extractJson } = await import("@/lib/llm");
  // Lot H6 : découpage typique tiré de l'historique VALIDÉ de CETTE organisation (aucun montant : R31), si elle en a un.
  const { blocHistoriquePourIa } = await import("@/lib/historique/exemples-ia");
  const historique = await blocHistoriquePourIa(await getOrgId(), "estimation-ia", texte, e.typeSoumission === "RENOVATION_INTERIEURE" ? "RENOVATION_INTERIEURE" : "EXTERIEUR", { fourchettes: false });
  const consigne = consigneIa(await getIdentite(), assemblages, facteurs.map((f) => ({ code: f.code, choix: (f.choix as { valeur: string }[]).map((c) => c.valeur) })))
    + (historique.bloc ? `\n\n${historique.bloc}` : "");
  let lu: ReturnType<typeof lireProposition> | null = null;
  for (let essai = 1; essai <= 2 && !(lu && lu.ok); essai++) {
    const r = await appelOpenRouterChat({
      outil: "estimation-ia", model: process.env.OPENROUTER_MODEL ?? "anthropic/claude-sonnet-4.5", maxTokens: 3000, temperature: 0.1, json: true, timeoutMs: 90_000,
      messages: [{ role: "system", content: consigne }, { role: "user", content: `Type de l'estimation : ${e.typeSoumission}\nDemande du client :\n${texte}${lu && !lu.ok ? `\n\nTa réponse précédente a été rejetée : ${lu.erreur}` : ""}` }],
    });
    lu = lireProposition(extractJson(r.contenu), assemblages);
  }
  if (!lu || !lu.ok) return { ok: false, error: lu?.erreur ?? "Réponse de l'IA illisible." };
  const p = lu.proposition;
  // Une estimation encore vide : on remplace son option vide ; sinon on ajoute à la suite.
  const vide = e.options.length === 1 && e.options[0].lignes.length === 0;
  if (vide) await (await prismaOrg()).db.estimateOption.delete({ where: { id: e.options[0].id } });
  const depart = vide ? 0 : e.options.length;
  const versions = new Map(rows.map((a) => [a.code, a.version]));
  for (const [i, o] of p.options.entries()) {
    await (await prismaOrg()).db.estimateOption.create({
      data: {
        organizationId: await getOrgId(),
        estimateId: id, numero: depart + i + 1, titre: o.titre, description: o.description ?? null,
        lignes: { create: o.lignes.map((l, j) => ({ organizationId: e.organizationId, assemblyCode: l.assemblyCode, assemblyVersion: versions.get(l.assemblyCode) ?? 1, mesures: l.mesures, sourceMesure: "IA", sourceRef: `${l.confiance} — ${l.justification}`.slice(0, 400), ordre: j + 1 })) },
      },
    });
  }
  await (await prismaOrg()).db.estimate.update({
    where: { id },
    data: { questionsClient: p.questionsAPoser, hypotheses: p.hypotheses, facteurs: { ...((e.facteurs as Record<string, string>) ?? {}), ...p.facteursProposes } },
  });
  if (lu.inconnus.length) {
    // Travaux sans recette : gardés à l'écran et BLOQUANTS (avant : un simple message, la demande pouvait se perdre).
    const avant = await lireSansRecette(id);
    await ecrireSansRecette(id, [...new Set([...avant, ...lu.inconnus])]);
  }
  await recordAudit({ entityType: "QUOTE", entityId: id, action: "UPDATE", user, summary: `Estimation V2 : ${p.options.length} option(s) proposée(s) par l'IA (à confirmer)` });
  return { ok: true, id, questions: p.questionsAPoser, hypotheses: p.hypotheses, inconnus: lu.inconnus };
});

/** Confirme les mesures d'une ligne proposée par l'IA (sans les changer). */
export const confirmerLigne = action({ nom: "estimations.confirmerLigne", roles: [...ROLES] }, () => async (_u, ligneId: string): Promise<ResultatAction> => {
  const l = await (await prismaOrg()).db.estimateLine.findUniqueOrThrow({ where: { id: ligneId }, select: { optionId: true } });
  await modifiable(await estimateDeOption(l.optionId));
  await (await prismaOrg()).db.estimateLine.update({ where: { id: ligneId }, data: { sourceMesure: "SAISIE" } });
  return { ok: true, id: ligneId };
});

// ── Travaux sans recette (demande du client que l'IA n'a pu relier à aucune recette) ─────────────────────────────

const CLE_SANS_RECETTE = (id: string) => `estimation-sans-recette:${id}`;
async function lireSansRecette(id: string): Promise<string[]> {
  const r = await (await reglagesOrg()).lire(CLE_SANS_RECETTE(id));
  if (r === null) return [];
  try { const v = JSON.parse(r); return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []; } catch { return []; }
}
async function ecrireSansRecette(id: string, liste: string[]) {
  const reglages = await reglagesOrg();
  if (!liste.length) { await reglages.supprimer(CLE_SANS_RECETTE(id)); return; }
  await reglages.ecrire(CLE_SANS_RECETTE(id), JSON.stringify(liste.slice(0, 30)));
}

/** « C'est réglé » : le travail a été ajouté à la main (ou n'est pas à faire). */
export const reglerSansRecette = action({ nom: "estimations.reglerSansRecette", roles: [...ROLES] }, () => async (user, id: string, texte: string): Promise<ResultatAction> => {
  await modifiable(id);
  await ecrireSansRecette(id, (await lireSansRecette(id)).filter((t) => t !== texte));
  await recordAudit({ entityType: "QUOTE", entityId: id, action: "UPDATE", user, summary: `Estimation : travail sans recette réglé (${texte.slice(0, 150)})` });
  return { ok: true, id };
});

// ── Prix manquants : recherche sur le web (Claude Code sur le poste local, lib/estimate/prix-web-serveur.ts) ───────────

/** Bouton « Chercher les prix manquants » : relance même ce qui a déjà été cherché cette semaine. */
export const chercherPrixWeb = action({ nom: "estimations.chercherPrixWeb", roles: [...ROLES] }, () => async (_u, id: string): Promise<ResultatAction & { message?: string }> => {
  await modifiable(id);
  const { planifierRecherchePrix } = await import("@/lib/estimate/prix-web-serveur");
  const r = await planifierRecherchePrix(id, { force: true });
  return r.ok ? { ok: true, id, message: r.message } : { ok: false, error: r.message };
});

export const etatPrixWeb = action({ nom: "estimations.etatPrixWeb", roles: [...ROLES] }, () => async (_u, id: string): Promise<ResultatAction & { active?: boolean; enCours?: boolean }> => {
  const { etatRecherchePrix } = await import("@/lib/estimate/prix-web-serveur");
  const e = await etatRecherchePrix(id);
  return { ok: true, id, active: e.active, enCours: e.enCours };
});

export async function travauxSansRecette(id: string): Promise<string[]> {
  await requireRole("ADMIN", "OFFICE");
  return lireSansRecette(id);
}
