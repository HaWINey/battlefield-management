"use server";

/**
 * L9-09 (vague 22) — Billets de transport et de pesée : saisir, modifier / confirmer / retirer, préremplir depuis un reçu
 * déjà lu par le Scanner (aucune nouvelle lecture IA), rattacher à une facture fournisseur et en détacher. Le
 * rattachement est un LIEN : aucune écriture comptable, aucun montant touché, rien n'est envoyé. Jamais d'infos du
 * client ici (aucun portail de camionneur). Pont MCP : lib/mcp/pont/modules/conditions_billets.ts.
 */
import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { action } from "@/server/action";
import { rolesPour } from "@/lib/securite/permissions";
import { exigerProjetVisible } from "@/lib/securite/acces-projet";
import { prismaOrg } from "@/lib/organisation/db";
import { premierIntrouvable } from "@/lib/organisation/exiger";
import { recordAudit } from "@/lib/audit";
import { proposerPourFacture } from "./billets-serveur";
import { billetDepuisLecture, ecartRapprochement, normaliserBillet, type BilletNormalise, type EntreeBillet, type LecturePourBillet, type SensBillet } from "./billets";

const ROLES = rolesPour("projets");
const versDate = (j: string) => new Date(`${j}T00:00:00.000Z`);
const versJour = (d: Date) => d.toISOString().slice(0, 10);

function donnees(b: BilletNormalise) {
  return { ...b, date: versDate(b.date) };
}

function rafraichir(projectId: string) {
  revalidatePath(`/projets/${projectId}`);
}

/** Fournisseur dans l'organisation ; pièce jointe = document de l'organisation (photo du projet ou reçu du Scanner). */
async function liensIntrouvables(b: BilletNormalise): Promise<string | null> {
  const { db } = await prismaOrg();
  return premierIntrouvable(db, [["vendor", b.vendorId, "Fournisseur"], ["document", b.documentId, "Pièce jointe"]]);
}

function baseDe(l: { date: Date; numero: string | null; vendorId: string | null; materiau: string | null; tonnes: Prisma.Decimal | null; m3: Prisma.Decimal | null; provenance: string | null; destination: string | null; sens: string; bordereauTraces: string | null; documentId: string | null; note: string | null }): BilletNormalise {
  return {
    date: versJour(l.date), numero: l.numero, vendorId: l.vendorId, materiau: l.materiau, tonnes: l.tonnes == null ? null : Number(l.tonnes),
    m3: l.m3 == null ? null : Number(l.m3), provenance: l.provenance, destination: l.destination, sens: l.sens as SensBillet,
    bordereauTraces: l.bordereauTraces, documentId: l.documentId, note: l.note,
  };
}

/** Billet saisi à la main : confirmé d'emblée (la personne qui le tape l'a lu). */
export const ajouterBillet = action({ nom: "projets.billetAjouter", roles: ROLES }, () => async (user, projectId: string, entree: EntreeBillet) => {
  await exigerProjetVisible(user, projectId);
  const n = normaliserBillet(entree ?? {});
  if (!n.ok) return { ok: false as const, error: n.error };
  const manque = await liensIntrouvables(n.b);
  if (manque) return { ok: false as const, error: manque };
  const { db, orgId } = await prismaOrg();
  const b = await db.billetTransport.create({ data: { organizationId: orgId, projectId, statut: "CONFIRME", saisiParId: user.id, ...donnees(n.b) }, select: { id: true } });
  rafraichir(projectId);
  return { ok: true as const, id: b.id };
});

/** Prérempli depuis un reçu du Scanner DÉJÀ LU (copie sans prix) : statut « À confirmer ». Le reçu reste dans la file. */
export const billetDepuisRecu = action({ nom: "projets.billetDepuisRecu", roles: ROLES }, () => async (user, projectId: string, recuScanId: string, sens: string = "ENTRANT") => {
  await exigerProjetVisible(user, projectId);
  const { db, orgId } = await prismaOrg();
  const recu = await db.recuScan.findFirst({ where: { id: String(recuScanId) }, select: { id: true, lecture: true, documentId: true, creeLe: true } });
  if (!recu) return { ok: false as const, error: "Reçu introuvable." };
  if (!recu.lecture) return { ok: false as const, error: "Ce reçu n'est pas encore lu par le Scanner." };
  const { entree, lecture } = billetDepuisLecture(recu.lecture as LecturePourBillet);
  const n = normaliserBillet({ date: versJour(recu.creeLe), ...entree, sens, documentId: recu.documentId });
  if (!n.ok) return { ok: false as const, error: n.error };
  const b = await db.billetTransport.create({
    data: { organizationId: orgId, projectId, statut: "A_CONFIRMER", recuScanId: recu.id, lecture: lecture as unknown as Prisma.InputJsonValue, saisiParId: user.id, ...donnees(n.b) },
    select: { id: true },
  });
  rafraichir(projectId);
  return { ok: true as const, id: b.id, prerempli: n.b };
});

/** Modifie (champs donnés ; null efface), `confirmer: true` = billet vérifié, `retirer: true` = supprimé. Un billet
 *  rattaché à une facture se détache d'abord (projets.billetDetacher). */
