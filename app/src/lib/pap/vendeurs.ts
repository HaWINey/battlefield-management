/**
 * Plan 18 (docs/plan/18-porte-a-porte.md §7 règle 5, T3.6, T7.3) — vendeurs porte-à-porte : profil VendeurPap (taux
 * propre, slug public /v/<slug>), permis de sollicitation, désactivation (départ d'un vendeur).
 *
 * Départ : Membership désactivé (et le compte s'il n'a plus aucune entreprise active) → la session est coupée en 30 s au
 * plus (getOrgId refuse un membre inactif, cache d'appartenance vidé ici ; Auth.js en JWT n'a pas de table de sessions).
 * Ses territoires, ses leads ouverts (responsable) et donc ses revisites passent au remplaçant ; son quart ouvert est
 * fermé. Ses commissions restent (dues = dues) : Lead.vendeurPapId n'est jamais changé.
 */
import { Prisma } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { journal } from "@/lib/journal";
import { terminerQuart } from "./quart";

/** Slug public (pur) : minuscules sans accents, tirets, 3 à 40 caractères. */
export function slugDe(nom: string): string {
  const s = nom.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return s.length >= 3 ? s : `vendeur-${s || "x"}`.slice(0, 40);
}

export const slugValide = (s: string) => /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(s);

/** Profil du vendeur (créé au besoin, slug unique sur toute la plateforme : suffixe au hasard en cas de conflit). */
export async function assurerProfilVendeur(orgId: string, userId: string) {
  const db = prismaPourOrg(prisma, orgId);
  const p = await db.vendeurPap.findFirst({ where: { userId } });
  if (p) return p;
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true } });
  const base = slugDe(u?.name ?? u?.email?.split("@")[0] ?? "vendeur");
  for (let essai = 0; essai < 5; essai++) {
    const slug = essai === 0 ? base : `${base.slice(0, 33)}-${randomBytes(3).toString("hex")}`;
    try {
      return await db.vendeurPap.create({ data: { organizationId: orgId, userId, slug } });
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
      const deja = await db.vendeurPap.findFirst({ where: { userId } });
      if (deja) return deja;
    }
  }
  throw new Error("Impossible de créer un identifiant public unique pour ce vendeur.");
}

export interface ProfilVendeurEntree {
  /** Taux propre en FRACTION (0.05) ; null = taux de l'entreprise. */
  tauxCommission?: number | null;
  slug?: string;
  presentation?: string | null;
  telephone?: string | null;
  photoDocumentId?: string | null;
}

