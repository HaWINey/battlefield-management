"use server";

import { exigerProjetVisible } from "@/lib/securite/acces-projet";
import { rolesPour } from "@/lib/securite/permissions";
import { action } from "@/server/action";
import { membreActif, noterReglage, fixerSuiviTache, suiviSuitResponsable, formatJourQuebec } from "@/lib/reglages-rapides";
import { z } from "zod";
import { ActivityType } from "@prisma/client";
import { courrielFacultatif } from "@/lib/validation-champs";
import { revalidatePath } from "next/cache";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { existeDansOrg, membreActif as membreDeLOrg } from "@/lib/organisation/exiger";
import { recordAudit, computeDiff } from "@/lib/audit";
import { projectStatusLabel } from "@/lib/labels";
import { planifierRappelsPaiement, annulerRappelsPaiement } from "@/lib/actions/paiement-rappel";
import { effacerFichiersOrphelins } from "@/lib/fichiers/effacement";
import { ignorerErreur } from "@/lib/journal";
import { envoyerDemandeAvis, tacheDemandeAvis } from "@/lib/projects/avis";
import { etatsProjets } from "@/lib/projects/tableau";

const PROJECT_FIELDS = [
  { key: "name", label: "Nom" },
  { key: "status", label: "Statut", format: (v: unknown) => projectStatusLabel[v as keyof typeof projectStatusLabel] ?? "—" },
  { key: "dateDebut", label: "Début" },
  { key: "dateFin", label: "Fin" },
  { key: "budget", label: "Budget", format: (v: unknown) => (v != null ? String(v) : "—") },
  { key: "address", label: "Adresse" },
  { key: "city", label: "Ville" },
  { key: "description", label: "Description" },
];

export interface ActionResult {
  ok: boolean;
  error?: string;
  id?: string;
  /** Résumé à afficher (ex. dates changées : « 12 tâche(s), 3 achat(s) déplacé(s). »). */
  message?: string;
}

/** Valeur sentinelle du select client : créer un nouveau client à la volée. */
const NOUVEAU_CLIENT = "__nouveau__";

const projectSchema = z.object({
  name: z.string().trim().min(1, "Le nom est requis"),
  clientId: z.string().trim().min(1, "Le client est requis"),
  newClientName: z.string().trim().optional(),
  newClientPhone: z.string().trim().optional(),
  newClientEmail: courrielFacultatif("Courriel du client invalide"),
  status: z.enum(["PLANIFIE", "EN_COURS", "EN_PAUSE", "TERMINE", "ANNULE"]),
  dateDebut: z.string().trim().optional(),
  dateFin: z.string().trim().optional(),
  budget: z.string().trim().optional(),
  address: z.string().trim().optional(),
  city: z.string().trim().optional(),
  lat: z.string().trim().optional(),
  lng: z.string().trim().optional(),
  responsableId: z.string().trim().optional(),
  description: z.string().trim().optional(),
  notifClient: z.boolean(),
  heureArrivee: z.string().regex(/^\d{2}:\d{2}$/, "Heure d'arrivée invalide (HH:MM)"),
});

function n(v: string | undefined): string | null {
  return v && v.length > 0 ? v : null;
}
function date(v: string | undefined): Date | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}
function num(v: string | undefined): number | null {
  if (!v) return null;
  const p = parseFloat(v.replace(",", "."));
  return Number.isFinite(p) ? p : null;
}

function parse(formData: FormData) {
  return projectSchema.safeParse({
    name: formData.get("name"),
    clientId: formData.get("clientId"),
    newClientName: formData.get("newClientName") ?? "",
    newClientPhone: formData.get("newClientPhone") ?? "",
    newClientEmail: formData.get("newClientEmail") ?? "",
    status: formData.get("status") ?? "PLANIFIE",
    dateDebut: formData.get("dateDebut") ?? "",
    dateFin: formData.get("dateFin") ?? "",
    budget: formData.get("budget") ?? "",
    address: formData.get("address") ?? "",
    city: formData.get("city") ?? "",
    lat: formData.get("lat") ?? "",
    lng: formData.get("lng") ?? "",
    responsableId: formData.get("responsableId") ?? "",
    description: formData.get("description") ?? "",
    notifClient: formData.get("notifClient") === "on",
    heureArrivee: (formData.get("heureArrivee") as string) || "07:00",
  });
}