export const modifierBillet = action({ nom: "projets.billetModifier", roles: ROLES }, () => async (user, billetId: string, entree: EntreeBillet & { confirmer?: boolean; retirer?: boolean }) => {
  const { db } = await prismaOrg();
  const l = await db.billetTransport.findFirst({ where: { id: String(billetId) } });
  if (!l) return { ok: false as const, error: "Billet introuvable." };
  await exigerProjetVisible(user, l.projectId);
  if (l.billId) return { ok: false as const, error: "Billet rattaché à une facture : détache-le d'abord." };
  if (entree?.retirer === true) {
    await db.billetTransport.delete({ where: { id: l.id } });
    await recordAudit({ entityType: "PROJECT", entityId: l.projectId, action: "UPDATE", user, summary: `Billet de transport retiré${l.numero ? ` (n° ${l.numero})` : ""}` });
    rafraichir(l.projectId);
    return { ok: true as const };
  }
  const champs: EntreeBillet & { confirmer?: boolean; retirer?: boolean } = { ...(entree ?? {}) };
  const confirmer = champs.confirmer === true;
  delete champs.confirmer;
  delete champs.retirer;
  const n = normaliserBillet(champs, baseDe(l));
  if (!n.ok) return { ok: false as const, error: n.error };
  const manque = await liensIntrouvables(n.b);
  if (manque) return { ok: false as const, error: manque };
  await db.billetTransport.update({ where: { id: l.id }, data: { ...donnees(n.b), ...(confirmer ? { statut: "CONFIRME" } : {}) } });
  rafraichir(l.projectId);
  return { ok: true as const };
});

/** Rattache des billets (même fournisseur que la facture, non rattachés) à une facture fournisseur : LIEN seulement. */
export const rapprocherBillets = action({ nom: "projets.billetsRapprocher", roles: ["ADMIN", "OFFICE"] }, () => async (user, billId: string, billetIds: string[]) => {
  const { db } = await prismaOrg();
  const bill = await db.bill.findFirst({ where: { id: String(billId) }, select: { id: true, numero: true, vendorId: true, date: true, lignes: { select: { description: true, quantite: true } } } });
  if (!bill) return { ok: false as const, error: "Facture fournisseur introuvable." };
  const ids = [...new Set((Array.isArray(billetIds) ? billetIds : []).map(String))];
  if (!ids.length) return { ok: false as const, error: "Choisis au moins un billet." };
  const billets = await db.billetTransport.findMany({ where: { id: { in: ids } } });
  if (billets.length !== ids.length) return { ok: false as const, error: "Billet introuvable." };
  const autre = billets.find((b) => b.vendorId !== bill.vendorId);
  if (autre) return { ok: false as const, error: "Un billet n'est pas du fournisseur de la facture." };
  if (billets.some((b) => b.billId)) return { ok: false as const, error: "Un billet est déjà rattaché à une facture." };
  for (const b of billets) await exigerProjetVisible(user, b.projectId);
  await db.billetTransport.updateMany({ where: { id: { in: ids }, billId: null }, data: { billId: bill.id, statut: "RAPPROCHE" } });
  const tous = await db.billetTransport.findMany({ where: { billId: bill.id }, select: { id: true, date: true, tonnes: true, vendorId: true, billId: true, statut: true, sens: true, materiau: true, m3: true } });
  const ecart = ecartRapprochement(
    { vendorId: bill.vendorId, date: versJour(bill.date), lignes: bill.lignes.map((x) => ({ description: x.description, quantite: Number(x.quantite) })) },
    tous.map((b) => ({ id: b.id, date: versJour(b.date), vendorId: b.vendorId, materiau: b.materiau, tonnes: b.tonnes == null ? null : Number(b.tonnes), m3: b.m3 == null ? null : Number(b.m3), sens: b.sens as SensBillet, statut: "RAPPROCHE" as const, billId: b.billId })),
  );
  for (const p of new Set(billets.map((b) => b.projectId))) {
    await recordAudit({ entityType: "PROJECT", entityId: p, action: "UPDATE", user, summary: `Billets de transport rattachés à la facture ${bill.numero}` });
    rafraichir(p);
  }
  return { ok: true as const, rattaches: ids.length, ecart };
});

/** Détache un billet de sa facture (il redevient « Confirmé »). Aucune écriture comptable. */
export const detacherBillet = action({ nom: "projets.billetDetacher", roles: ["ADMIN", "OFFICE"] }, () => async (user, billetId: string) => {
  const { db } = await prismaOrg();
  const l = await db.billetTransport.findFirst({ where: { id: String(billetId) }, select: { id: true, projectId: true, billId: true } });
  if (!l) return { ok: false as const, error: "Billet introuvable." };
  await exigerProjetVisible(user, l.projectId);
  if (!l.billId) return { ok: true as const };
  await db.billetTransport.update({ where: { id: l.id }, data: { billId: null, statut: "CONFIRME" } });
  await recordAudit({ entityType: "PROJECT", entityId: l.projectId, action: "UPDATE", user, summary: "Billet de transport détaché de sa facture" });
  rafraichir(l.projectId);
  return { ok: true as const };
});

/** Proposition de rapprochement pour une facture fournisseur (lecture : rien n'est écrit). */
export const propositionBillets = action({ nom: "projets.billetsProposition", roles: ["ADMIN", "OFFICE"] }, () => async (_user, billId: string) => {
  const p = await proposerPourFacture(String(billId));
  return p ? { ok: true as const, proposition: p } : { ok: false as const, error: "Facture fournisseur introuvable." };
});
