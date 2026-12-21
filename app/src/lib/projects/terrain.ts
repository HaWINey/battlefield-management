/**
 * Lot 6 — « sur le chantier » : rapport de fin de journée, déficiences (retouches avant la remise), imprévu → avenant et
 * vue « aujourd'hui sur le chantier ». Les actions (app/(app)/projets/terrain-actions.ts) ne sont que des enveloppes :
 * contrôle de rôle et du projet visible, puis ces fonctions.
 *
 * Règles : JAMAIS de prix dans un message du canal de chantier, un texto ou une page du terrain (le montant d'un avenant
 * ne se lit et ne s'écrit que par les rôles des finances) ; jours en heure de Québec ; le canal reste interne. Passer un
 * avenant à ENVOYE à la main n'envoie RIEN au client (suivi interne) ; l'envoi pour signature en ligne et la signature du
 * client sont dans lib/projects/avenant-client.ts.
 */
import { Prisma, type ChangeOrderStatus } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { journal, ignorerErreur } from "@/lib/journal";
import { instantQuebec } from "@/lib/fuseau-quebec";
import { assurerCanalProjet, publierDansCanal } from "@/lib/chat/chantier";
import { jourQuebec, plusJours, versDate, versJour, type Jour } from "./calendrier";
import { ID_CLIENT_RE } from "@/lib/hors-ligne/terrain";
import { urlApp } from "@/lib/config/url-app";

// ── Fonctions PURES (testées) ────────────────────────────────────────────────────────────────────────────────────

const r2 = (v: number) => Math.round(v * 100) / 100;

/** Heures pointées d'une journée (entrées fermées : heures calculées, sinon durée ; entrée ouverte : jusqu'à maintenant), au quart d'heure. */
export function heuresPointees(entrees: { clockIn: Date; clockOut: Date | null; heuresTravaillees: number | null }[], maintenant: Date): number {
  let h = 0;
  for (const e of entrees) {
    if (e.clockOut) h += e.heuresTravaillees ?? Math.max(0, (e.clockOut.getTime() - e.clockIn.getTime()) / 3_600_000);
    else h += Math.max(0, (maintenant.getTime() - e.clockIn.getTime()) / 3_600_000);
  }
  return Math.round(h * 4) / 4;
}

/** Bornes (instants UTC) d'une journée de Québec. */
export function bornesJourQuebec(j: Jour): { debut: Date; fin: Date } {
  const [a, m, d] = j.split("-").map(Number);
  const [a2, m2, d2] = plusJours(j, 1).split("-").map(Number);
  return { debut: instantQuebec(a, m, d, 0), fin: instantQuebec(a2, m2, d2, 0) };
}

const propre = (t: string | null | undefined) => (t ?? "").replace(/\s+\n/g, "\n").trim();
const court = (t: string, max: number) => (t.length > max ? `${t.slice(0, max - 1)}…` : t);
/** Lot 5 (L5-02/L5-03) : clé d'idempotence de la file hors ligne (route /api/terrain/*) ; ignorée si mal formée. */
const cleClient = (v: unknown) => (typeof v === "string" && ID_CLIENT_RE.test(v) ? v : null);

