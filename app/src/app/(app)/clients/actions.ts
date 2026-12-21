"use server";

import { action } from "@/server/action";
import { z } from "zod";
import { courrielFacultatif } from "@/lib/validation-champs";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { premierIntrouvable } from "@/lib/organisation/exiger";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { requireRole } from "@/lib/session";
import { parseContacts, syncContacts } from "@/lib/contacts";
import { recordAudit, computeDiff } from "@/lib/audit";
import { ETAPES_RETOUR_CLIENT } from "@/lib/clients/nouveau-projet";
import { clientTypeLabel } from "@/lib/labels";
import { effacerFichiersOrphelins } from "@/lib/fichiers/effacement";
import { planifierRappelsClient } from "@/lib/jobs/rappels-rdv";
import { membreActif, noterReglage as noter, fixerSuiviTache, suiviSuitResponsable, formatJourQuebec } from "@/lib/reglages-rapides";

export interface ActionResult {
  ok: boolean;
  error?: string;
  id?: string;
}

const clientSchema = z.object({
  name: z.string().trim().min(1, "Le nom est requis"),
  type: z.enum(["RESIDENTIEL", "COMMERCIAL", "INSTITUTIONNEL"]),
  email: courrielFacultatif("Courriel invalide"),
  phone: z.string().trim().optional(),
  address: z.string().trim().optional(),
  city: z.string().trim().optional(),
  postalCode: z.string().trim().optional(),
  notes: z.string().trim().optional(),
});

function parseClient(formData: FormData) {
  return clientSchema.safeParse({
    name: formData.get("name"),
    type: formData.get("type") ?? "RESIDENTIEL",
    email: formData.get("email") ?? "",
    phone: formData.get("phone") ?? "",
    address: formData.get("address") ?? "",
    city: formData.get("city") ?? "",
    postalCode: formData.get("postalCode") ?? "",
    notes: formData.get("notes") ?? "",
  });
}

function emptyToNull(v: string | undefined): string | null {
  return v && v.length > 0 ? v : null;
}

const CLIENT_FIELDS = [
  { key: "name", label: "Nom" },
  { key: "type", label: "Type", format: (v: unknown) => clientTypeLabel[v as keyof typeof clientTypeLabel] ?? "—" },
  { key: "email", label: "Courriel" },
  { key: "phone", label: "Téléphone" },
  { key: "address", label: "Adresse" },
  { key: "city", label: "Ville" },
  { key: "postalCode", label: "Code postal" },
  { key: "notes", label: "Notes" },
];

export const createClient = action({ nom: "clients.createClient", roles: ["ADMIN", "OFFICE"] }, () => async (user, formData: FormData): Promise<ActionResult> => {
  const parsed = parseClient(formData);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Données invalides" };
  }
  const d = parsed.data;
  const client = await (await prismaOrg()).db.client.create({
    data: {
      organizationId: await getOrgId(),
      name: d.name,
      type: d.type,
      email: emptyToNull(d.email),
      phone: emptyToNull(d.phone),
      address: emptyToNull(d.address),
      city: emptyToNull(d.city),
      postalCode: emptyToNull(d.postalCode),
      notes: emptyToNull(d.notes),
    },
  });
  await syncContacts({ clientId: client.id }, parseContacts(formData));
  await recordAudit({
    entityType: "CLIENT",
    entityId: client.id,
    action: "CREATE",
    user,
    summary: `Client « ${client.name} » créé`,
  });
  revalidatePath("/clients");
  return { ok: true, id: client.id };
});

export const updateClient = action({ nom: "clients.updateClient", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, formData: FormData): Promise<ActionResult> => {
  const parsed = parseClient(formData);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Données invalides" };
  }
  const d = parsed.data;
  const before = await (await prismaOrg()).db.client.findUnique({ where: { id } });
  const client = await (await prismaOrg()).db.client.update({
    where: { id },
    data: {
      name: d.name,
      type: d.type,
      email: emptyToNull(d.email),
      phone: emptyToNull(d.phone),
      address: emptyToNull(d.address),
      city: emptyToNull(d.city),
      postalCode: emptyToNull(d.postalCode),
      notes: emptyToNull(d.notes),
    },
  });
  await syncContacts({ clientId: id }, parseContacts(formData));
  const diff = computeDiff(before ?? {}, client, CLIENT_FIELDS);
  await recordAudit({
    entityType: "CLIENT",
    entityId: id,
    action: "UPDATE",
    user,
    summary: diff.summary || "Contacts/coordonnées mis à jour",
    changes: diff.changes,
  });
  revalidatePath("/clients");
  revalidatePath(`/clients/${id}`);
  return { ok: true, id };
});

