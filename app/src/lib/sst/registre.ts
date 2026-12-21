/**
 * Registre de santé-sécurité (étape d, 2026-12-11) : règles appliquées CÔTÉ SERVEUR.
 * - JAMAIS de suppression (aucune fonction ici, aucune action, aucune entrée MCP).
 * - Après signature, l'entrée ne se modifie plus : correction = RegistreSstNote datée.
 * - Données de santé : peutLire (le travailleur voit les siennes, les responsables tout, personne d'autre).
 * - Tout passe par recordAudit, avec un résumé SANS détail de santé.
 * - Notifications aux responsables : texte fixe sans détail (messageNotificationSst).
 * Numéro séquentiel par organisation : max + 1 dans une transaction, réessai sur doublon (contrainte unique).
 */
import { Prisma, type RegistreSst } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { utilisateurDeLOrganisation } from "@/lib/organisation/membres";
import { recordAudit } from "@/lib/audit";
import { journal, ignorerErreur } from "@/lib/journal";
import { instantQuebec } from "@/lib/fuseau-quebec";
import { jourQuebec } from "@/lib/projects/calendrier";
import { lireReglagesFlotte } from "@/lib/flotte/reglages";
import type { SessionUser } from "@/lib/session";
import {
  SUITES_SST, TYPES_SST, casGravesValides, estAccidentGrave, estResponsableSst, lireSuivi, messageNotificationSst, peutLire, peutModifier,
  type SuiteSst, type TypeSst,
} from "./regles";

export { peutLire, peutModifier, estAccidentGrave, messageNotificationSst } from "./regles";

export class RefusSst extends Error {}

/** Champs saisis (téléphone, bureau ou MCP). */
export interface DonneesEntree {
  type: TypeSst;
  travailleurUserId: string | null;
  travailleurNom: string;
  poste: string | null;
  /** AAAA-MM-JJ (jour de Québec) */
  date: string;
  heure: string | null;
  projectId: string | null;
  resourceId: string | null;
  lieu: string | null;
  description: string;
  blessure: string | null;
  premiersSecours: string | null;
  suite: SuiteSst | null;
  transportPar: string | null;
  secouristeId: string | null;
  secouristeNom: string | null;
  temoin: string | null;
  arretTravail: boolean;
  casGraves: string[];
  accidentId: string | null;
}

const txt = (v: unknown, max = 4000): string | null => {
  const s = typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";
  return s ? s.slice(0, max) : null;
};
const vrai = (v: unknown) => v === true || v === "true" || v === "on" || v === "1" || v === 1;

/** Valide et nettoie des champs bruts. Le travailleur par défaut est l'utilisateur lui-même. */
export function normaliserEntree(brut: Record<string, unknown>, user: Pick<SessionUser, "id" | "name" | "email">): { ok: true; data: DonneesEntree } | { ok: false; error: string } {
  const type = txt(brut.type) as TypeSst | null;
  if (!type || !TYPES_SST.includes(type)) return { ok: false, error: "Choisis le type d'événement." };
  const date = txt(brut.date, 10) ?? jourQuebec(new Date());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: "Date invalide (AAAA-MM-JJ)." };
  if (date > jourQuebec(new Date())) return { ok: false, error: "La date ne peut pas être dans le futur." };
  const heure = txt(brut.heure, 5);
  if (heure && !/^\d{2}:\d{2}$/.test(heure)) return { ok: false, error: "Heure invalide (HH:MM)." };
  const description = txt(brut.description);
  if (!description) return { ok: false, error: "Décris ce qui s'est passé." };
  const suite = txt(brut.suite) as SuiteSst | null;
  if (suite && !SUITES_SST.includes(suite)) return { ok: false, error: "Suite invalide." };
  const autre = txt(brut.travailleurUserId, 64);
  const travailleurUserId = autre ?? (brut.pourAutre ? null : user.id);
  // Compte d'un autre membre sans nom : le nom est lu sur son compte (verifierLiens).
  const travailleurNom = txt(brut.travailleurNom, 200) ?? (travailleurUserId === user.id ? (user.name ?? user.email ?? null) : travailleurUserId ? "" : null);
  if (travailleurNom === null) return { ok: false, error: "Indique le nom du travailleur." };
  return {
    ok: true,
    data: {
      type,
      travailleurUserId,
      travailleurNom,
      poste: txt(brut.poste, 200),
      date,
      heure,
      projectId: txt(brut.projectId, 64),
      resourceId: txt(brut.resourceId, 64),
      lieu: txt(brut.lieu, 500),
      description,
      blessure: txt(brut.blessure),
      premiersSecours: txt(brut.premiersSecours),
      suite,
      transportPar: txt(brut.transportPar, 200),
      secouristeId: txt(brut.secouristeId, 64),
      secouristeNom: txt(brut.secouristeNom, 200),
      temoin: txt(brut.temoin, 500),
      arretTravail: vrai(brut.arretTravail),
      casGraves: casGravesValides(Array.isArray(brut.casGraves) ? brut.casGraves : typeof brut.casGraves === "string" ? [brut.casGraves] : []),
      accidentId: txt(brut.accidentId, 64),
    },
  };
}