/** Message du rapport de fin de journée pour le canal du chantier. Aucun prix. `responsableId` : mentionné s'il y a un blocage. */
export function messageRapport(r: { auteur: string; jour: Jour; fait: string; bloque?: string | null; heures?: number | null; meteo?: string | null; nbPhotos?: number; responsableId?: string | null; modifie?: boolean }): string {
  const date = new Date(`${r.jour}T12:00:00Z`).toLocaleDateString("fr-CA", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  const lignes = [`📝 Rapport de fin de journée${r.modifie ? " (mis à jour)" : ""} — ${r.auteur}, ${date}`];
  lignes.push(court(propre(r.fait), 1500) || "(rien d'inscrit)");
  const details = [r.heures != null && r.heures > 0 ? `${String(r.heures).replace(".", ",")} h` : null, propre(r.meteo) ? `météo : ${propre(r.meteo)}` : null, r.nbPhotos ? `${r.nbPhotos} photo${r.nbPhotos > 1 ? "s" : ""}` : null].filter(Boolean);
  if (details.length) lignes.push(details.join(" · "));
  const b = propre(r.bloque);
  if (b) lignes.push(`⚠ Bloqué : ${court(b, 800)}${r.responsableId ? ` <@${r.responsableId}>` : ""}`);
  return lignes.join("\n");
}

/** Texto d'alerte au bureau quand un rapport signale un blocage. Aucun prix. */
export function texteAlerteBlocage(r: { projet: string; auteur: string; bloque: string; lien: string }): string {
  return `⚠ Chantier bloqué — ${r.projet} (${r.auteur}) : ${court(propre(r.bloque), 300)}\n${r.lien}`;
}

/** Numéro du prochain avenant : « AV-<n° du projet>-<n> » (ou « AV-<n> » sans numéro de projet), n = premier libre. */
export function numeroAvenant(numeroProjet: string | null | undefined, existants: string[]): string {
  const base = numeroProjet?.trim() ? `AV-${numeroProjet.trim()}-` : "AV-";
  const pris = new Set(existants);
  let n = existants.length + 1;
  while (pris.has(`${base}${n}`)) n++;
  return `${base}${n}`;
}

/** Changements de statut permis d'un avenant (suivi interne : rien ne part au client). */
export const TRANSITIONS_AVENANT: Record<ChangeOrderStatus, ChangeOrderStatus[]> = {
  BROUILLON: ["ENVOYE"],
  ENVOYE: ["ACCEPTE", "REFUSE", "BROUILLON"],
  ACCEPTE: ["ENVOYE"],
  REFUSE: ["BROUILLON"],
};
export const transitionAvenantPermise = (de: ChangeOrderStatus, vers: ChangeOrderStatus) => TRANSITIONS_AVENANT[de].includes(vers);

/** Message d'un imprévu pour le canal du chantier. JAMAIS le montant. */
export function messageImprevu(r: { auteur: string; numero: string; description: string; impactJours: number; responsableId?: string | null }): string {
  const lignes = [`🚧 Imprévu signalé par ${r.auteur} (avenant ${r.numero}, à chiffrer par le bureau)`, court(propre(r.description), 1200)];
  if (r.impactJours > 0) lignes.push(`Impact prévu : ${r.impactJours} jour${r.impactJours > 1 ? "s" : ""} de plus`);
  lignes.push(`À faire approuver par le client avant de continuer ces travaux.${r.responsableId ? ` <@${r.responsableId}>` : ""}`);
  return lignes.join("\n");
}

export const MESSAGE_RETOUCHES_FAITES = "✅ Toutes les retouches sont faites : prêt pour l'inspection finale.";

/** Compteur « 3 à faire » / « tout est fait » d'une liste de déficiences. */
export function compteurDeficiences(statuts: string[]): { aFaire: number; faites: number; libelle: string } {
  const aFaire = statuts.filter((s) => s !== "FAIT").length;
  const faites = statuts.length - aFaire;
  return { aFaire, faites, libelle: !statuts.length ? "aucune" : aFaire ? `${aFaire} à faire` : "tout est fait" };
}

// ── Accès à la base ───────────────────────────────────────────────────────────────────────────────────────────────

type Acteur = { id: string; name?: string | null; email?: string | null };
const nomDe = (u: Acteur) => u.name?.trim() || u.email || "Quelqu'un";
const lien = (chemin: string) => `${urlApp()}${chemin}`;

/** Publie dans le canal du chantier (créé au besoin, l'auteur y est ajouté). Au mieux : jamais d'échec de l'action pour ça. */
async function publier(projectId: string, texte: string, auteurId: string | null): Promise<boolean> {
  try {
    const c = await assurerCanalProjet(projectId, { creeParId: auteurId, membres: [auteurId] });
    if (!c) return false;
    return !!(await publierDansCanal(c.canalId, texte, auteurId));
  } catch (e) {
    journal.error("[terrain] publication dans le canal du chantier :", e);
    return false;
  }
}

/** Documents (photos) du projet parmi ces identifiants. */
async function photosDuProjet(projectId: string, ids: string[]): Promise<string[]> {
  const u = [...new Set(ids.filter(Boolean))].slice(0, 30);
  if (!u.length) return [];
  const { db } = await prismaOrg();
  return (await db.document.findMany({ where: { id: { in: u }, projectId }, select: { id: true } })).map((d) => d.id);
}

// ── Rapport de fin de journée ─────────────────────────────────────────────────────────────────────────────────────

export interface ChampsRapport {
  fait: string;
  bloque?: string | null;
  heures?: number | null;
  meteo?: string | null;
  /** Photos déjà téléversées sur le projet (/api/upload avec projectId) : rattachées au rapport. */
  photoIds?: string[];
  /** Jour (AAAA-MM-JJ, heure de Québec). Défaut : aujourd'hui. */
  jour?: Jour;
}

/** Rapport existant de la personne ce jour-là sur ce projet + heures pointées (pour pré-remplir). */
export async function contexteRapport(projectId: string, userId: string, jour: Jour = jourQuebec(new Date()), maintenant = new Date()) {
  const { db } = await prismaOrg();
  const { debut, fin } = bornesJourQuebec(jour);
  const [log, entrees] = await Promise.all([
    db.dailyLog.findFirst({
      where: { projectId, authorId: userId, date: versDate(jour) },
      orderBy: { createdAt: "desc" },
      select: { id: true, travauxRealises: true, blocage: true, heures: true, meteo: true, documents: { select: { id: true, nom: true }, orderBy: { createdAt: "asc" } } },
    }),
    db.timeClockEntry.findMany({ where: { projectId, resource: { userId }, clockIn: { gte: debut, lt: fin } }, select: { clockIn: true, clockOut: true, heuresTravaillees: true } }),
  ]);
  const pointees = entrees.length ? heuresPointees(entrees.map((e) => ({ ...e, heuresTravaillees: e.heuresTravaillees == null ? null : Number(e.heuresTravaillees) })), maintenant) : null;
  return {
    jour,
    heuresPointees: pointees,
    rapport: log ? { id: log.id, fait: log.travauxRealises ?? "", bloque: log.blocage ?? "", heures: log.heures == null ? null : Number(log.heures), meteo: log.meteo ?? "", photos: log.documents } : null,
  };
}

export type ResultatRapport = { ok: true; id: string; cree: boolean; publie: boolean; alerte: boolean } | { ok: false; error: string };

/** Enregistre (ou modifie) LE rapport de la personne ce jour-là sur ce projet ; résumé dans le canal ; blocage = alerte. */
export async function enregistrerRapport(user: Acteur, projectId: string, c: ChampsRapport): Promise<ResultatRapport> {
  const { db, orgId } = await prismaOrg();
  const fait = propre(c.fait);
  if (!fait) return { ok: false, error: "Écris ce qui a été fait aujourd'hui." };
  const jour = c.jour && /^\d{4}-\d{2}-\d{2}$/.test(c.jour) ? c.jour : jourQuebec(new Date());
  if (c.heures != null && (!Number.isFinite(c.heures) || c.heures < 0 || c.heures > 24)) return { ok: false, error: "Heures invalides (entre 0 et 24)." };
  const projet = await db.project.findUnique({ where: { id: projectId }, select: { id: true, name: true, responsableId: true } });
  if (!projet) return { ok: false, error: "Projet introuvable." };
  const bloque = propre(c.bloque) || null;
  const meteo = propre(c.meteo) || null;
  const heures = c.heures == null ? null : new Prisma.Decimal(r2(c.heures));
  const existant = await db.dailyLog.findFirst({ where: { projectId, authorId: user.id, date: versDate(jour) }, orderBy: { createdAt: "desc" }, select: { id: true, blocage: true } });
  const donnees = { travauxRealises: fait, blocage: bloque, meteo, heures, equipePresente: nomDe(user) };
  const log = existant
    ? await db.dailyLog.update({ where: { id: existant.id }, data: donnees, select: { id: true } })
    : await db.dailyLog.create({ data: { organizationId: orgId, projectId, authorId: user.id, date: versDate(jour), ...donnees }, select: { id: true } });
  const photos = await photosDuProjet(projectId, c.photoIds ?? []);
  if (photos.length) await db.document.updateMany({ where: { id: { in: photos } }, data: { dailyLogId: log.id, categorie: "PHOTO" } });
  const nbPhotos = await db.document.count({ where: { dailyLogId: log.id } });
  const publie = await publier(projectId, messageRapport({ auteur: nomDe(user), jour, fait, bloque, heures: c.heures ?? null, meteo, nbPhotos, responsableId: bloque && projet.responsableId !== user.id ? projet.responsableId : null, modifie: !!existant }), user.id);
  let alerte = false;
  if (bloque && bloque !== existant?.blocage) {
    try {
      const { texterAdmin } = await import("@/lib/notify-admin");
      await texterAdmin(texteAlerteBlocage({ projet: projet.name, auteur: nomDe(user), bloque, lien: lien(`/projets/${projectId}`) }), { equipe: true, cle: `chantier-bloque:${projectId}:${jour}` });
      alerte = true;
    } catch (e) {
      journal.error("[terrain] alerte de blocage :", e);
    }
  }
  return { ok: true, id: log.id, cree: !existant, publie, alerte };
}

// ── Déficiences ──────────────────────────────────────────────────────────────────────────────────────────────────

export async function listerDeficiences(projectId: string) {
  const { db } = await prismaOrg();
  const items = await db.punchListItem.findMany({
    where: { projectId },
    orderBy: [{ statut: "asc" }, { createdAt: "asc" }],
    select: { id: true, description: true, statut: true, note: true, photoDocumentId: true, faitLe: true, faitParId: true, creeParId: true, assignedToId: true, assignedTo: { select: { name: true } }, createdAt: true },
  });
  const ids = [...new Set(items.map((i) => i.faitParId).filter((x): x is string => !!x))];
  const noms = new Map(ids.length ? (await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]) : []);
  return items.map((i) => ({ id: i.id, description: i.description, statut: i.statut, note: i.note, photoDocumentId: i.photoDocumentId, faitLe: i.faitLe, faitPar: i.faitParId ? noms.get(i.faitParId) ?? null : null, creeParId: i.creeParId, assignedToId: i.assignedToId, assigne: i.assignedTo?.name ?? null, createdAt: i.createdAt }));
}
export type Deficience = Awaited<ReturnType<typeof listerDeficiences>>[number];