interface ApercuSuppressionClient {
  nom: string;
  /** Raison qui empêche la suppression (factures : la base refuse), sinon null. */
  bloquant: string | null;
  /** Ce qui sera supprimé avec le client (cascade), seulement les lignes non nulles. */
  supprimes: { libelle: string; n: number }[];
  /** Ce qui sera conservé mais détaché (leads : lien retiré). */
  detaches: { libelle: string; n: number }[];
}

/**
 * Ce que la suppression d'un client emporte RÉELLEMENT, d'après les clés
 * étrangères du schéma : client → projets, devis, documents, activités,
 * contacts, tâches, fiches de mesures (Cascade) ; projet → documents, tâches
 * planifiées, rapports journaliers, avenants, bons de commande… (Cascade) ;
 * leads → détachés (SetNull) ; factures → BLOQUENT (Restrict).
 */
export async function apercuSuppressionClient(id: string): Promise<ApercuSuppressionClient | null> {
  const { db } = await prismaOrg();
  await requireRole("ADMIN", "OFFICE");
  const client = await (await prismaOrg()).db.client.findUnique({ where: { id }, select: { name: true } });
  if (!client) return null;
  const pids = (await (await prismaOrg()).db.project.findMany({ where: { clientId: id }, select: { id: true } })).map((p) => p.id);
  const parProjet = { projectId: { in: pids } };
  const [factures, devis, documents, activites, contacts, taches, fiches, planif, rappels, journaux, avenants, bons, deficiences, leads] = await Promise.all([
    prismaPourOrg(prisma, await getOrgId()).invoice.count({ where: { clientId: id } }),
    (await prismaOrg()).db.quote.count({ where: { clientId: id } }),
    (await prismaOrg()).db.document.count({ where: { OR: [{ clientId: id }, parProjet] } }),
    (await prismaOrg()).db.activity.count({ where: { OR: [{ clientId: id }, parProjet] } }),
    (await prismaOrg()).db.contact.count({ where: { clientId: id } }),
    (await prismaOrg()).db.todo.count({ where: { OR: [{ clientId: id }, parProjet] } }),
    (await prismaOrg()).db.fichePiece.count({ where: { clientId: id } }),
    (await prismaOrg()).db.scheduleTask.count({ where: parProjet }),
    (await prismaOrg()).db.reminder.count({ where: parProjet }),
    (await prismaOrg()).db.dailyLog.count({ where: parProjet }),
    (await prismaOrg()).db.changeOrder.count({ where: parProjet }),
    db.purchaseOrder.count({ where: parProjet }),
    (await prismaOrg()).db.punchListItem.count({ where: parProjet }),
    (await prismaOrg()).db.lead.count({ where: { clientId: id } }),
  ]);
  const lignes = [
    { libelle: "projets", n: pids.length },
    { libelle: "devis", n: devis },
    { libelle: "documents et photos", n: documents },
    { libelle: "fiches de mesures", n: fiches },
    { libelle: "tâches planifiées (Gantt)", n: planif },
    { libelle: "rapports journaliers", n: journaux },
    { libelle: "avenants", n: avenants },
    { libelle: "bons de commande", n: bons },
    { libelle: "déficiences (liste de fin de travaux)", n: deficiences },
    { libelle: "tâches à faire", n: taches },
    { libelle: "rappels", n: rappels },
    { libelle: "activités", n: activites },
    { libelle: "contacts", n: contacts },
  ];
  return {
    nom: client.name,
    bloquant: factures > 0
      ? `Ce client a ${factures} facture${factures > 1 ? "s" : ""} : la comptabilité interdit de le supprimer (les factures doivent être conservées). Annulez ou réattribuez les factures d'abord.`
      : null,
    supprimes: lignes.filter((l) => l.n > 0),
    detaches: leads > 0 ? [{ libelle: "leads (conservés, lien vers le client retiré)", n: leads }] : [],
  };
}

