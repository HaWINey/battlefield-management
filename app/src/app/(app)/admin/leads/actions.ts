"use server";

import { specialiteDepuisRbq } from "@/lib/sous-traitants/specialites";
import { action } from "@/server/action";
import { revalidatePath } from "next/cache";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { requireRole } from "@/lib/session";
import { recordAudit } from "@/lib/audit";
import { planifierScrapeRbq, planifierEnrichWebsites } from "@/lib/actions/scrape-leads";
import type { ScrapeProgress } from "@/lib/scrapers/types";
import { importerCourtiersDepuisSites } from "@/lib/scrapers/courtiers";
import { normalizeCompanyName, toE164 } from "@/lib/scrapers/normalize";
import type { LeadEntrepriseStatus } from "@prisma/client";
import { classerALArrivee } from "@/lib/leads/categorie";

interface ActionResult {
  ok: boolean;
  error?: string;
  id?: string;
}

/** Lance un scrape RBQ (régions + type + sous-catégories) en tâche de fond. */
export const lancerScrapeRbq = action({ nom: "admin.leads.lancerScrapeRbq", roles: ["ADMIN"] }, () => async (user, input: {
  regions: string[];
  sousCategories: string[];
  typeEntrepreneur?: "GENERALE" | "SPECIALISEE";
  limit?: number;
}): Promise<ActionResult> => {
  const enCours = await (await prismaOrg()).db.scrapeRun.findFirst({ where: { statut: "EN_COURS" } });
  if (enCours) return { ok: false, error: "Un scrape est déjà en cours." };
  const runId = await planifierScrapeRbq({
    regions: input.regions.length ? input.regions : undefined,
    sousCategories: input.sousCategories.length ? input.sousCategories : undefined,
    typeEntrepreneur: input.typeEntrepreneur,
    limit: input.limit && input.limit > 0 ? input.limit : undefined,
  });
  await recordAudit({
    entityType: "LEAD",
    entityId: runId,
    action: "CREATE",
    user,
    summary: `Scrape RBQ lancé (${input.regions.join(", ") || "tout le Québec"})`,
  });
  revalidatePath("/admin/leads");
  return { ok: true, id: runId };
});

/** Progression du dernier run de scrape (pour la barre live). */
export async function getScrapeProgress(): Promise<{
  statut: string;
  stats: ScrapeProgress | null;
  startedAt: string;
} | null> {
  await requireRole("ADMIN");
  const run = await (await prismaOrg()).db.scrapeRun.findFirst({ orderBy: { startedAt: "desc" } });
  if (!run) return null;
  return {
    statut: run.statut,
    stats: (run.stats as unknown as ScrapeProgress) ?? null,
    startedAt: run.startedAt.toISOString(),
  };
}

/** Change le statut de plusieurs leads (actions bulk). */
export const setLeadsStatut = action({ nom: "admin.leads.setLeadsStatut", roles: ["ADMIN"] }, () => async (_user, ids: string[], statut: LeadEntrepriseStatus): Promise<ActionResult> => {
  if (ids.length === 0) return { ok: false, error: "Aucun lead sélectionné" };
  await (await prismaOrg()).db.leadEntreprise.updateMany({ where: { id: { in: ids } }, data: { status: statut } });
  revalidatePath("/admin/leads");
  return { ok: true };
});

/** Classe plusieurs leads dans une catégorie (segment métier) — action bulk. */
export const setLeadsCategorie = action({ nom: "admin.leads.setLeadsCategorie", roles: ["ADMIN"] }, () => async (_user, ids: string[], categorie: string): Promise<ActionResult> => {
  const cat = categorie.trim();
  if (ids.length === 0) return { ok: false, error: "Aucun lead sélectionné" };
  if (!cat) return { ok: false, error: "Catégorie vide" };
  await (await prismaOrg()).db.leadEntreprise.updateMany({ where: { id: { in: ids } }, data: { aiSegment: cat } });
  revalidatePath("/admin/leads");
  return { ok: true };
});