export const createProject = action({ nom: "projets.createProject", roles: ["ADMIN", "OFFICE"] }, () => async (user, formData: FormData): Promise<ActionResult> => {
  const { db, orgId } = await prismaOrg();
  const parsed = parse(formData);
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Données invalides" };
  const d = parsed.data;

  // Audit 2e organisation (E1, E7) : client et responsable reçus du formulaire vérifiés dans l'organisation AVANT l'écriture.
  if (d.clientId !== NOUVEAU_CLIENT && !(await existeDansOrg(db, "client", d.clientId))) return { ok: false, error: "Client introuvable." };
  if (!(await membreDeLOrg(db, orgId, n(d.responsableId)))) return { ok: false, error: "Responsable introuvable." };

  // Client soudain : créé à la volée depuis le formulaire de projet.
  let clientId = d.clientId;
  if (clientId === NOUVEAU_CLIENT) {
    if (!d.newClientName) return { ok: false, error: "Le nom du nouveau client est requis" };
    const client = await (await prismaOrg()).db.client.create({
      data: {
        organizationId: await getOrgId(),
        name: d.newClientName,
        type: "RESIDENTIEL",
        phone: n(d.newClientPhone),
        email: n(d.newClientEmail),
        address: n(d.address),
        city: n(d.city),
      },
    });
    await recordAudit({
      entityType: "CLIENT",
      entityId: client.id,
      action: "CREATE",
      user,
      summary: `Client « ${client.name} » créé à la volée (nouveau projet)`,
    });
    revalidatePath("/clients");
    clientId = client.id;
  }

  const lat = num(d.lat);
  const lng = num(d.lng);
  const project = await db.project.create({
    data: {
      organizationId: orgId,
      name: d.name,
      clientId,
      status: d.status,
      dateDebut: date(d.dateDebut),
      dateFin: date(d.dateFin),
      budget: num(d.budget),
      address: n(d.address),
      city: n(d.city),
      lat,
      lng,
      geofenceRayonM: lat != null ? 150 : null,
      responsableId: n(d.responsableId),
      description: n(d.description),
      notifClient: d.notifClient,
      heureArrivee: d.heureArrivee,
    },
  });
  await recordAudit({
    entityType: "PROJECT",
    entityId: project.id,
    action: "CREATE",
    user,
    summary: `Projet « ${project.name} » créé`,
  });
  revalidatePath("/projets");
  return { ok: true, id: project.id };
});

