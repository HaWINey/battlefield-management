import type { NiveauAnnonce, StatutOrganisation } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { viderCacheAppartenance } from "@/lib/organisation/session";
import { retirerAppartenance } from "@/lib/organisation/membres";
import { creerOrganisation, CreationOrganisationRefusee } from "@/lib/organisation/creation";
import { envoyerAvis, envoyerInvitation } from "@/lib/organisation/invitation";
import { formatDateTime } from "@/lib/utils";
import { journaliserPlateforme } from "./journal";

/**
 * Opérations de la console sur une entreprise (module 13 §3, T13.10). Chacune : contrôle (jamais sur un compte de la
 * plateforme ni sur soi-même), PlatformAccessLog (immuable) et, quand elle touche les comptes de l'entreprise, son
 * journal (AuditLog, visible par elle).
 */

type Admin = { id: string; name?: string | null; email?: string | null };

export class OperationRefusee extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OperationRefusee";
  }
}

const STATUTS: StatutOrganisation[] = ["ESSAI", "ACTIVE", "SUSPENDUE", "FERMEE"];

export async function modifierGeneral(admin: Admin, organizationId: string, d: { statut: unknown; finEssaiLe: unknown; notesInternes: unknown }) {
  const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { id: true, estOperateur: true, statut: true, finEssaiLe: true, notesInternes: true } });
  if (!org) throw new OperationRefusee("Entreprise introuvable.");
  const statut = STATUTS.includes(d.statut as StatutOrganisation) ? (d.statut as StatutOrganisation) : org.statut;
  if (org.estOperateur && statut !== "ACTIVE") throw new OperationRefusee("L'organisation opératrice reste ACTIVE.");
  // Module 13 R15/R17 : suspendre, fermer et réactiver passent par l'onglet « Cycle de vie » (effets, journal, export).
  const bloque = (s: StatutOrganisation) => s === "SUSPENDUE" || s === "FERMEE";
  if (statut !== org.statut && (bloque(statut) || bloque(org.statut))) throw new OperationRefusee("Suspendre, fermer ou réactiver : onglet « Cycle de vie ».");
  let finEssaiLe: Date | null = null;
  if (typeof d.finEssaiLe === "string" && d.finEssaiLe) {
    const f = new Date(`${d.finEssaiLe}T23:59:59-05:00`);
    if (Number.isNaN(f.getTime())) throw new OperationRefusee("Date de fin d'essai invalide.");
    finEssaiLe = f;
  }
  const notesInternes = typeof d.notesInternes === "string" ? d.notesInternes.trim().slice(0, 5000) || null : null;
  const changements: string[] = [];
  if (statut !== org.statut) changements.push(`statut ${org.statut} → ${statut}`);
  if ((finEssaiLe?.getTime() ?? null) !== (org.finEssaiLe?.getTime() ?? null)) changements.push(`fin d'essai ${org.finEssaiLe ? formatDateTime(org.finEssaiLe) : "—"} → ${finEssaiLe ? formatDateTime(finEssaiLe) : "—"}`);
  if (notesInternes !== org.notesInternes) changements.push("notes internes");
  if (!changements.length) return;
  await prisma.organization.update({ where: { id: org.id }, data: { statut, finEssaiLe, notesInternes } });
  await journaliserPlateforme({ admin, orgCibleId: org.id, ressource: "organisation", ressourceId: org.id, action: "MODIFICATION", details: changements.join(" ; ") });
}

/** Membre (non plateforme, pas soi-même) de l'entreprise, sinon refus. */
async function membreCible(admin: Admin, organizationId: string, userId: string) {
  if (userId === admin.id) throw new OperationRefusee("Pas sur votre propre compte.");
  const m = await prisma.membership.findUnique({
    where: { userId_organizationId: { userId, organizationId } },
    select: { actif: true, role: true, user: { select: { id: true, name: true, platformRole: true } } },
  });
  if (!m) throw new OperationRefusee("Cet utilisateur n'est pas membre de cette entreprise.");
  if (m.user.platformRole) throw new OperationRefusee("Compte de la plateforme : non modifiable ici.");
  return m;
}