export const deleteClient = action({ nom: "clients.deleteClient", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string): Promise<ActionResult> => {
  const before = await (await prismaOrg()).db.client.findUnique({ where: { id } });
  if (!before) return { ok: false, error: "Client introuvable." };
  // Les factures bloquent la suppression (Restrict) : message clair plutôt qu'une erreur de base.
  const factures = await prismaPourOrg(prisma, await getOrgId()).invoice.count({ where: { clientId: id } });
  if (factures > 0) return { ok: false, error: `Suppression impossible : ce client a ${factures} facture${factures > 1 ? "s" : ""}.` };
  // Fichiers que la cascade va emporter (documents du client et de ses projets, PDF et
  // signatures de ses devis), relevés avant et effacés du disque après la suppression.
  const [docs, devis] = await Promise.all([
    (await prismaOrg()).db.document.findMany({ where: { OR: [{ clientId: id }, { project: { clientId: id } }] }, select: { id: true, cheminFichier: true } }),
    (await prismaOrg()).db.quote.findMany({ where: { clientId: id }, select: { pdfCustomPath: true, signaturePath: true } }),
  ]);
  await (await prismaOrg()).db.client.delete({ where: { id } });
  await effacerFichiersOrphelins([
    ...docs.map((d) => ({ docId: d.id, nomInterne: d.cheminFichier })),
    ...devis.flatMap((q) => [{ nomInterne: q.pdfCustomPath }, { nomInterne: q.signaturePath }]),
  ]);
  await recordAudit({
    entityType: "CLIENT",
    entityId: id,
    action: "DELETE",
    user,
    summary: `Client « ${before?.name ?? id} » supprimé`,
  });
  revalidatePath("/clients");
  return { ok: true };
});

/** Met à jour le rendez-vous d'un client. */
export const updateClientRdv = action({ nom: "clients.updateClientRdv", roles: ["ADMIN", "OFFICE"] }, () => async (_user, id: string, rdvAt: string | null): Promise<ActionResult> => {
  const date = rdvAt ? new Date(rdvAt) : null;
  await (await prismaOrg()).db.client.update({
    where: { id },
    data: { rdvAt: date },
  });
  // Rappels au client (24 h et 2 h avant) ; date retirée = rappels annulés.
  await planifierRappelsClient(id, date);
  revalidatePath(`/clients/${id}`);
  revalidatePath("/clients");
  return { ok: true };
});

/** Met à jour le statut d'un client. */
/** Statuts du client (« Soumission à faire » ajouté par l'admin, 2026-11-24). */
const STATUTS_CLIENT = ["PROSPECT", "SOUMISSION_A_FAIRE", "ACTIF", "INACTIF", "PERDU"] as const;

export const updateClientStatut = action({ nom: "clients.updateClientStatut", roles: ["ADMIN", "OFFICE"] }, () => async (_user, id: string, statut: string): Promise<ActionResult> => {
  if (!STATUTS_CLIENT.includes(statut as never)) return { ok: false, error: "Statut inconnu" };
  await (await prismaOrg()).db.client.update({
    where: { id },
    data: { statut },
  });
  revalidatePath(`/clients/${id}`);
  revalidatePath("/clients");
  return { ok: true };
});

/** Ajoute une note / activité au fil du client. */
export const addClientActivity = action({ nom: "clients.addClientActivity", roles: "connecte" }, () => async (user, clientId: string, formData: FormData): Promise<ActionResult> => {
  const contenu = String(formData.get("contenu") ?? "").trim();
  const type = String(formData.get("type") ?? "NOTE");
  if (!contenu) return { ok: false, error: "Le contenu est requis" };
  // Audit 2e organisation (M1) : le client est relu dans l'organisation ; étranger = « introuvable », rien n'est écrit.
  const introuvable = await premierIntrouvable((await prismaOrg()).db, [["client", clientId || "?", "Client"]]);
  if (introuvable) return { ok: false, error: introuvable };
  await (await prismaOrg()).db.activity.create({
    data: {
      organizationId: await getOrgId(),
      clientId,
      contenu,
      type: type as never,
      userId: user.id,
    },
  });
  revalidatePath(`/clients/${clientId}`);
  return { ok: true };
});

// ── Réglages rapides de la fiche client (docs/plan/17, l'admin 2026-11-20) ──────────────────────────
// Chaque changement laisse une ligne dans « Notes et appels » (type AUTRE) pour garder
// l'historique au même endroit que les appels.