export async function ajouterDeficience(user: Acteur, projectId: string, c: { description: string; note?: string | null; photoDocumentId?: string | null; assignedToId?: string | null; idClient?: string | null }): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const { db, orgId } = await prismaOrg();
  const description = court(propre(c.description), 500);
  if (!description) return { ok: false, error: "Décris la retouche à faire." };
  if (!(await db.project.findUnique({ where: { id: projectId }, select: { id: true } }))) return { ok: false, error: "Projet introuvable." };
  const photo = c.photoDocumentId ? (await photosDuProjet(projectId, [c.photoDocumentId]))[0] ?? null : null;
  if (c.photoDocumentId && !photo) return { ok: false, error: "Photo introuvable sur ce projet." };
  if (photo) await db.document.update({ where: { id: photo }, data: { categorie: "PHOTO" } });
  const assignedToId = c.assignedToId?.trim() || null;
  if (assignedToId) {
    const { membreDe } = await import("@/lib/organisation/membres");
    if (!(await db.user.findFirst({ where: { id: assignedToId, ...membreDe(orgId) }, select: { id: true } }))) return { ok: false, error: "Personne assignée introuvable dans l'équipe." };
  }
  const d = await db.punchListItem.create({ data: { organizationId: orgId, projectId, description, note: propre(c.note) || null, photoDocumentId: photo, assignedToId, creeParId: user.id, idClient: cleClient(c.idClient) }, select: { id: true } });
  return { ok: true, id: d.id };
}

