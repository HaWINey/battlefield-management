/**
 * Doublons (2026-12-02) : clients et leads en double (même téléphone, même courriel ou même nom), et leads pas reliés au
 * client qui existe déjà avec leur téléphone ou leur courriel. Code pur (grouper) + lectures (prismaOrg).
 */
import { prismaOrg } from "@/lib/organisation/db";

export const telNormal = (t: string | null | undefined) => { const d = (t ?? "").replace(/\D/g, ""); return d.length >= 10 ? d.slice(-10) : null; };
export const courrielNormal = (c: string | null | undefined) => { const v = (c ?? "").trim().toLowerCase(); return v.includes("@") ? v : null; };
export const nomNormal = (n: string | null | undefined) => { const v = (n ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); return v.length >= 3 ? v : null; };

export interface Fiche { id: string; nom: string; telephone: string | null; courriel: string | null }
export interface Groupe<T extends Fiche> { raison: string; fiches: T[] }

/**
 * Regroupe les fiches qui partagent un téléphone, un courriel ou un nom (union : A~B par téléphone et B~C par courriel
 * = un seul groupe A, B, C). Raison = ce qui les relie. Code pur, testé.
 */
export function grouper<T extends Fiche>(fiches: T[]): Groupe<T>[] {
  const parent = new Map<string, string>();
  const trouver = (x: string): string => { let r = x; while (parent.get(r) !== r) r = parent.get(r)!; parent.set(x, r); return r; };
  for (const f of fiches) parent.set(f.id, f.id);
  const raisons = new Map<string, Set<string>>();
  const relier = (cle: (f: T) => string | null, libelle: string) => {
    const vus = new Map<string, string>();
    for (const f of fiches) {
      const k = cle(f);
      if (!k) continue;
      const autre = vus.get(k);
      if (!autre) { vus.set(k, f.id); continue; }
      const [a, b] = [trouver(autre), trouver(f.id)];
      if (a !== b) parent.set(b, a);
      for (const id of [autre, f.id]) raisons.set(id, new Set([...(raisons.get(id) ?? []), libelle]));
    }
  };
  relier((f) => telNormal(f.telephone), "même téléphone");
  relier((f) => courrielNormal(f.courriel), "même courriel");
  relier((f) => nomNormal(f.nom), "même nom");
  const groupes = new Map<string, T[]>();
  for (const f of fiches) { const r = trouver(f.id); groupes.set(r, [...(groupes.get(r) ?? []), f]); }
  return [...groupes.values()].filter((g) => g.length > 1).map((g) => ({
    raison: [...new Set(g.flatMap((f) => [...(raisons.get(f.id) ?? [])]))].join(", "),
    fiches: g,
  }));
}

export interface FicheClient extends Fiche { creeLe: string; leads: number; projets: number; soumissions: number; factures: number }
export interface FicheLead extends Fiche { creeLe: string; etape: string; clientId: string | null; messages: number; soumissions: number }

export async function clientsEnDouble(): Promise<Groupe<FicheClient>[]> {
  const { db } = await prismaOrg();
  const clients = await db.client.findMany({
    select: { id: true, name: true, phone: true, email: true, createdAt: true, _count: { select: { leads: true, projects: true, quotes: true, invoices: true } } },
    take: 10000,
  });
  return grouper(clients.map((c) => ({
    id: c.id, nom: c.name, telephone: c.phone, courriel: c.email, creeLe: c.createdAt.toISOString(),
    leads: c._count.leads, projets: c._count.projects, soumissions: c._count.quotes, factures: c._count.invoices,
  })));
}

/** Leads en jeu (pas archivés) en double : même téléphone ou même courriel (le nom seul ne suffit pas pour un lead). */
export async function leadsEnDouble(): Promise<Groupe<FicheLead>[]> {
  const { db } = await prismaOrg();
  const leads = await db.lead.findMany({
    where: { archivedAt: null },
    select: { id: true, title: true, phone: true, stage: true, clientId: true, createdAt: true, contacts: { select: { email: true }, take: 1, orderBy: { ordre: "asc" } }, _count: { select: { messages: true, quotes: true } } },
    take: 10000,
  });
  const fiches = leads.map((l) => ({ id: l.id, nom: "", telephone: l.phone, courriel: l.contacts[0]?.email ?? null, creeLe: l.createdAt.toISOString(), etape: l.stage, clientId: l.clientId, messages: l._count.messages, soumissions: l._count.quotes, titre: l.title }));
  return grouper(fiches).map((g) => ({ ...g, fiches: g.fiches.map((f) => ({ ...f, nom: f.titre })) }));
}

/** Leads sans client relié alors qu'un client existe avec le même téléphone ou le même courriel. */
export async function leadsARelier(): Promise<{ leadId: string; lead: string; clientId: string; client: string; raison: string }[]> {
  const { db } = await prismaOrg();
  const [leads, clients] = await Promise.all([
    db.lead.findMany({ where: { clientId: null, archivedAt: null }, select: { id: true, title: true, phone: true, contacts: { select: { email: true } } }, take: 10000 }),
    db.client.findMany({ select: { id: true, name: true, phone: true, email: true }, take: 10000 }),
  ]);
  const parTel = new Map(clients.flatMap((c) => (telNormal(c.phone) ? [[telNormal(c.phone)!, c] as const] : [])));
  const parCourriel = new Map(clients.flatMap((c) => (courrielNormal(c.email) ? [[courrielNormal(c.email)!, c] as const] : [])));
  return leads.flatMap((l) => {
    const t = telNormal(l.phone);
    const parT = t ? parTel.get(t) : undefined;
    const c = parT ?? l.contacts.map((x) => parCourriel.get(courrielNormal(x.email) ?? "")).find(Boolean);
    return c ? [{ leadId: l.id, lead: l.title, clientId: c.id, client: c.name, raison: parT ? "même téléphone" : "même courriel" }] : [];
  });
}