const ATTENTES = ["CLIENT", "FOURNISSEUR", "NOUS"] as const;
type Attente = (typeof ATTENTES)[number];
const PRIORITES = ["NORMALE", "HAUTE", "CHAUD"] as const;
type Priorite = (typeof PRIORITES)[number];
const libAttente = (v: string | null) => (v === "CLIENT" ? "le client" : v === "FOURNISSEUR" ? "un fournisseur" : v === "NOUS" ? "nous" : "rien");
const libPriorite: Record<Priorite, string> = { NORMALE: "Normale", HAUTE: "Haute", CHAUD: "Chaud" };
/** Responsable du client (« à qui il est »). null = personne. */
export const setClientResponsable = action({ nom: "clients.setClientResponsable", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, userId: string | null): Promise<ActionResult> => {
  const db = (await prismaOrg()).db;
  const avant = await db.client.findUnique({ where: { id }, select: { assignedToId: true, assignedTo: { select: { name: true } } } });
  if (!avant) return { ok: false, error: "Client introuvable" };
  const cible = userId ? await membreActif(userId) : null;
  if (userId && !cible) return { ok: false, error: "Collègue introuvable ou inactif." };
  if (avant.assignedToId === (cible?.id ?? null)) return { ok: true };
  await db.client.update({ where: { id }, data: { assignedToId: cible?.id ?? null } });
  // La tâche de suivi ouverte suit le nouveau responsable.
  if (cible) await suiviSuitResponsable({ clientId: id }, cible.id);
  const resume = `Responsable : ${avant.assignedTo?.name ?? "personne"} → ${cible?.name ?? "personne"}`;
  await noter({ clientId: id }, user.id, resume);
  await recordAudit({ entityType: "CLIENT", entityId: id, action: "UPDATE", user, summary: resume });
  revalidatePath(`/clients/${id}`);
  revalidatePath("/clients");
  return { ok: true };
});

/** En attente de : client / fournisseur / nous (null = rien) + note courte. */
export const setClientAttente = action({ nom: "clients.setClientAttente", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, de: Attente | null, note: string | null = null): Promise<ActionResult> => {
  if (de !== null && !ATTENTES.includes(de)) return { ok: false, error: "Valeur invalide" };
  const db = (await prismaOrg()).db;
  const avant = await db.client.findUnique({ where: { id }, select: { attenteDe: true, attenteNote: true, attenteDepuis: true } });
  if (!avant) return { ok: false, error: "Client introuvable" };
  const texte = de ? (note ?? "").trim().slice(0, 300) || null : null;
  await db.client.update({
    where: { id },
    data: { attenteDe: de, attenteNote: texte, attenteDepuis: de ? (avant.attenteDe === de && avant.attenteDepuis ? avant.attenteDepuis : new Date()) : null },
  });
  if (avant.attenteDe !== de || (avant.attenteNote ?? null) !== texte) {
    const resume = `En attente de : ${libAttente(avant.attenteDe)} → ${libAttente(de)}${texte ? ` (${texte})` : ""}`;
    await noter({ clientId: id }, user.id, resume);
    await recordAudit({ entityType: "CLIENT", entityId: id, action: "UPDATE", user, summary: resume });
  }
  revalidatePath(`/clients/${id}`);
  revalidatePath("/clients");
  return { ok: true };
});

/** Priorité du client. */
export const setClientPriorite = action({ nom: "clients.setClientPriorite", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, priorite: Priorite): Promise<ActionResult> => {
  if (!PRIORITES.includes(priorite)) return { ok: false, error: "Valeur invalide" };
  const db = (await prismaOrg()).db;
  const avant = await db.client.findUnique({ where: { id }, select: { priorite: true } });
  if (!avant) return { ok: false, error: "Client introuvable" };
  if (avant.priorite === priorite) return { ok: true };
  await db.client.update({ where: { id }, data: { priorite } });
  const resume = `Priorité : ${libPriorite[avant.priorite]} → ${libPriorite[priorite]}`;
  await noter({ clientId: id }, user.id, resume);
  await recordAudit({ entityType: "CLIENT", entityId: id, action: "UPDATE", user, summary: resume });
  revalidatePath(`/clients/${id}`);
  revalidatePath("/clients");
  return { ok: true };
});

/**
 * Prochain suivi (« rappeler le… »). Crée ou déplace UNE tâche « 📞 Suivi client » au responsable
 * (sinon à soi) ; null = suivi retiré, la tâche ouverte est marquée faite.
 */
export const setClientSuivi = action({ nom: "clients.setClientSuivi", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, le: string | null, note: string | null = null): Promise<ActionResult> => {
  const date = le ? new Date(le) : null;
  if (date && Number.isNaN(date.getTime())) return { ok: false, error: "Date invalide" };
  const db = (await prismaOrg()).db;
  const client = await db.client.findUnique({ where: { id }, select: { name: true, assignedToId: true } });
  if (!client) return { ok: false, error: "Client introuvable" };
  const texte = date ? (note ?? "").trim().slice(0, 300) || null : null;
  await db.client.update({ where: { id }, data: { prochainSuiviLe: date, prochainSuiviNote: texte } });

  await fixerSuiviTache({
    cible: { clientId: id },
    date,
    description: `${client.name}${texte ? ` — ${texte}` : ""}`,
    pour: client.assignedToId ?? user.id,
    createdById: user.id,
  });
  const quand = date ? formatJourQuebec(date) : null;
  const resume = quand ? `Prochain suivi : ${quand}${texte ? ` (${texte})` : ""}` : "Prochain suivi retiré";
  await noter({ clientId: id }, user.id, resume);
  revalidatePath(`/clients/${id}`);
  revalidatePath("/clients");
  revalidatePath("/taches");
  return { ok: true };
});