/** Relance l'enrichissement IA des leads encore NEW. */
export const relancerEnrichissement = action({ nom: "admin.leads.relancerEnrichissement", roles: ["ADMIN"] }, () => async (_user): Promise<ActionResult> => {
  const restants = await (await prismaOrg()).db.leadEntreprise.count({ where: { status: "NEW" } });
  if (restants === 0) return { ok: false, error: "Aucun lead à enrichir." };
  await (await prismaOrg()).db.scheduledJob.create({
    data: { organizationId: await getOrgId(), type: "ENRICH_LEADS", runAt: new Date(), status: "PENDING", payload: {} },
  });
  revalidatePath("/admin/leads");
  return { ok: true };
});

/**
 * Import de leads par SITE WEB (métiers non licenciés RBQ : design intérieur,
 * peinture, paysagement résidentiel…). Colle des URLs (pages « équipe/nos
 * designers » ou sites d'entreprises) — on lit chaque page en respectant son
 * robots.txt et on crée un LeadEntreprise (source WEBSITE) par courriel unique.
 * `categorie` renseigne `aiSegment` (ex. « Design intérieur »). Dédoublonné par
 * courriel (insensible à la casse).
 */
export const importerLeadsParSite = action({ nom: "admin.leads.importerLeadsParSite", roles: ["ADMIN"] }, () => async (user, urlsTexte: string, categorie: string = "Design intérieur"): Promise<{ ok: boolean; error?: string; crees?: number; existants?: number; pages?: number }> => {
  const cat = categorie.trim() || "Design intérieur";
  const urls = urlsTexte
    .split(/[\s,]+/)
    .map((u) => u.trim())
    .filter(Boolean)
    .slice(0, 15);
  if (urls.length === 0) return { ok: false, error: "Collez au moins une adresse de site." };

  const trouves = await importerCourtiersDepuisSites(urls);
  let crees = 0;
  let existants = 0;
  for (const c of trouves) {
    const existant = await (await prismaOrg()).db.leadEntreprise.findFirst({
      where: { email: { equals: c.email, mode: "insensitive" } },
      select: { id: true },
    });
    if (existant) { existants++; continue; }
    const companyName = c.agence || c.nom || c.email.split("@")[0];
    let website: string | null = null;
    try { website = new URL(c.sourceUrl).origin; } catch { website = null; }
    await (await prismaOrg()).db.leadEntreprise.create({
      data: {
        organizationId: await getOrgId(),
        companyName,
        companyNameNorm: normalizeCompanyName(companyName),
        email: c.email,
        phone: toE164(c.phone),
        website,
        facebook: c.facebook,
        instagram: c.instagram,
        linkedin: c.linkedin,
        city: c.ville,
        source: "WEBSITE",
        status: "NEW",
        aiSegment: cat,
      },
    });
    crees++;
  }
  await recordAudit({ entityType: "LEAD", entityId: user.id, action: "CREATE", user, summary: `${crees} lead(s) « ${cat} » importé(s) par site web (${urls.length} page(s))` });
  revalidatePath("/admin/leads");
  return { ok: true, crees, existants, pages: urls.length };
});

/** Lance le backfill web (site + réseaux sociaux) des leads pas encore enrichis. */
export const lancerEnrichWebsites = action({ nom: "admin.leads.lancerEnrichWebsites", roles: ["ADMIN"] }, () => async (_user): Promise<ActionResult> => {
  const restants = await planifierEnrichWebsites();
  if (restants === 0) return { ok: false, error: "Tous les leads ont déjà été enrichis (site web)." };
  revalidatePath("/admin/leads");
  return { ok: true };
});

/**
 * Ajoute des leads d'entreprises au carnet de sous-traitants (pour les cibler
 * ensuite dans une campagne Gmail par spécialité). Dédoublonnage par courriel
 * puis nom+ville. La spécialité vient du segment IA (sinon « construction »).
 */