async function journalEntreprise(organizationId: string, admin: Admin, userId: string, resume: string) {
  await prismaPourOrg(prisma, organizationId).auditLog.create({
    data: { organizationId, entityType: "USER", entityId: userId, action: "UPDATE", userId: admin.id, userName: `${admin.name ?? admin.email ?? "—"} (plateforme Battlefield)`, summary: resume },
  });
}

/** Réinitialise la 2FA : l'utilisateur la refera à sa prochaine connexion (obligatoire pour ADMIN / COMPTABLE). */
export async function reinitialiser2fa(admin: Admin, organizationId: string, userId: string) {
  const m = await membreCible(admin, organizationId, userId);
  await prisma.userTwoFactor.deleteMany({ where: { userId } });
  await journaliserPlateforme({ admin, orgCibleId: organizationId, ressource: "utilisateur", ressourceId: userId, action: "MODIFICATION", details: `2FA réinitialisée : ${m.user.name}` });
  await journalEntreprise(organizationId, admin, userId, `2FA de ${m.user.name} réinitialisée par la plateforme`);
}

/** Désactive (ou réactive) le Membership de l'utilisateur dans cette entreprise (le compte reste intact ailleurs). */
export async function definirMembreActif(admin: Admin, organizationId: string, userId: string, actif: boolean) {
  const m = await membreCible(admin, organizationId, userId);
  if (m.actif === actif) return;
  if (actif) await placeUtilisateurOuRefus(organizationId);
  if (actif) await prisma.membership.update({ where: { userId_organizationId: { userId, organizationId } }, data: { actif } });
  else await retirerAppartenance(userId, organizationId); // annule aussi un lien d'invitation encore ouvert (audit C1)
  viderCacheAppartenance(userId);
  const verbe = actif ? "réactivé" : "désactivé";
  await journaliserPlateforme({ admin, orgCibleId: organizationId, ressource: "utilisateur", ressourceId: userId, action: "MODIFICATION", details: `Accès ${verbe} : ${m.user.name}` });
  await journalEntreprise(organizationId, admin, userId, `Accès de ${m.user.name} ${verbe} par la plateforme`);
}

/** Quota « utilisateurs » de l'entreprise (module 13 §5) : la console le respecte aussi (relever la limite d'abord). */
export async function placeUtilisateurOuRefus(organizationId: string): Promise<void> {
  const { verifierPlaceUtilisateur } = await import("@/lib/acces/quotas");
  const { estQuotaDepasse } = await import("@/lib/acces/erreurs");
  await verifierPlaceUtilisateur(organizationId).catch((e) => {
    if (estQuotaDepasse(e)) throw new OperationRefusee(`${e.message} Relevez la limite (Quotas) avant de réactiver.`);
    throw e;
  });
}

// ── Inscriptions bêta ────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Approuver une inscription (WaitlistEntry) : crée l'organisation (creerOrganisation, statut ESSAI) et invite le
 * propriétaire (compte existant → Membership ADMIN + avis ; sinon nouveau compte + invitation 72 h), comme
 * /admin/organisations.
 */