/** Coche (fait) ou rouvre une déficience. La dernière cochée d'un projet qui en avait → message « prêt pour l'inspection ». */
export async function cocherDeficience(user: Acteur, id: string, fait: boolean): Promise<{ ok: true; projectId: string; aFaire: number; toutesFaites: boolean } | { ok: false; error: string }> {
  const { db } = await prismaOrg();
  const d = await db.punchListItem.findUnique({ where: { id }, select: { id: true, projectId: true, statut: true } });
  if (!d) return { ok: false, error: "Déficience introuvable." };
  const voulu = fait ? "FAIT" : "A_FAIRE";
  if (d.statut !== voulu) {
    await db.punchListItem.update({ where: { id }, data: fait ? { statut: "FAIT", faitLe: new Date(), faitParId: user.id } : { statut: "A_FAIRE", faitLe: null, faitParId: null } });
  }
  const aFaire = await db.punchListItem.count({ where: { projectId: d.projectId, statut: "A_FAIRE" } });
  const toutesFaites = fait && d.statut !== "FAIT" && aFaire === 0;
  if (toutesFaites) await publier(d.projectId, MESSAGE_RETOUCHES_FAITES, user.id);
  return { ok: true, projectId: d.projectId, aFaire, toutesFaites };
}

export async function projetDeDeficience(id: string): Promise<{ projectId: string; creeParId: string | null } | null> {
  const { db } = await prismaOrg();
  return db.punchListItem.findUnique({ where: { id }, select: { projectId: true, creeParId: true } });
}

