/**
 * Injection des résultats de scraping dans LeadEntreprise avec dédoublonnage
 * en cascade : NEQ → licence RBQ → téléphone → nom normalisé + ville.
 * Un doublon FUSIONNE les champs manquants (jamais d'écrasement de données).
 */

import type { LeadEntreprise, Prisma } from "@prisma/client";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { normalizeCompanyName } from "./normalize";
import type { ScraperResult } from "./types";

export type IssueUpsert = "cree" | "fusionne" | "ignore";

export async function upsertLeadEntreprise(r: ScraperResult): Promise<IssueUpsert> {
  const companyName = r.companyName.trim();
  if (!companyName) return "ignore";
  const companyNameNorm = normalizeCompanyName(companyName);

  // Matching en cascade.
  let existant: LeadEntreprise | null = null;
  const { db, orgId: organizationId } = await prismaOrg();
  if (r.neq) existant = await db.leadEntreprise.findUnique({ where: { organizationId_neq: { organizationId, neq: r.neq } } });
  if (!existant && r.rbqLicense)
    existant = await db.leadEntreprise.findUnique({ where: { organizationId_rbqLicense: { organizationId, rbqLicense: r.rbqLicense } } });
  if (!existant && r.phone)
    existant = await db.leadEntreprise.findUnique({ where: { organizationId_phone: { organizationId, phone: r.phone } } });
  if (!existant && companyNameNorm && r.city)
    existant = await (await prismaOrg()).db.leadEntreprise.findFirst({
      where: { companyNameNorm, city: { equals: r.city, mode: "insensitive" } },
    });

  if (!existant) {
    await (await prismaOrg()).db.leadEntreprise.create({
      data: {
        organizationId: await getOrgId(),
        companyName,
        companyNameNorm,
        legalName: r.legalName ?? null,
        neq: r.neq ?? null,
        rbqLicense: r.rbqLicense ?? null,
        rbqSubcategories: r.rbqSubcategories ?? [],
        phone: r.phone ?? null,
        email: r.email ?? null,
        website: r.website ?? null,
        address: r.address ?? null,
        city: r.city ?? null,
        region: r.region ?? null,
        postalCode: r.postalCode ?? null,
        source: r.source,
      },
    });
    return "cree";
  }

  // Fusion : ne remplir QUE les champs manquants; union des sous-catégories.
  const data: Prisma.LeadEntrepriseUpdateInput = { scrapedAt: new Date() };
  if (!existant.legalName && r.legalName) data.legalName = r.legalName;
  if (!existant.neq && r.neq) data.neq = r.neq;
  if (!existant.rbqLicense && r.rbqLicense) data.rbqLicense = r.rbqLicense;
  if (!existant.phone && r.phone) data.phone = r.phone;
  if (!existant.email && r.email) data.email = r.email;
  if (!existant.website && r.website) data.website = r.website;
  if (!existant.address && r.address) data.address = r.address;
  if (!existant.city && r.city) data.city = r.city;
  if (!existant.region && r.region) data.region = r.region;
  if (!existant.postalCode && r.postalCode) data.postalCode = r.postalCode;
  if (r.rbqSubcategories?.length) {
    const union = Array.from(new Set([...existant.rbqSubcategories, ...r.rbqSubcategories]));
    if (union.length !== existant.rbqSubcategories.length) data.rbqSubcategories = union;
  }
  await (await prismaOrg()).db.leadEntreprise.update({ where: { id: existant.id }, data });
  return "fusionne";
}