export const updateProject = action({ nom: "projets.updateProject", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, formData: FormData): Promise<ActionResult> => {
  const { db, orgId } = await prismaOrg();
  const parsed = parse(formData);
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Données invalides" };
  const d = parsed.data;
  if (d.clientId === NOUVEAU_CLIENT)
    return { ok: false, error: "Sélectionnez un client existant" };
  const before = await db.project.findUnique({ where: { id } });
  if (!before) return { ok: false, error: "Projet introuvable" };
  // Audit 2e organisation (E1, E7) : client et responsable CHANGÉS vérifiés dans l'organisation (les valeurs inchangées
  // ne sont pas revérifiées : un responsable devenu inactif ne bloque pas l'enregistrement du reste de la fiche).
  if (d.clientId !== before.clientId && !(await existeDansOrg(db, "client", d.clientId))) return { ok: false, error: "Client introuvable." };
  if (n(d.responsableId) !== before.responsableId && !(await membreDeLOrg(db, orgId, n(d.responsableId)))) return { ok: false, error: "Responsable introuvable." };
  // Dates (L2B-10) : le formulaire ne les écrit plus lui-même quand elles changent ; la fonction commune
  // (lib/projects/changer-dates.ts) le fait après, comme la liste et l'onglet Démarrage (plan glissé, fin recalculée).
  const jourDe = (x: Date | null | undefined) => (x ? x.toISOString().slice(0, 10) : null);
  const debutForm = jourDe(date(d.dateDebut));
  const finForm = jourDe(date(d.dateFin));
  const debutChange = debutForm !== jourDe(before.dateDebut);
  const finChange = finForm !== jourDe(before.dateFin);
  if (debutForm && finForm && finForm < debutForm) return { ok: false, error: "La fin est avant le début." };
  const latMaj = num(d.lat);
  const lngMaj = num(d.lng);
  const project = await db.project.update({
    where: { id },
    data: {
      name: d.name,
      clientId: d.clientId,
      status: d.status,
      budget: num(d.budget),
      address: n(d.address),
      city: n(d.city),
      // Coordonnées : mises à jour seulement si une suggestion a été choisie
      // (sinon on garde celles du projet — l'adresse tapée à la main ne les efface pas).
      ...(latMaj != null && lngMaj != null
        ? { lat: latMaj, lng: lngMaj, geofenceRayonM: before.geofenceRayonM ?? 150 }
        : {}),
      responsableId: n(d.responsableId),
      description: n(d.description),
      notifClient: d.notifClient,
      heureArrivee: d.heureArrivee,
    },
  });
  // Plan 22 : projet terminé → certificats de garantie datés (envoi au client après approbation).
  if (before.status !== project.status) await (await import("@/lib/contrat/certificat")).surStatutProjet(id, before.status, project.status, { userId: user.id, nom: user.name ?? "Équipe" });
  const diff = computeDiff(
    { ...before, budget: before.budget ? Number(before.budget) : null },
    { ...project, budget: project.budget ? Number(project.budget) : null },
    PROJECT_FIELDS,
  );
  await recordAudit({
    entityType: "PROJECT",
    entityId: id,
    action: "UPDATE",
    user,
    summary: diff.summary || "Projet mis à jour",
    changes: diff.changes,
  });
  let message: string | undefined;
  if (debutChange || finChange) {
    const { changerDatesProjet } = await import("@/lib/projects/changer-dates");
    // Fin laissée telle quelle : elle suit les travaux (ou le plan) ; fin changée : elle est reprise.
    const r = await changerDatesProjet(id, { debut: debutForm, fin: finChange ? finForm : undefined }, user);
    if (!r.ok) return { ok: false, error: `Projet enregistré, mais les dates n'ont pas changé : ${r.error}` };
    message = [r.resume, ...r.alertes].join(" ");
  }
  revalidatePath("/projets");
  revalidatePath("/planification");
  revalidatePath(`/projets/${id}`);
  return { ok: true, id, message };
});

export const deleteProject = action({ nom: "projets.deleteProject", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string): Promise<ActionResult> => {
  const { db } = await prismaOrg();
  // Mêmes garde-fous que la suppression en lot de la liste (L1-07) : factures, heures, factures fournisseurs, dépenses,
  // soumission / avenant / contrat signés → refus, on archive à la place.
  const etat = (await etatsProjets([id])).get(id);
  if (!etat) return { ok: false, error: "Projet introuvable : il a peut-être déjà été supprimé." };
  if (!etat.supprimable) return { ok: false, error: etat.raisonNonSupprimable ?? "Ce projet ne peut pas être supprimé : archive-le." };
  const before = await db.project.findUnique({ where: { id } });
  // Documents du projet emportés par la cascade : effacés du disque après la suppression
  // (les devis du projet ne sont pas supprimés, seulement détachés).
  const docs = await db.document.findMany({ where: { projectId: id }, select: { id: true, cheminFichier: true } });
  await db.project.delete({ where: { id } });
  await effacerFichiersOrphelins(docs.map((d) => ({ docId: d.id, nomInterne: d.cheminFichier })));
  await recordAudit({
    entityType: "PROJECT",
    entityId: id,
    action: "DELETE",
    user,
    summary: `Projet « ${before?.name ?? id} » supprimé`,
  });
  revalidatePath("/projets");
  return { ok: true };
});

// ── DailyLog (Journal de chantier) ──────────────────────────────────────

const dailyLogSchema = z.object({
  date: z.string().min(1, "La date est requise"),
  meteo: z.string().trim().optional(),
  equipePresente: z.string().trim().optional(),
  travauxRealises: z.string().trim().optional(),
  heures: z.string().trim().optional(),
});