export const convertirEnSousTraitants = action({ nom: "admin.leads.convertirEnSousTraitants", roles: ["ADMIN"] }, () => async (user, ids: string[]): Promise<{ ok: boolean; error?: string; crees?: number; existants?: number }> => {
  if (ids.length === 0) return { ok: false, error: "Aucun lead sélectionné" };
  const leads = await (await prismaOrg()).db.leadEntreprise.findMany({ where: { id: { in: ids } } });

  let crees = 0;
  let existants = 0;
  for (const le of leads) {
    const existant = le.email
      ? await (await prismaOrg()).db.sousTraitant.findFirst({ where: { email: { equals: le.email, mode: "insensitive" } } })
      : await (await prismaOrg()).db.sousTraitant.findFirst({
          where: { nom: { equals: le.companyName, mode: "insensitive" }, ville: le.city },
        });
    if (existant) {
      existants++;
      continue;
    }
    await (await prismaOrg()).db.sousTraitant.create({
      data: {
        organizationId: await getOrgId(),
        nom: le.companyName,
        specialite: specialiteDepuisRbq(le.rbqSubcategories, le.companyName, le.aiSegment),
        phone: le.phone,
        email: le.email,
        website: le.website,
        facebook: le.facebook,
        instagram: le.instagram,
        linkedin: le.linkedin,
        ville: le.city,
        statut: "NOUVEAU",
        notes: `Importé du registre RBQ (licence ${le.rbqLicense ?? "—"}, NEQ ${le.neq ?? "—"}).${le.aiNotes ? ` ${le.aiNotes}` : ""}`.trim(),
      },
    });
    crees++;
  }
  // Les leads convertis sortent de la file « à traiter ».
  await (await prismaOrg()).db.leadEntreprise.updateMany({ where: { id: { in: ids } }, data: { status: "CONTACTED" } });
  await recordAudit({
    entityType: "SOUS_TRAITANT",
    entityId: ids[0],
    action: "CREATE",
    user,
    summary: `${crees} sous-traitant(s) ajouté(s) depuis la prospection RBQ`,
  });
  revalidatePath("/admin/leads");
  revalidatePath("/sous-traitants");
  return { ok: true, crees, existants };
});

/**
 * Convertit un lead d'entreprise QUALIFIED en Lead client (pipeline commercial),
 * puis le marque CONTACTED. Réutilise le modèle Lead existant.
 */
export const convertirEnProspect = action({ nom: "admin.leads.convertirEnProspect", roles: ["ADMIN"] }, () => async (user, id: string): Promise<ActionResult> => {
  const le = await (await prismaOrg()).db.leadEntreprise.findUnique({ where: { id } });
  if (!le) return { ok: false, error: "Introuvable" };
  const lead = await (await prismaOrg()).db.lead.create({
    data: {
      organizationId: await getOrgId(),
      title: le.companyName,
      phone: le.phone,
      address: le.address,
      city: le.city,
      postalCode: le.postalCode,
      source: "AUTRE",
      description: `Prospect B2B importé du registre RBQ (licence ${le.rbqLicense ?? "—"}, NEQ ${le.neq ?? "—"}). ${le.aiNotes ?? ""}`.trim(),
      contacts: le.email
        ? { create: [{ organizationId: await getOrgId(), nom: le.companyName, email: le.email, telephone: le.phone, isPrimary: true, ordre: 0 }] }
        : undefined,
    },
  });
  await (await prismaOrg()).db.leadEntreprise.update({ where: { id }, data: { status: "CONTACTED" } });
  // Type de travaux (plan 18, T1.6) : jamais bloquant.
  await classerALArrivee(lead.id);
  await recordAudit({
    entityType: "LEAD",
    entityId: lead.id,
    action: "CREATE",
    user,
    summary: `Prospect « ${le.companyName} » créé depuis un lead RBQ`,
  });
  revalidatePath("/admin/leads");
  revalidatePath("/leads");
  return { ok: true, id: lead.id };
});