export async function supprimerDeficience(id: string): Promise<{ ok: true; projectId: string } | { ok: false; error: string }> {
  const { db } = await prismaOrg();
  const d = await db.punchListItem.findUnique({ where: { id }, select: { projectId: true } });
  if (!d) return { ok: false, error: "Déficience introuvable." };
  await db.punchListItem.delete({ where: { id } });
  return { ok: true, projectId: d.projectId };
}

// ── Imprévu → avenant ────────────────────────────────────────────────────────────────────────────────────────────

export interface ChampsImprevu {
  description: string;
  impactJours?: number | null;
  /** Montant AVANT TAXES : seulement si `peutChiffrer` (rôles des finances), sinon ignoré. */
  montant?: number | null;
  photoDocumentId?: string | null;
  /** Clé d'idempotence de la file hors ligne (lot 5) : un renvoi ne crée pas un 2e avenant (index unique). */
  idClient?: string | null;
}

/** Crée l'avenant BROUILLON, la tâche « Chiffrer et faire approuver » au responsable et le message du canal. */
export async function signalerImprevu(user: Acteur, projectId: string, c: ChampsImprevu, o: { peutChiffrer: boolean }): Promise<{ ok: true; id: string; numero: string; todoId: string } | { ok: false; error: string }> {
  const { db, orgId } = await prismaOrg();
  const description = court(propre(c.description), 2000);
  if (!description) return { ok: false, error: "Décris l'imprévu." };
  const impact = c.impactJours == null ? 0 : Math.trunc(c.impactJours);
  if (!Number.isFinite(impact) || impact < 0 || impact > 365) return { ok: false, error: "Impact en jours invalide (0 à 365)." };
  const montant = o.peutChiffrer && c.montant != null ? c.montant : null;
  if (montant != null && (!Number.isFinite(montant) || montant < 0 || montant > 10_000_000)) return { ok: false, error: "Montant invalide." };
  const p = await db.project.findUnique({ where: { id: projectId }, select: { id: true, name: true, numero: true, responsableId: true, clientId: true } });
  if (!p) return { ok: false, error: "Projet introuvable." };
  const photo = c.photoDocumentId ? (await photosDuProjet(projectId, [c.photoDocumentId]))[0] ?? null : null;
  if (c.photoDocumentId && !photo) return { ok: false, error: "Photo introuvable sur ce projet." };
  if (photo) await db.document.update({ where: { id: photo }, data: { categorie: "PHOTO" } });
  const existants = (await db.changeOrder.findMany({ where: { projectId }, select: { numero: true } })).map((x) => x.numero);
  const numero = numeroAvenant(p.numero, existants);
  const av = await db.changeOrder.create({
    data: { organizationId: orgId, projectId, numero, description, montant: new Prisma.Decimal(r2(montant ?? 0)), impactEcheancierJours: impact, status: "BROUILLON", photoDocumentId: photo, creeParId: user.id, idClient: cleClient(c.idClient) },
    select: { id: true },
  });
  const pour = p.responsableId;
  const todo = await db.todo.create({
    data: {
      organizationId: orgId, projectId, titre: `Chiffrer et faire approuver l'avenant ${numero} — ${p.name}`,
      description: `Imprévu signalé par ${nomDe(user)} :\n${description}${impact > 0 ? `\nImpact prévu : ${impact} jour(s).` : ""}\n\nChiffrer le montant avant taxes (fiche du projet, Avenants), le faire approuver par le client, puis passer l'avenant à « Accepté ».`,
      priorite: "HAUTE", statut: "A_FAIRE", echeance: new Date(Date.now() + 24 * 3_600_000), createdById: user.id,
      ...(pour ? { assignedToId: pour, assignations: { create: [{ organizationId: orgId, userId: pour }] } } : {}),
    },
    select: { id: true },
  });
  await publier(projectId, messageImprevu({ auteur: nomDe(user), numero, description, impactJours: impact, responsableId: pour && pour !== user.id ? pour : null }), user.id);
  return { ok: true, id: av.id, numero, todoId: todo.id };
}

