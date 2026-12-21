import { EQUIPE } from "@/lib/equipe";
import { prisma } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { membreDe } from "@/lib/organisation/membres";

export interface SelectOption {
  id: string;
  label: string;
  /** Texte de recherche en plus du libellé (listes cherchables) : ville, adresse… */
  recherche?: string;
}

const rechercheClient = (c: { city: string | null; address: string | null }) => [c.city, c.address].filter(Boolean).join(" ");

export async function getClientsForSelect(): Promise<SelectOption[]> {
  const clients = await (await prismaOrg()).db.client.findMany({
    orderBy: { name: "asc" },
    select: { id: true, name: true, city: true, address: true },
  });
  return clients.map((c) => ({ id: c.id, label: c.name, recherche: rechercheClient(c) }));
}

/** Clients avec adresse — le formulaire projet pré-remplit le chantier. */
export interface ClientOption extends SelectOption {
  address: string | null;
  city: string | null;
}

export async function getClientsForProjectForm(): Promise<ClientOption[]> {
  const clients = await (await prismaOrg()).db.client.findMany({
    orderBy: { name: "asc" },
    select: { id: true, name: true, address: true, city: true },
  });
  return clients.map((c) => ({ id: c.id, label: c.name, address: c.address, city: c.city, recherche: rechercheClient(c) }));
}

export async function getUsersForSelect(): Promise<SelectOption[]> {
  const users = await prisma.user.findMany({
    where: { active: true, ...EQUIPE, ...membreDe(await getOrgId()) },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
  return users.map((u) => ({ id: u.id, label: u.name }));
}

export async function getLeadsForSelect(): Promise<SelectOption[]> {
  const leads = await (await prismaOrg()).db.lead.findMany({
    where: { stage: { notIn: ["GAGNE", "PERDU"] } },
    orderBy: { updatedAt: "desc" },
    select: { id: true, title: true },
  });
  return leads.map((l) => ({ id: l.id, label: l.title }));
}

export async function getProjectsForSelect(): Promise<SelectOption[]> {
  const { db } = await prismaOrg();
  const projects = await db.project.findMany({
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true },
  });
  return projects.map((p) => ({ id: p.id, label: p.name }));
}