/**
 * Ancien client, nouveau projet (L'admin, 2026-12-03) : crée un lead relié à sa fiche (nom, téléphone, adresse et contacts
 * repris), dans la colonne choisie du tableau des leads, pour repartir vers une nouvelle soumission. Sa signature ouvre
 * un NOUVEAU projet (une soumission = un projet). Refusé si le client a déjà un lead ouvert (on n'en crée pas un 2e).
 * Aucun message automatique au client : ni réengagement ni IA (décision de l'admin : pas de relance des anciens clients).
 */
export const nouveauProjetClient = action({ nom: "clients.nouveauProjetClient", roles: ["ADMIN", "OFFICE"] }, () => async (user, clientId: string, opts: { description?: string | null; stage?: string | null } = {}): Promise<ActionResult> => {
  const { db } = await prismaOrg();
  const orgId = await getOrgId();
  const c = await db.client.findUnique({
    where: { id: clientId },
    include: { contacts: { orderBy: { ordre: "asc" } }, leads: { orderBy: { createdAt: "desc" }, select: { id: true, title: true, stage: true, archivedAt: true, createdAt: true, source: true, lat: true, lng: true, categorieTravauxId: true } } },
  });
  if (!c) return { ok: false, error: "Client introuvable." };
  const { deciderNouvelleDemande } = await import("@/lib/clients/correspondance");
  const d = deciderNouvelleDemande(c.leads);
  if (d.action === "existant") {
    const ouvert = c.leads.find((l) => l.id === d.leadId);
    return { ok: false, error: `Ce client a déjà un lead ouvert : « ${ouvert?.title ?? ""} ». Utilisez-le plutôt.`, id: d.leadId };
  }
  const stage = (ETAPES_RETOUR_CLIENT as readonly string[]).includes(opts.stage ?? "") ? (opts.stage as (typeof ETAPES_RETOUR_CLIENT)[number]) : "SOUMISSION_A_FAIRE";
  const description = opts.description?.trim() || null;
  const ancien = c.leads[0] ?? null;
  const { toE164 } = await import("@/lib/sms");
  const telBrut = c.phone ?? c.contacts.find((k) => k.telephone)?.telephone ?? null;
  const phone = telBrut && telBrut.replace(/\D/g, "").length >= 10 ? toE164(telBrut) : null;
  const contacts = c.contacts.length
    ? c.contacts.map((k, i) => ({ organizationId: orgId, nom: k.nom, lien: k.lien, email: k.email, telephone: k.telephone, isPrimary: k.isPrimary, ordre: i }))
    : [{ organizationId: orgId, nom: c.name, lien: "PRINCIPAL" as const, email: c.email, telephone: c.phone, isPrimary: true, ordre: 0 }];
  const lead = await db.lead.create({
    data: {
      organizationId: orgId,
      title: c.name,
      clientId: c.id,
      stage,
      source: "REFERENCE",
      phone,
      address: c.address,
      city: c.city,
      postalCode: c.postalCode,
      lat: ancien?.lat ?? null,
      lng: ancien?.lng ?? null,
      assignedToId: c.assignedToId ?? user.id ?? null,
      description,
      contacts: { create: contacts },
    },
  });
  await db.activity.create({
    data: { organizationId: orgId, type: "NOTE", leadId: lead.id, contenu: `Client déjà servi, nouveau projet : remis dans les leads (${ancien ? `lead précédent « ${ancien.title} »` : "fiche client"}).` },
  }).catch(() => undefined);
  await db.activity.create({ data: { organizationId: orgId, type: "NOTE", clientId: c.id, contenu: "Nouveau projet : remis dans le tableau des leads." } }).catch(() => undefined);
  if (description) {
    const { structurerLead } = await import("@/lib/leads/structurer");
    await structurerLead(lead.id).catch(() => undefined);
  } else {
    const { classerALArrivee } = await import("@/lib/leads/categorie");
    await classerALArrivee(lead.id, { ia: false }).catch(() => undefined);
  }
  await recordAudit({ entityType: "LEAD", entityId: lead.id, action: "CREATE", user, summary: `Lead « ${lead.title} » créé depuis la fiche client (nouveau projet)` });
  revalidatePath(`/clients/${c.id}`);
  revalidatePath("/clients");
  revalidatePath("/leads");
  return { ok: true, id: lead.id };
});