export const createDailyLog = action({ nom: "projets.createDailyLog", roles: "connecte" }, () => async (user, projectId: string, formData: FormData): Promise<ActionResult> => {
  const { db, orgId } = await prismaOrg();
  await exigerProjetVisible(user, projectId);
  const parsed = dailyLogSchema.safeParse({
    date: formData.get("date"),
    meteo: formData.get("meteo") ?? "",
    equipePresente: formData.get("equipePresente") ?? "",
    travauxRealises: formData.get("travauxRealises") ?? "",
    heures: formData.get("heures") ?? "",
  });
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Données invalides" };
  const d = parsed.data;
  const log = await db.dailyLog.create({
    data: {
      organizationId: orgId,
      projectId,
      date: new Date(d.date),
      meteo: n(d.meteo),
      equipePresente: n(d.equipePresente),
      travauxRealises: n(d.travauxRealises),
      heures: num(d.heures),
      authorId: user.id,
    },
  });
  revalidatePath(`/projets/${projectId}`);
  return { ok: true, id: log.id };
});

export const deleteDailyLog = action({ nom: "projets.deleteDailyLog", roles: ["ADMIN", "OFFICE"] }, () => async (_user, logId: string, projectId: string): Promise<ActionResult> => {
  const { db } = await prismaOrg();
  await db.dailyLog.delete({ where: { id: logId } });
  revalidatePath(`/projets/${projectId}`);
  return { ok: true };
});

const photoDatesSchema = z.array(
  z.object({
    id: z.string().min(1),
    date: z.string().datetime({ offset: true }),
  }),
).min(1, "Aucune photo sélectionnée");

/** Change la date de prise de vue (prisLe) d'une ou plusieurs photos de la chronologie. */
export const updatePhotoDates = action({ nom: "projets.updatePhotoDates", roles: ["ADMIN", "OFFICE"] }, () => async (user, projectId: string, updates: { id: string; date: string }[]): Promise<ActionResult> => {
  const { db } = await prismaOrg();
  const parsed = photoDatesSchema.safeParse(updates);
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Données invalides" };

  const ids = parsed.data.map((u) => u.id);
  const docs = await db.document.findMany({
    where: { id: { in: ids }, projectId },
    select: { id: true },
  });
  const valid = new Set(docs.map((d) => d.id));
  const toApply = parsed.data.filter((u) => valid.has(u.id));
  if (toApply.length === 0) return { ok: false, error: "Photos introuvables sur ce projet" };

  // Transaction du client de l'organisation (L2B-12) : `prisma.$transaction` avec des requêtes de `db` ne posait pas
  // l'organisation de la même façon sous RLS (crm_app).
  await db.$transaction(
    toApply.map((u) =>
      db.document.update({ where: { id: u.id }, data: { prisLe: new Date(u.date) } }),
    ),
  );
  await recordAudit({
    entityType: "PROJECT",
    entityId: projectId,
    action: "UPDATE",
    user,
    summary: `Date de ${toApply.length} photo(s) de la chronologie modifiée`,
  });
  revalidatePath(`/projets/${projectId}`);
  return { ok: true };
});

/** Marque le projet payé (ou non) — payé coupe les rappels de paiement. */
export const setProjetPaye = action({ nom: "projets.setProjetPaye", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, paye: boolean): Promise<ActionResult> => {
  const { db } = await prismaOrg();
  await db.project.update({
    where: { id },
    data: { paye, payeAt: paye ? new Date() : null, ...(paye ? { rappelsPaiement: false } : {}) },
  });
  if (paye) await annulerRappelsPaiement(id);
  // Lot 7.3 : tâche « Demander un avis à <client> » au responsable (une seule fois par projet). Rien n'est envoyé.
  if (paye) await tacheDemandeAvis(id, user.id).catch(ignorerErreur("projets.avis"));
  await recordAudit({
    entityType: "PROJECT",
    entityId: id,
    action: "UPDATE",
    user,
    summary: paye ? "Projet marqué payé ✅" : "Projet marqué non payé",
  });
  revalidatePath(`/projets/${id}`);
  revalidatePath("/projets");
  return { ok: true, id };
});