/** Un avenant signé en ligne par le client ne se modifie plus (ni statut, ni montant) : corriger = nouvel avenant. */
export const AVENANT_SIGNE = "Cet avenant est signé par le client : il ne se modifie plus. Pour corriger, crée un nouvel avenant (montant en plus ou en moins).";

export async function listerAvenants(projectId: string, o: { avecMontant: boolean }) {
  const { db } = await prismaOrg();
  const l = await db.changeOrder.findMany({
    where: { projectId },
    orderBy: { createdAt: "asc" },
    select: { id: true, numero: true, description: true, montant: true, impactEcheancierJours: true, status: true, photoDocumentId: true, finRepousseeLe: true, createdAt: true, quoteId: true, envoyeLe: true, signedAt: true, signedName: true, refuseLe: true, refusNote: true },
  });
  return l.map((a) => ({ envoyeLe: a.envoyeLe, signeLe: a.signedAt, signePar: a.signedName, refuseLe: a.refuseLe, refusNote: a.refusNote, id: a.id, numero: a.numero, description: a.description, montant: o.avecMontant ? Number(a.montant) : null, impactJours: a.impactEcheancierJours, statut: a.status, photoDocumentId: a.photoDocumentId, finRepousseeLe: a.finRepousseeLe, createdAt: a.createdAt, quoteId: a.quoteId }));
}
export type Avenant = Awaited<ReturnType<typeof listerAvenants>>[number];