/** Date stockée : midi, heure de Québec, du jour choisi (jamais décalée d'un jour par le fuseau). */
export function dateDuJour(jour: string): Date {
  const [a, m, j] = jour.split("-").map(Number);
  return instantQuebec(a, m, j, 12);
}

async function verifierLiens(d: DonneesEntree, user: SessionUser): Promise<void> {
  const { db } = await prismaOrg();
  if (d.travailleurUserId && d.travailleurUserId !== user.id) {
    const u = await utilisateurDeLOrganisation(d.travailleurUserId);
    if (!u) throw new RefusSst("Travailleur introuvable dans l'entreprise.");
    if (!d.travailleurNom) d.travailleurNom = u.name ?? u.email;
  }
  if (!d.travailleurNom) throw new RefusSst("Indique le nom du travailleur.");
  if (d.projectId && !(await db.project.findUnique({ where: { id: d.projectId }, select: { id: true } }))) throw new RefusSst("Projet introuvable.");
  if (d.accidentId && !(await db.vehicleAccident.findUnique({ where: { id: d.accidentId }, select: { id: true } }))) throw new RefusSst("Accident de véhicule introuvable.");
  if (d.resourceId && !(await db.resource.findUnique({ where: { id: d.resourceId }, select: { id: true } }))) throw new RefusSst("Employé introuvable.");
}

const champsEcrits = (d: DonneesEntree) => ({
  type: d.type,
  travailleurUserId: d.travailleurUserId,
  travailleurNom: d.travailleurNom,
  poste: d.poste,
  date: dateDuJour(d.date),
  heure: d.heure,
  projectId: d.projectId,
  resourceId: d.resourceId,
  lieu: d.lieu,
  description: d.description,
  blessure: d.blessure,
  premiersSecours: d.premiersSecours,
  suite: d.suite,
  transportPar: d.transportPar,
  secouristeId: d.secouristeId,
  secouristeNom: d.secouristeNom,
  temoin: d.temoin,
  arretTravail: d.arretTravail,
  casGraves: d.casGraves,
  accidentId: d.accidentId,
});

const auditUser = (u: SessionUser) => ({ id: u.id, name: u.name, email: u.email });