/** Active/désactive les rappels de paiement hebdomadaires (1er rappel dans 7 jours). */
export const setRappelsPaiement = action({ nom: "projets.setRappelsPaiement", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, actif: boolean): Promise<ActionResult> => {
  const { db } = await prismaOrg();
  const project = await db.project.findUnique({ where: { id }, select: { paye: true } });
  if (!project) return { ok: false, error: "Projet introuvable" };
  if (actif && project.paye) return { ok: false, error: "Le projet est déjà payé" };
  await db.project.update({ where: { id }, data: { rappelsPaiement: actif } });
  if (actif) await planifierRappelsPaiement(id);
  else await annulerRappelsPaiement(id);
  await recordAudit({
    entityType: "PROJECT",
    entityId: id,
    action: "UPDATE",
    user,
    summary: actif
      ? "Rappels de paiement activés (hebdomadaires jusqu'au paiement)"
      : "Rappels de paiement désactivés",
  });
  revalidatePath(`/projets/${id}`);
  return { ok: true, id };
});

/**
 * Demande d'avis Google au client (texto + courriel avec le lien d'avis) : logique et garde-fous dans
 * lib/projects/avis.ts (envoyerDemandeAvis : une seule fois par projet, de 9 h à 20 h, refus de la garde en clair).
 */
export const sendReviewRequest = action({ nom: "projets.sendReviewRequest", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string): Promise<ActionResult> => {
  const r = await envoyerDemandeAvis(id, user);
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath(`/projets/${id}`);
  return { ok: true, id, error: r.avertissement };
});

export const addProjectActivity = action({ nom: "projets.addProjectActivity", roles: "connecte" }, () => async (user, projectId: string, formData: FormData): Promise<ActionResult> => {
  await exigerProjetVisible(user, projectId);
  const contenu = String(formData.get("contenu") ?? "").trim();
  const type = String(formData.get("type") || "NOTE");
  if (!contenu) return { ok: false, error: "Le contenu est requis" };
  // Type validé contre l'énumération (L2B-12) : une valeur inconnue faisait planter l'écriture.
  if (!(Object.values(ActivityType) as string[]).includes(type)) return { ok: false, error: "Type d'activité inconnu" };
  await (await prismaOrg()).db.activity.create({
    data: { organizationId: await getOrgId(), projectId, contenu, type: type as ActivityType, userId: user.id },
  });
  revalidatePath(`/projets/${projectId}`);
  return { ok: true };
});

// ── Réglages rapides de la fiche projet (docs/plan/17) ──────────────────────────────────────────
// Rôles « projets » en écriture (L2B-06) : bureau ET chargé de projet, celui-ci sur SES projets seulement
// (exigerProjetVisible en tête de chaque action).
const ROLES_PROJET = rolesPour("projets");

/** Responsable (chargé) du projet, d'un clic. null = personne. */
export const setProjetResponsable = action({ nom: "projets.setProjetResponsable", roles: ROLES_PROJET }, () => async (user, id: string, userId: string | null): Promise<ActionResult> => {
  await exigerProjetVisible(user, id);
  const { db } = await prismaOrg();
  const avant = await db.project.findUnique({ where: { id }, select: { responsableId: true, responsable: { select: { name: true } } } });
  if (!avant) return { ok: false, error: "Projet introuvable" };
  const cible = userId ? await membreActif(userId) : null;
  if (userId && !cible) return { ok: false, error: "Collègue introuvable ou inactif." };
  if (avant.responsableId === (cible?.id ?? null)) return { ok: true };
  await db.project.update({ where: { id }, data: { responsableId: cible?.id ?? null } });
  if (cible) await suiviSuitResponsable({ projectId: id }, cible.id);
  const resume = `Responsable : ${avant.responsable?.name ?? "personne"} → ${cible?.name ?? "personne"}`;
  await noterReglage({ projectId: id }, user.id, resume);
  await recordAudit({ entityType: "PROJECT", entityId: id, action: "UPDATE", user, summary: resume });
  revalidatePath("/projets");
  revalidatePath(`/projets/${id}`);
  return { ok: true };
});