export async function projetDAvenant(id: string): Promise<string | null> {
  const { db } = await prismaOrg();
  return (await db.changeOrder.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null;
}

/** Change le statut (suivi interne, rien n'est envoyé au client). Montant facultatif (avant taxes) en même temps. */
export async function changerStatutAvenant(id: string, statut: ChangeOrderStatus, o: { montant?: number | null } = {}): Promise<{ ok: true; projectId: string; proposerRepousser: number } | { ok: false; error: string }> {
  const { db } = await prismaOrg();
  const a = await db.changeOrder.findUnique({ where: { id }, select: { projectId: true, status: true, impactEcheancierJours: true, finRepousseeLe: true, signedAt: true } });
  if (!a) return { ok: false, error: "Avenant introuvable." };
  if (a.signedAt && a.status !== statut) return { ok: false, error: AVENANT_SIGNE };
  if (a.signedAt && o.montant != null) return { ok: false, error: AVENANT_SIGNE };
  if (a.status !== statut && !transitionAvenantPermise(a.status, statut)) return { ok: false, error: `Passage de ${a.status} à ${statut} non permis.` };
  if (o.montant != null && (!Number.isFinite(o.montant) || o.montant < 0 || o.montant > 10_000_000)) return { ok: false, error: "Montant invalide." };
  await db.changeOrder.update({ where: { id }, data: { status: statut, ...(o.montant != null ? { montant: new Prisma.Decimal(r2(o.montant)) } : {}) } });
  // I6 : avenant préparé depuis le configurateur 3D accepté → nouvelle conception de référence (au mieux).
  if (statut === "ACCEPTE") await import("@/lib/configurateur-3d/serveur/avenant").then((m) => m.referenceApresAvenant(id)).catch(ignorerErreur("configurateur-avenant"));
  return { ok: true, projectId: a.projectId, proposerRepousser: statut === "ACCEPTE" && a.impactEcheancierJours > 0 && !a.finRepousseeLe ? a.impactEcheancierJours : 0 };
}

/** Chiffre (ou corrige) un avenant : montant avant taxes, description. Rôles des finances seulement (action). */
export async function chiffrerAvenant(id: string, c: { montant: number; description?: string | null }): Promise<{ ok: true; projectId: string } | { ok: false; error: string }> {
  const { db } = await prismaOrg();
  if (!Number.isFinite(c.montant) || c.montant < 0 || c.montant > 10_000_000) return { ok: false, error: "Montant invalide." };
  const a = await db.changeOrder.findUnique({ where: { id }, select: { projectId: true, signedAt: true } });
  if (!a) return { ok: false, error: "Avenant introuvable." };
  if (a.signedAt) return { ok: false, error: AVENANT_SIGNE };
  const description = propre(c.description);
  await db.changeOrder.update({ where: { id }, data: { montant: new Prisma.Decimal(r2(c.montant)), ...(description ? { description: court(description, 2000) } : {}) } });
  return { ok: true, projectId: a.projectId };
}

/** Repousse la fin du projet de l'impact de l'avenant ACCEPTÉ (jours ouvrables du calendrier de l'entreprise), une seule fois. */
export async function repousserFinProjet(id: string): Promise<{ ok: true; projectId: string; ancienneFin: Jour | null; nouvelleFin: Jour } | { ok: false; error: string }> {
  const { db } = await prismaOrg();
  const a = await db.changeOrder.findUnique({ where: { id }, select: { projectId: true, status: true, impactEcheancierJours: true, finRepousseeLe: true, project: { select: { dateFin: true, dateDebut: true } } } });
  if (!a) return { ok: false, error: "Avenant introuvable." };
  if (a.status !== "ACCEPTE") return { ok: false, error: "Seul un avenant accepté repousse la fin du projet." };
  if (a.impactEcheancierJours <= 0) return { ok: false, error: "Cet avenant n'a pas d'impact sur l'échéancier." };
  if (a.finRepousseeLe) return { ok: false, error: "La fin du projet a déjà été repoussée pour cet avenant." };
  const { calendrierOrg } = await import("./start");
  const { cal } = await calendrierOrg(db as never);
  const ancienne = a.project.dateFin ? versJour(a.project.dateFin) : null;
  const depart = ancienne ?? (a.project.dateDebut ? versJour(a.project.dateDebut) : jourQuebec(new Date()));
  const nouvelle = cal.decaler(depart, a.impactEcheancierJours);
  // Marque d'abord (conditionnelle) : deux clics simultanés ne repoussent jamais deux fois.
  const marque = await db.changeOrder.updateMany({ where: { id, finRepousseeLe: null }, data: { finRepousseeLe: new Date() } });
  if (!marque.count) return { ok: false, error: "La fin du projet a déjà été repoussée pour cet avenant." };
  await db.project.update({ where: { id: a.projectId }, data: { dateFin: versDate(nouvelle) } });
  return { ok: true, projectId: a.projectId, ancienneFin: ancienne, nouvelleFin: nouvelle };
}

// ── Lectures ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** Rapports récents, déficiences et avenants d'un projet (MCP `terrain-projet.etat`). Montants : finances seulement. */
export async function etatTerrain(projectId: string, o: { avecMontant: boolean; rapports?: number }) {
  const { db } = await prismaOrg();
  const [rapports, deficiences, avenants] = await Promise.all([
    db.dailyLog.findMany({
      where: { projectId },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take: Math.min(Math.max(o.rapports ?? 5, 1), 30),
      select: { id: true, date: true, travauxRealises: true, blocage: true, heures: true, meteo: true, author: { select: { name: true } }, _count: { select: { documents: true } } },
    }),
    listerDeficiences(projectId),
    listerAvenants(projectId, { avecMontant: o.avecMontant }),
  ]);
  return {
    rapports: rapports.map((r) => ({ id: r.id, jour: versJour(r.date), auteur: r.author?.name ?? null, fait: r.travauxRealises, bloque: r.blocage, heures: r.heures == null ? null : Number(r.heures), meteo: r.meteo, photos: r._count.documents })),
    deficiences: { ...compteurDeficiences(deficiences.map((d) => d.statut)), liste: deficiences.map((d) => ({ id: d.id, description: d.description, statut: d.statut, assigne: d.assigne, faitLe: d.faitLe, faitPar: d.faitPar, note: d.note, photoDocumentId: d.photoDocumentId })) },
    avenants,
  };
}

/** « Aujourd'hui sur le chantier » : pointés en ce moment, tâches du jour, dernier rapport, déficiences ouvertes, avenants en attente. */
export async function aujourdhuiSurLeChantier(projectId: string, maintenant = new Date()) {
  const { db } = await prismaOrg();
  const jour = jourQuebec(maintenant);
  const d = versDate(jour);
  const [pointes, taches, dernier, deficiences, avenants] = await Promise.all([
    db.timeClockEntry.findMany({ where: { projectId, clockOut: null }, orderBy: { clockIn: "asc" }, select: { id: true, clockIn: true, resource: { select: { nom: true } } } }),
    db.scheduleTask.findMany({
      where: { projectId, isMilestone: false, dateDebut: { lte: d }, dateFin: { gte: d } },
      orderBy: [{ dateDebut: "asc" }, { ordre: "asc" }],
      select: { id: true, nom: true, progression: true, termineeLe: true, assignedToUser: { select: { name: true } }, sousTraitant: { select: { nom: true } } },
    }),
    db.dailyLog.findFirst({
      where: { projectId },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      select: { id: true, date: true, travauxRealises: true, blocage: true, author: { select: { name: true } }, documents: { select: { id: true, nom: true }, orderBy: { createdAt: "desc" }, take: 3 } },
    }),
    db.punchListItem.findMany({ where: { projectId, statut: "A_FAIRE" }, orderBy: { createdAt: "asc" }, take: 20, select: { id: true, description: true, assignedTo: { select: { name: true } } } }),
    db.changeOrder.findMany({ where: { projectId, status: { in: ["BROUILLON", "ENVOYE"] } }, orderBy: { createdAt: "asc" }, select: { id: true, numero: true, description: true, status: true, impactEcheancierJours: true } }),
  ]);
  return {
    jour,
    pointes: pointes.map((p) => ({ id: p.id, nom: p.resource.nom, depuis: p.clockIn })),
    taches: taches.map((t) => ({ id: t.id, nom: t.nom, progression: t.progression, terminee: !!t.termineeLe, qui: t.assignedToUser?.name ?? t.sousTraitant?.nom ?? null })),
    dernierRapport: dernier ? { id: dernier.id, jour: versJour(dernier.date), auteur: dernier.author?.name ?? null, fait: dernier.travauxRealises, bloque: dernier.blocage, photos: dernier.documents } : null,
    deficiences: deficiences.map((x) => ({ id: x.id, description: x.description, assigne: x.assignedTo?.name ?? null })),
    avenants: avenants.map((a) => ({ id: a.id, numero: a.numero, description: a.description, statut: a.status, impactJours: a.impactEcheancierJours })),
  };
}