/** Inscrit une entrée (numéro séquentiel) puis avise les responsables (texte fixe). */
export async function creerEntree(user: SessionUser, d: DonneesEntree, opts: { alerteGraveDejaEnvoyee?: boolean } = {}): Promise<{ id: string; numero: number; grave: boolean }> {
  await verifierLiens(d, user);
  const { db, orgId } = await prismaOrg();
  let cree: RegistreSst | null = null;
  for (let essai = 0; essai < 5 && !cree; essai++) {
    try {
      cree = await db.$transaction(async (tx) => {
        const max = await tx.registreSst.aggregate({ _max: { numero: true } });
        return tx.registreSst.create({ data: { organizationId: orgId, numero: (max._max.numero ?? 0) + 1, creeParId: user.id, ...champsEcrits(d) } });
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") continue;
      throw e;
    }
  }
  if (!cree) throw new RefusSst("Numéro du registre occupé, réessaie.");
  // AuditEntity n'a pas de valeur propre au registre (pas de migration à cette étape) : ORGANISATION + résumé sans santé.
  await recordAudit({ entityType: "ORGANISATION", entityId: cree.id, action: "CREATE", user: auditUser(user), summary: `Registre SST : entrée n° ${cree.numero} inscrite` });
  const grave = estAccidentGrave(d.casGraves);
  await aviserResponsables(cree.id, false);
  if (grave && !opts.alerteGraveDejaEnvoyee) await aviserResponsables(cree.id, true);
  return { id: cree.id, numero: cree.numero, grave };
}

/** Lit une entrée en contrôlant l'accès (null si absente OU non permise : on ne dit pas qu'elle existe). */
export async function entreeLisible(user: SessionUser, id: string) {
  const { db } = await prismaOrg();
  const e = await db.registreSst.findUnique({ where: { id } });
  if (!e || !peutLire(user, e)) return null;
  return e;
}

/** Modifie une entrée NON signée (sinon refus : la correction passe par une note). */
export async function modifierEntree(user: SessionUser, id: string, d: DonneesEntree): Promise<void> {
  const e = await entreeLisible(user, id);
  if (!e) throw new RefusSst("Entrée introuvable.");
  if (!peutModifier(e)) throw new RefusSst("Entrée signée : elle ne se modifie plus. Ajoute une note de correction.");
  await verifierLiens(d, user);
  const { db } = await prismaOrg();
  // updateMany avec signedAt null : aucune course possible avec une signature simultanée.
  const r = await db.registreSst.updateMany({ where: { id, signedAt: null }, data: champsEcrits(d) });
  if (r.count === 0) throw new RefusSst("Entrée signée entre-temps : ajoute une note de correction.");
  await recordAudit({ entityType: "ORGANISATION", entityId: id, action: "UPDATE", user: auditUser(user), summary: `Registre SST : entrée n° ${e.numero} modifiée avant signature` });
  const devientGrave = estAccidentGrave(d.casGraves) && !estAccidentGrave(e.casGraves);
  if (devientGrave) await aviserResponsables(id, true);
}

const MAX_SIGNATURE = 400_000;

/** Signature du travailleur (nom écrit + image PNG). Fige l'entrée. */
export async function signerEntree(user: SessionUser, id: string, nom: string, image: string, ip: string | null): Promise<void> {
  const e = await entreeLisible(user, id);
  if (!e) throw new RefusSst("Entrée introuvable.");
  if (e.signedAt) throw new RefusSst("Entrée déjà signée.");
  const n = nom.trim().slice(0, 200);
  if (!n) throw new RefusSst("Écris ton nom pour signer.");
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(image) || image.length > MAX_SIGNATURE) throw new RefusSst("Signature invalide : signe dans le cadre.");
  const { db } = await prismaOrg();
  const r = await db.registreSst.updateMany({ where: { id, signedAt: null }, data: { signedName: n, signedAt: new Date(), signedIp: ip, signatureImage: image } });
  if (r.count === 0) throw new RefusSst("Entrée déjà signée.");
  await recordAudit({ entityType: "ORGANISATION", entityId: id, action: "UPDATE", user: auditUser(user), summary: `Registre SST : entrée n° ${e.numero} signée` });
}

/** Note de correction datée (seule façon de corriger une entrée signée). Jamais modifiée ni supprimée. */
export async function ajouterNote(user: SessionUser, id: string, texte: string): Promise<string> {
  const e = await entreeLisible(user, id);
  if (!e) throw new RefusSst("Entrée introuvable.");
  const t = texte.trim().slice(0, 4000);
  if (!t) throw new RefusSst("Écris la correction.");
  const { db, orgId } = await prismaOrg();
  const note = await db.registreSstNote.create({ data: { organizationId: orgId, registreId: id, texte: t, creeParId: user.id } });
  await recordAudit({ entityType: "ORGANISATION", entityId: id, action: "UPDATE", user: auditUser(user), summary: `Registre SST : note de correction ajoutée à l'entrée n° ${e.numero}` });
  return note.id;
}

/** Coche (date AAAA-MM-JJ) ou décoche (null) un point du suivi CNESST. Responsables seulement ; permis après signature (suivi administratif, pas le contenu de l'entrée). */
export async function cocherSuivi(user: SessionUser, id: string, cle: string, date: string | null): Promise<void> {
  if (!estResponsableSst(user.role)) throw new RefusSst("Réservé aux responsables.");
  const { db, orgId } = await prismaOrg();
  const reglages = await lireReglagesFlotte(orgId);
  if (!reglages.suiviCnesst.some((s) => s.cle === cle)) throw new RefusSst("Point de suivi inconnu (voir Réglages).");
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new RefusSst("Date invalide (AAAA-MM-JJ).");
  const e = await db.registreSst.findUnique({ where: { id }, select: { numero: true, suivi: true } });
  if (!e) throw new RefusSst("Entrée introuvable.");
  const suivi = lireSuivi(e.suivi);
  if (date) suivi[cle] = date;
  else delete suivi[cle];
  await db.registreSst.update({ where: { id }, data: { suivi } });
  await recordAudit({ entityType: "ORGANISATION", entityId: id, action: "UPDATE", user: auditUser(user), summary: `Registre SST : suivi CNESST de l'entrée n° ${e.numero} (${cle} ${date ? "coché" : "décoché"})` });
}

// ── Notifications (texte fixe, aucun détail) ─────────────────────────────────

/** Avise les responsables : texto / courriel d'alerte de l'organisation (texterAdmin), sans aucun détail de l'événement. */
export async function aviserResponsables(id: string | null, grave: boolean): Promise<void> {
  try {
    const { texterAdmin, lienCrm } = await import("@/lib/notify-admin");
    const lien = lienCrm(id ? `/sante-securite/registre/${id}` : "/sante-securite");
    await texterAdmin(messageNotificationSst(lien, { grave }), { equipe: true });
  } catch (e) {
    journal.error("[sst] notification aux responsables en échec", e);
  }
}

/** Alerte immédiate dès qu'une case d'accident grave est cochée sur le téléphone (avant même l'enregistrement). */
export async function alerterAccidentGrave(user: SessionUser, cas: readonly unknown[]): Promise<boolean> {
  if (!estAccidentGrave(cas)) return false;
  const { texterAdmin, lienCrm } = await import("@/lib/notify-admin");
  // Anti-répétition : une alerte par personne aux 10 minutes (cases cochées l'une après l'autre).
  await texterAdmin(messageNotificationSst(lienCrm("/sante-securite"), { grave: true }), { equipe: true, cle: `sst-grave:${user.id}`, delaiMs: 10 * 60_000 }).catch(ignorerErreur("sst.grave"));
  return true;
}