/** Prochain suivi du projet : UNE tâche « 📞 Suivi projet » au responsable. */
export const setProjetSuivi = action({ nom: "projets.setProjetSuivi", roles: ROLES_PROJET }, () => async (user, id: string, le: string | null, note: string | null = null): Promise<ActionResult> => {
  await exigerProjetVisible(user, id);
  const date = le ? new Date(le) : null;
  if (date && Number.isNaN(date.getTime())) return { ok: false, error: "Date invalide" };
  const p = await (await prismaOrg()).db.project.findUnique({ where: { id }, select: { name: true, responsableId: true } });
  if (!p) return { ok: false, error: "Projet introuvable" };
  const texte = date ? (note ?? "").trim().slice(0, 300) || null : null;
  await fixerSuiviTache({ cible: { projectId: id }, date, description: `${p.name}${texte ? ` — ${texte}` : ""}`, pour: p.responsableId ?? user.id, createdById: user.id });
  await noterReglage({ projectId: id }, user.id, date ? `Prochain suivi : ${formatJourQuebec(date)}${texte ? ` (${texte})` : ""}` : "Prochain suivi retiré");
  revalidatePath(`/projets/${id}`);
  revalidatePath("/taches");
  return { ok: true };
});

const libAttenteProjet = (v: string | null) => (v === "CLIENT" ? "le client" : v === "FOURNISSEUR" ? "un fournisseur" : v === "NOUS" ? "nous" : "rien");
const libPrioriteProjet: Record<string, string> = { NORMALE: "Normale", HAUTE: "Haute", CHAUD: "Chaud" };

/** En attente de : client / fournisseur / nous (null = rien) + note courte. */
export const setProjetAttente = action({ nom: "projets.setProjetAttente", roles: ROLES_PROJET }, () => async (user, id: string, de: "CLIENT" | "FOURNISSEUR" | "NOUS" | null, note: string | null = null): Promise<ActionResult> => {
  await exigerProjetVisible(user, id);
  if (de !== null && !["CLIENT", "FOURNISSEUR", "NOUS"].includes(de)) return { ok: false, error: "Valeur invalide" };
  const { db } = await prismaOrg();
  const avant = await db.project.findUnique({ where: { id }, select: { attenteDe: true, attenteNote: true, attenteDepuis: true } });
  if (!avant) return { ok: false, error: "Projet introuvable" };
  const texte = de ? (note ?? "").trim().slice(0, 300) || null : null;
  await db.project.update({
    where: { id },
    data: { attenteDe: de, attenteNote: texte, attenteDepuis: de ? (avant.attenteDe === de && avant.attenteDepuis ? avant.attenteDepuis : new Date()) : null },
  });
  if (avant.attenteDe !== de || (avant.attenteNote ?? null) !== texte) {
    const resume = `En attente de : ${libAttenteProjet(avant.attenteDe)} → ${libAttenteProjet(de)}${texte ? ` (${texte})` : ""}`;
    await noterReglage({ projectId: id }, user.id, resume);
    await recordAudit({ entityType: "PROJECT", entityId: id, action: "UPDATE", user, summary: resume });
  }
  revalidatePath("/projets");
  revalidatePath(`/projets/${id}`);
  return { ok: true };
});

/** Priorité du projet. */
export const setProjetPriorite = action({ nom: "projets.setProjetPriorite", roles: ROLES_PROJET }, () => async (user, id: string, priorite: "NORMALE" | "HAUTE" | "CHAUD"): Promise<ActionResult> => {
  await exigerProjetVisible(user, id);
  if (!["NORMALE", "HAUTE", "CHAUD"].includes(priorite)) return { ok: false, error: "Valeur invalide" };
  const { db } = await prismaOrg();
  const avant = await db.project.findUnique({ where: { id }, select: { priorite: true } });
  if (!avant) return { ok: false, error: "Projet introuvable" };
  if (avant.priorite === priorite) return { ok: true };
  await db.project.update({ where: { id }, data: { priorite } });
  const resume = `Priorité : ${libPrioriteProjet[avant.priorite]} → ${libPrioriteProjet[priorite]}`;
  await noterReglage({ projectId: id }, user.id, resume);
  await recordAudit({ entityType: "PROJECT", entityId: id, action: "UPDATE", user, summary: resume });
  revalidatePath("/projets");
  revalidatePath(`/projets/${id}`);
  return { ok: true };
});