export async function modifierProfilVendeur(orgId: string, userId: string, m: ProfilVendeurEntree): Promise<{ ok: true } | { ok: false; error: string }> {
  if (m.tauxCommission != null && !(m.tauxCommission >= 0 && m.tauxCommission <= 1)) return { ok: false, error: "Taux invalide (entre 0 et 100 %)." };
  if (m.slug !== undefined && !slugValide(m.slug)) return { ok: false, error: "Identifiant public invalide (lettres minuscules, chiffres et tirets, 3 à 40)." };
  const p = await assurerProfilVendeur(orgId, userId);
  try {
    await prismaPourOrg(prisma, orgId).vendeurPap.updateMany({
      where: { id: p.id },
      data: {
        ...(m.tauxCommission !== undefined ? { tauxCommission: m.tauxCommission == null ? null : new Prisma.Decimal(m.tauxCommission.toFixed(6)) } : {}),
        ...(m.slug !== undefined ? { slug: m.slug } : {}),
        ...(m.presentation !== undefined ? { presentation: m.presentation?.slice(0, 1000) ?? null } : {}),
        ...(m.telephone !== undefined ? { telephone: m.telephone?.slice(0, 30) ?? null } : {}),
        ...(m.photoDocumentId !== undefined ? { photoDocumentId: m.photoDocumentId } : {}),
      },
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return { ok: false, error: "Cet identifiant public est déjà pris." };
    throw e;
  }
  return { ok: true };
}

/** Vendeurs de l'organisation (Membership VENDEUR_PAP), avec profil et permis. */
export async function listerVendeurs(orgId: string, opts: { actifsSeulement?: boolean } = {}) {
  const membres = await prisma.membership.findMany({
    where: { organizationId: orgId, role: "VENDEUR_PAP", ...(opts.actifsSeulement ? { actif: true, user: { active: true } } : {}) },
    select: { actif: true, user: { select: { id: true, name: true, email: true, active: true } } },
  });
  const db = prismaPourOrg(prisma, orgId);
  const ids = membres.map((m) => m.user.id);
  const [profils, permis] = await Promise.all([
    db.vendeurPap.findMany({ where: { userId: { in: ids } } }),
    db.permisVendeur.findMany({ where: { vendeurId: { in: ids } }, orderBy: { fin: "desc" } }),
  ]);
  return membres.map((m) => {
    const p = profils.find((x) => x.userId === m.user.id);
    return {
      id: m.user.id,
      nom: m.user.name ?? m.user.email ?? "Vendeur",
      email: m.user.email,
      actif: m.actif && m.user.active,
      slug: p?.slug ?? null,
      tauxCommission: p?.tauxCommission != null ? Number(p.tauxCommission) : null,
      permis: permis.filter((x) => x.vendeurId === m.user.id).map((x) => ({ id: x.id, codeMunicipalite: x.codeMunicipalite, numero: x.numero, debut: x.debut?.toISOString().slice(0, 10) ?? null, fin: x.fin.toISOString().slice(0, 10), documentId: x.documentId })),
    };
  });
}

export interface PermisEntree {
  vendeurId: string;
  codeMunicipalite: string;
  numero?: string | null;
  /** AAAA-MM-JJ */
  debut?: string | null;
  fin: string;
  documentId?: string | null;
}

const estJour = (s: string | null | undefined) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(new Date(`${s}T00:00:00Z`).getTime());

export async function enregistrerPermis(orgId: string, e: PermisEntree, id?: string | null): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  if (!estJour(e.fin) || (e.debut && !estJour(e.debut))) return { ok: false, error: "Dates invalides (AAAA-MM-JJ)." };
  if (e.debut && e.debut > e.fin) return { ok: false, error: "La fin du permis précède son début." };
  if (!(await prisma.reglementMunicipal.findUnique({ where: { codeMunicipalite: e.codeMunicipalite }, select: { codeMunicipalite: true } }))) return { ok: false, error: "Ville inconnue." };
  const m = await prisma.membership.findFirst({ where: { organizationId: orgId, userId: e.vendeurId, role: "VENDEUR_PAP" }, select: { userId: true } });
  if (!m) return { ok: false, error: "Vendeur inconnu." };
  const db = prismaPourOrg(prisma, orgId);
  const data = { vendeurId: e.vendeurId, codeMunicipalite: e.codeMunicipalite, numero: e.numero?.slice(0, 60) ?? null, debut: e.debut ? new Date(`${e.debut}T00:00:00Z`) : null, fin: new Date(`${e.fin}T00:00:00Z`), documentId: e.documentId ?? null };
  if (id) {
    const r = await db.permisVendeur.updateMany({ where: { id }, data });
    return r.count ? { ok: true, id } : { ok: false, error: "Permis introuvable." };
  }
  const p = await db.permisVendeur.create({ data: { organizationId: orgId, ...data }, select: { id: true } });
  return { ok: true, id: p.id };
}

export async function supprimerPermis(orgId: string, id: string): Promise<boolean> {
  return (await prismaPourOrg(prisma, orgId).permisVendeur.deleteMany({ where: { id } })).count === 1;
}

/** Départ d'un vendeur (règle 5). `remplacantId` : vendeur (ou gestionnaire) qui reprend ses territoires et ses leads. */
export async function desactiverVendeur(orgId: string, vendeurId: string, remplacantId: string | null): Promise<{ ok: true; territoires: number; leads: number } | { ok: false; error: string }> {
  const m = await prisma.membership.findFirst({ where: { organizationId: orgId, userId: vendeurId, role: "VENDEUR_PAP" }, select: { id: true } });
  if (!m) return { ok: false, error: "Vendeur introuvable." };
  if (remplacantId) {
    if (remplacantId === vendeurId) return { ok: false, error: "Le remplaçant doit être une autre personne." };
    const r = await prisma.membership.findFirst({ where: { organizationId: orgId, userId: remplacantId, actif: true }, select: { role: true } });
    if (!r) return { ok: false, error: "Remplaçant introuvable." };
  }
  const db = prismaPourOrg(prisma, orgId);
  const u = await prisma.user.findUnique({ where: { id: vendeurId }, select: { id: true, name: true, email: true } });
  await terminerQuart(orgId, { id: vendeurId, name: u?.name, email: u?.email }).catch(() => undefined);

  await prisma.membership.update({ where: { id: m.id }, data: { actif: false } });
  const autres = await prisma.membership.count({ where: { userId: vendeurId, actif: true } });
  if (!autres) await prisma.user.update({ where: { id: vendeurId }, data: { active: false } });
  const { viderCacheAppartenance } = await import("@/lib/organisation/session");
  viderCacheAppartenance(vendeurId);

  let territoires = 0;
  const assignations = await db.territoireAssignation.findMany({ where: { vendeurId }, select: { territoireId: true } });
  if (remplacantId) {
    const remplacantEstVendeur = !!(await prisma.membership.findFirst({ where: { organizationId: orgId, userId: remplacantId, role: "VENDEUR_PAP", actif: true }, select: { id: true } }));
    if (remplacantEstVendeur) {
      await db.territoireAssignation.createMany({ data: assignations.map((a) => ({ organizationId: orgId, territoireId: a.territoireId, vendeurId: remplacantId })), skipDuplicates: true });
      territoires = assignations.length;
    }
  }
  await db.territoireAssignation.deleteMany({ where: { vendeurId } });
  const leads = remplacantId
    ? (await db.lead.updateMany({ where: { assignedToId: vendeurId, stage: { notIn: ["GAGNE", "PERDU", "FINI", "EN_COURS"] } }, data: { assignedToId: remplacantId } })).count
    : 0;
  journal.info(`[pap] vendeur ${vendeurId} désactivé (organisation ${orgId}) : ${territoires} territoire(s), ${leads} lead(s) réassignés`);
  return { ok: true, territoires, leads };
}
