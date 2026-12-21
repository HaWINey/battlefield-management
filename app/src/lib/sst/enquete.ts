/**
 * Enquête interne après un événement de santé-sécurité ou un accident de véhicule (étape d) — RESPONSABLES seulement.
 * Faits, causes (tâche / outil / matériel), causes (lieu / organisation / formation), correctifs ; chaque correctif crée
 * (ou met à jour) un Todo assigné à son responsable avec son échéance (origine « SST », sourceRef
 * `sst-correctif:<enqueteId>:<id>`). Aucune suppression : un correctif retiré de la liste est gardé.
 * Après la signature de l'enquêteur : faits et causes figés ; les correctifs peuvent encore être cochés faits ou ajoutés.
 */
import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { utilisateurDeLOrganisation } from "@/lib/organisation/membres";
import { recordAudit } from "@/lib/audit";
import { instantQuebec } from "@/lib/fuseau-quebec";
import type { SessionUser } from "@/lib/session";
import { estResponsableSst, lireCorrectifs, sourceRefCorrectif, type Correctif } from "./regles";
import { RefusSst } from "./registre";

const exigerResponsable = (user: SessionUser) => {
  if (!estResponsableSst(user.role)) throw new RefusSst("Réservé aux responsables.");
};
const auditUser = (u: SessionUser) => ({ id: u.id, name: u.name, email: u.email });
const txt = (v: unknown, max = 8000) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const jourOk = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

/** Ouvre une enquête liée à une entrée du registre OU à un accident de véhicule. */
export async function creerEnquete(user: SessionUser, cible: { registreId?: string | null; accidentId?: string | null }): Promise<string> {
  exigerResponsable(user);
  const { db, orgId } = await prismaOrg();
  const registreId = txt(cible.registreId, 64);
  const accidentId = txt(cible.accidentId, 64);
  if (!registreId && !accidentId) throw new RefusSst("Indique l'entrée du registre ou l'accident de véhicule.");
  if (registreId && !(await db.registreSst.findUnique({ where: { id: registreId }, select: { id: true } }))) throw new RefusSst("Entrée du registre introuvable.");
  if (accidentId && !(await db.vehicleAccident.findUnique({ where: { id: accidentId }, select: { id: true } }))) throw new RefusSst("Accident de véhicule introuvable.");
  const q = await db.enqueteSst.create({ data: { organizationId: orgId, registreId, accidentId, enqueteParId: user.id, correctifs: [] } });
  await recordAudit({ entityType: "ORGANISATION", entityId: q.id, action: "CREATE", user: auditUser(user), summary: "Enquête SST ouverte" });
  return q.id;
}

export interface ModifEnquete {
  faits?: string | null;
  causesTache?: string | null;
  causesOrganisation?: string | null;
  /** Liste des correctifs ; `id` absent = nouveau correctif. */
  correctifs?: { id?: string | null; description?: string | null; responsableId?: string | null; echeance?: string | null; faitLe?: string | null }[];
}

/** Échéance d'un Todo : 17 h, heure de Québec, du jour choisi. */
const echeanceTodo = (jour: string) => {
  const [a, m, j] = jour.split("-").map(Number);
  return instantQuebec(a, m, j, 17);
};