export async function approuverInscription(admin: Admin, entreeId: string, d: { nom: unknown; nomProprietaire: unknown }) {
  const e = await prisma.waitlistEntry.findUnique({ where: { id: entreeId } });
  if (!e) throw new OperationRefusee("Inscription introuvable.");
  if (e.approuveeLe || e.refuseeLe) throw new OperationRefusee("Inscription déjà traitée.");
  const nom = typeof d.nom === "string" ? d.nom.trim().slice(0, 200) : "";
  if (nom.length < 2) throw new OperationRefusee("Nom de l'entreprise requis.");
  const nomProprietaire = typeof d.nomProprietaire === "string" ? d.nomProprietaire.trim().slice(0, 200) : "";
  const courriel = e.email.trim().toLowerCase();
  const existant = await prisma.user.findUnique({ where: { email: courriel }, select: { id: true, name: true, email: true } });
  // Réservation (une seule approbation, même en double clic).
  const n = await prisma.waitlistEntry.updateMany({ where: { id: e.id, approuveeLe: null, refuseeLe: null }, data: { approuveeLe: new Date() } });
  if (n.count !== 1) throw new OperationRefusee("Inscription déjà traitée.");
  try {
    const r = await creerOrganisation({
      nom,
      proprietaireId: existant?.id,
      nouveauProprietaire: existant ? undefined : { courriel, nom: nomProprietaire },
      par: admin,
    });
    await prisma.organization.update({ where: { id: r.organizationId }, data: { statut: "ESSAI" } });
    await prisma.waitlistEntry.update({ where: { id: e.id }, data: { orgCreeeId: r.organizationId } });
    let envoye: boolean | null = null;
    if (r.invitation) {
      const u = await prisma.user.findUniqueOrThrow({ where: { id: r.invitation.userId }, select: { name: true, email: true } });
      envoye = await envoyerInvitation({ organizationId: r.organizationId, organisation: nom, nom: u.name, courriel: u.email, jeton: r.invitation.jeton }, admin);
    } else if (existant) {
      envoye = await envoyerAvis({ organizationId: r.organizationId, organisation: nom, nom: existant.name, courriel: existant.email }, admin);
    }
    await journaliserPlateforme({ admin, orgCibleId: r.organizationId, ressource: "inscription", ressourceId: e.id, action: "MODIFICATION", details: `Inscription approuvée : ${nom} (${existant ? "compte existant" : "nouveau compte invité"}${envoye === false ? ", courriel NON envoyé" : ""})` });
    return { organizationId: r.organizationId, envoye };
  } catch (err) {
    await prisma.waitlistEntry.update({ where: { id: e.id }, data: { approuveeLe: null } });
    if (err instanceof CreationOrganisationRefusee) throw new OperationRefusee(err.message);
    throw err;
  }
}

export async function refuserInscription(admin: Admin, entreeId: string) {
  const n = await prisma.waitlistEntry.updateMany({ where: { id: entreeId, approuveeLe: null, refuseeLe: null }, data: { refuseeLe: new Date() } });
  if (n.count !== 1) throw new OperationRefusee("Inscription introuvable ou déjà traitée.");
  await journaliserPlateforme({ admin, ressource: "inscription", ressourceId: entreeId, action: "MODIFICATION", details: "Inscription refusée" });
}

// ── Annonces ─────────────────────────────────────────────────────────────────────────────────────────────────────

export async function creerAnnonce(admin: Admin, d: { message: unknown; niveau: unknown; orgCibleId: unknown; finLe: unknown }) {
  const message = typeof d.message === "string" ? d.message.trim().slice(0, 500) : "";
  if (message.length < 3) throw new OperationRefusee("Message requis.");
  const niveau: NiveauAnnonce = d.niveau === "ATTENTION" ? "ATTENTION" : "INFO";
  let orgCibleId: string | null = null;
  if (typeof d.orgCibleId === "string" && d.orgCibleId) {
    const o = await prisma.organization.findUnique({ where: { id: d.orgCibleId }, select: { id: true } });
    if (!o) throw new OperationRefusee("Entreprise introuvable.");
    orgCibleId = o.id;
  }
  let finLe: Date | null = null;
  if (typeof d.finLe === "string" && d.finLe) {
    finLe = new Date(`${d.finLe}T23:59:59-05:00`);
    if (Number.isNaN(finLe.getTime())) throw new OperationRefusee("Date de fin invalide.");
  }
  const a = await prisma.annonce.create({ data: { message, niveau, orgCibleId, finLe, creeParId: admin.id }, select: { id: true } });
  await journaliserPlateforme({ admin, orgCibleId, ressource: "annonce", ressourceId: a.id, action: "MODIFICATION", details: `Annonce publiée (${orgCibleId ? "une entreprise" : "toutes les entreprises"}) : ${message.slice(0, 200)}` });
  return a.id;
}

export async function retirerAnnonce(admin: Admin, id: string) {
  const n = await prisma.annonce.updateMany({ where: { id, active: true }, data: { active: false } });
  if (n.count) await journaliserPlateforme({ admin, ressource: "annonce", ressourceId: id, action: "MODIFICATION", details: "Annonce retirée" });
}
