/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.1, T3.2) — territoires (polygones GeoJSON [lng, lat]) et assignations.
 * nbPortes = adresses résidentielles du RQA dans le polygone (calculé à l'enregistrement, lib/pap/referentiels/adresses).
 * Un vendeur ne voit QUE ses territoires (assignations) ; la gestion voit tout.
 */
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { adressesDansPolygone } from "./referentiels/adresses";
import { boitePolygone, pointDansPolygone, polygoneValide, type PolygoneGeo } from "./position";

/** Catégories du RQA comptées comme portes résidentielles (null = inconnue, comptée). */
export const CATEGORIES_RESIDENTIELLES = ["RESI", "MIXTE", "RÉSIDENTIEL", "RESIDENTIEL"];
export const estResidentielle = (c: string | null | undefined) => !c || CATEGORIES_RESIDENTIELLES.includes(c.toUpperCase());

export interface EntreeTerritoire {
  nom: string;
  couleur?: string | null;
  polygone: PolygoneGeo;
  debut?: string | null;
  fin?: string | null;
  actif?: boolean;
}

export interface TerritoireVue {
  id: string;
  nom: string;
  couleur: string;
  polygone: PolygoneGeo;
  actif: boolean;
  debut: string | null;
  fin: string | null;
  nbPortes: number;
  /** Portes de l'organisation dans le polygone qui ont au moins une visite. */
  nbCognees: number;
  vendeurs: { id: string; nom: string }[];
}

export function validerTerritoire(e: Partial<EntreeTerritoire>): string | null {
  if (!e.nom?.trim()) return "Nom requis.";
  if (!polygoneValide(e.polygone)) return "Polygone invalide (anneau fermé, au moins 3 sommets).";
  if (e.couleur && !/^#[0-9a-fA-F]{6}$/.test(e.couleur)) return "Couleur invalide (#rrggbb).";
  return null;
}

async function compterPortes(p: PolygoneGeo): Promise<number> {
  return (await adressesDansPolygone(p)).filter((a) => estResidentielle(a.categorie)).length;
}

function champs(e: EntreeTerritoire) {
  const b = boitePolygone(e.polygone);
  return {
    nom: e.nom.trim().slice(0, 120),
    couleur: e.couleur ?? "#2563eb",
    polygone: e.polygone as unknown as object,
    ...b,
    debut: e.debut ? new Date(e.debut) : null,
    fin: e.fin ? new Date(e.fin) : null,
    actif: e.actif ?? true,
  };
}

export async function creerTerritoire(orgId: string, e: EntreeTerritoire): Promise<{ id: string; nbPortes: number }> {
  const nbPortes = await compterPortes(e.polygone);
  const t = await prismaPourOrg(prisma, orgId).territoire.create({ data: { organizationId: orgId, ...champs(e), nbPortes }, select: { id: true } });
  return { id: t.id, nbPortes };
}

export async function modifierTerritoire(orgId: string, id: string, e: EntreeTerritoire): Promise<{ nbPortes: number } | null> {
  const db = prismaPourOrg(prisma, orgId);
  if (!(await db.territoire.findFirst({ where: { id }, select: { id: true } }))) return null;
  const nbPortes = await compterPortes(e.polygone);
  await db.territoire.updateMany({ where: { id }, data: { ...champs(e), nbPortes } });
  return { nbPortes };
}

/** On n'efface jamais un territoire qui a servi : il est désactivé (l'historique des quarts y pointe). */
export async function desactiverTerritoire(orgId: string, id: string): Promise<boolean> {
  const r = await prismaPourOrg(prisma, orgId).territoire.updateMany({ where: { id }, data: { actif: false } });
  return r.count === 1;
}

/** Remplace les vendeurs assignés au territoire (seulement des VENDEUR_PAP actifs de l'organisation). */
export async function assignerTerritoire(orgId: string, territoireId: string, vendeurIds: string[]): Promise<{ ok: true; vendeurs: string[] } | { ok: false; error: string }> {
  const db = prismaPourOrg(prisma, orgId);
  if (!(await db.territoire.findFirst({ where: { id: territoireId }, select: { id: true } }))) return { ok: false, error: "Territoire introuvable." };
  const ids = [...new Set(vendeurIds)];
  const valides = await prisma.membership.findMany({ where: { organizationId: orgId, userId: { in: ids }, actif: true, role: "VENDEUR_PAP" }, select: { userId: true } });
  if (valides.length !== ids.length) return { ok: false, error: "Seuls les vendeurs porte-à-porte actifs peuvent recevoir un territoire." };
  await db.territoireAssignation.deleteMany({ where: { territoireId, vendeurId: { notIn: ids } } });
  await db.territoireAssignation.createMany({ data: ids.map((vendeurId) => ({ organizationId: orgId, territoireId, vendeurId })), skipDuplicates: true });
  return { ok: true, vendeurs: ids };
}

/** Liste (vendeur : seulement les siens et actifs ; gestion : tous). nbCognees calculé sur les portes de l'organisation. */
export async function listerTerritoires(orgId: string, opts: { vendeurId?: string | null; inclureInactifs?: boolean } = {}): Promise<TerritoireVue[]> {
  const db = prismaPourOrg(prisma, orgId);
  const ts = await db.territoire.findMany({
    where: {
      ...(opts.inclureInactifs && !opts.vendeurId ? {} : { actif: true }),
      ...(opts.vendeurId ? { assignations: { some: { vendeurId: opts.vendeurId } } } : {}),
    },
    include: { assignations: { select: { vendeurId: true } } },
    orderBy: { nom: "asc" },
  });
  const ids = [...new Set(ts.flatMap((t) => t.assignations.map((a) => a.vendeurId)))];
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } }) : [];
  const nom = (id: string) => users.find((u) => u.id === id)?.name ?? users.find((u) => u.id === id)?.email ?? "Vendeur";
  const out: TerritoireVue[] = [];
  for (const t of ts) {
    const poly = t.polygone as unknown as PolygoneGeo;
    const portes = await db.porte.findMany({
      where: { lat: { gte: t.minLat, lte: t.maxLat }, lng: { gte: t.minLng, lte: t.maxLng }, derniereVisite: { not: null } },
      select: { lat: true, lng: true },
    });
    out.push({
      id: t.id, nom: t.nom, couleur: t.couleur, polygone: poly, actif: t.actif,
      debut: t.debut?.toISOString() ?? null, fin: t.fin?.toISOString() ?? null, nbPortes: t.nbPortes,
      nbCognees: portes.filter((p) => polygoneValide(poly) && pointDansPolygone(p.lng, p.lat, poly)).length,
      vendeurs: t.assignations.map((a) => ({ id: a.vendeurId, nom: nom(a.vendeurId) })),
    });
  }
  return out;
}

/** Le point est-il dans un des territoires (pur) ? */
export function dansUnTerritoire(lat: number, lng: number, territoires: { polygone: PolygoneGeo }[]): boolean {
  return territoires.some((t) => polygoneValide(t.polygone) && pointDansPolygone(lng, lat, t.polygone));
}