export async function modifierEnquete(user: SessionUser, id: string, m: ModifEnquete): Promise<void> {
  exigerResponsable(user);
  const { db, orgId } = await prismaOrg();
  const q = await db.enqueteSst.findUnique({ where: { id } });
  if (!q) throw new RefusSst("Enquête introuvable.");
  const signee = !!q.signedAt;
  const data: Prisma.EnqueteSstUpdateInput = {};
  if (!signee) {
    if (m.faits !== undefined) data.faits = txt(m.faits);
    if (m.causesTache !== undefined) data.causesTache = txt(m.causesTache);
    if (m.causesOrganisation !== undefined) data.causesOrganisation = txt(m.causesOrganisation);
  } else if (m.faits !== undefined || m.causesTache !== undefined || m.causesOrganisation !== undefined) {
    throw new RefusSst("Enquête signée : faits et causes ne se modifient plus. Seuls les correctifs peuvent être ajoutés ou cochés.");
  }

  if (m.correctifs) {
    const actuels = lireCorrectifs(q.correctifs);
    const parId = new Map(actuels.map((c) => [c.id, c]));
    const resultat: Correctif[] = [...actuels];
    for (const brut of m.correctifs) {
      const existant = brut.id ? parId.get(brut.id) : undefined;
      const responsableId = txt(brut.responsableId, 64);
      if (responsableId && !(await utilisateurDeLOrganisation(responsableId))) throw new RefusSst("Responsable du correctif : utilisateur introuvable dans l'entreprise.");
      const echeance = jourOk(brut.echeance);
      const faitLe = jourOk(brut.faitLe);
      if (existant) {
        const i = resultat.findIndex((c) => c.id === existant.id);
        resultat[i] = signee
          ? { ...existant, faitLe: brut.faitLe === undefined ? existant.faitLe : faitLe }
          : {
              ...existant,
              description: txt(brut.description, 1000) ?? existant.description,
              responsableId: brut.responsableId === undefined ? existant.responsableId : responsableId,
              echeance: brut.echeance === undefined ? existant.echeance : echeance,
              faitLe: brut.faitLe === undefined ? existant.faitLe : faitLe,
            };
      } else {
        const description = txt(brut.description, 1000);
        if (!description) continue; // ligne vide du formulaire
        resultat.push({ id: randomUUID(), description, responsableId, echeance, faitLe, todoId: null });
      }
    }
    // Un Todo par correctif (créé ou mis à jour), assigné à son responsable.
    for (const c of resultat) {
      const ref = sourceRefCorrectif(id, c.id);
      const champs = {
        titre: `Correctif santé-sécurité : ${c.description}`.slice(0, 250),
        description: "Correctif d'une enquête de santé-sécurité. Détails dans Battlefield, Santé-sécurité, Enquêtes.",
        echeance: c.echeance ? echeanceTodo(c.echeance) : null,
        statut: (c.faitLe ? "FAIT" : "A_FAIRE") as "FAIT" | "A_FAIRE",
        assignedToId: c.responsableId,
      };
      const todo = c.todoId ? await db.todo.findUnique({ where: { id: c.todoId }, select: { id: true, assignedToId: true } }) : await db.todo.findFirst({ where: { sourceRef: ref }, select: { id: true, assignedToId: true } });
      if (todo) {
        await db.todo.update({ where: { id: todo.id }, data: champs });
        if (c.responsableId && todo.assignedToId !== c.responsableId) {
          await db.todoAssignation.deleteMany({ where: { todoId: todo.id } });
          await db.todoAssignation.create({ data: { organizationId: orgId, todoId: todo.id, userId: c.responsableId } });
        }
        c.todoId = todo.id;
      } else {
        const cree = await db.todo.create({
          data: {
            organizationId: orgId,
            ...champs,
            priorite: "HAUTE",
            origine: "SST",
            sourceRef: ref,
            createdById: user.id,
            ...(c.responsableId ? { assignations: { create: [{ organizationId: orgId, userId: c.responsableId }] } } : {}),
          },
        });
        c.todoId = cree.id;
      }
    }
    data.correctifs = resultat as unknown as Prisma.InputJsonValue;
  }

  await db.enqueteSst.update({ where: { id }, data });
  await recordAudit({ entityType: "ORGANISATION", entityId: id, action: "UPDATE", user: auditUser(user), summary: "Enquête SST mise à jour" });
}

/** Signature de l'enquêteur : fige faits et causes. */
export async function signerEnquete(user: SessionUser, id: string, nom: string, image: string): Promise<void> {
  exigerResponsable(user);
  const n = nom.trim().slice(0, 200);
  if (!n) throw new RefusSst("Écris ton nom pour signer.");
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(image) || image.length > 400_000) throw new RefusSst("Signature invalide : signe dans le cadre.");
  const { db } = await prismaOrg();
  const r = await db.enqueteSst.updateMany({ where: { id, signedAt: null }, data: { signedName: n, signedAt: new Date(), signatureImage: image, enqueteParId: user.id } });
  if (r.count === 0) throw new RefusSst("Enquête introuvable ou déjà signée.");
  await recordAudit({ entityType: "ORGANISATION", entityId: id, action: "UPDATE", user: auditUser(user), summary: "Enquête SST signée" });
}

/** Lecture d'une enquête (responsables). */
export async function lireEnquete(user: SessionUser, id: string) {
  exigerResponsable(user);
  const { db } = await prismaOrg();
  const q = await db.enqueteSst.findUnique({ where: { id }, include: { registre: { select: { id: true, numero: true, type: true, date: true, travailleurNom: true } } } });
  if (!q) return null;
  return { ...q, correctifs: lireCorrectifs(q.correctifs) };
}

export async function listerEnquetes(user: SessionUser) {
  exigerResponsable(user);
  const { db } = await prismaOrg();
  const qs = await db.enqueteSst.findMany({
    orderBy: { createdAt: "desc" },
    take: 300,
    include: { registre: { select: { id: true, numero: true, type: true, date: true } } },
  });
  return qs.map((q) => ({ ...q, correctifs: lireCorrectifs(q.correctifs) }));
}
