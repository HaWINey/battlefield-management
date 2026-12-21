/**
 * Enrichissement IA des leads d'entreprises (prospection B2B) : score de fit
 * ICP (0-100) via OpenRouter (getAnalystLlm), sortie validée Zod. ICP de Exemple :
 * entrepreneurs en construction / paysagement / pavage / excavation au Québec,
 * 1 à 50 employés, actifs. Traité par lots (job ENRICH_LEADS des workers).
 */

import { z } from "zod";
import type { LeadEntreprise } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { getAnalystLlm, extractJson } from "@/lib/llm";
import { enrichirSiteWeb, type InfoWeb } from "@/lib/scrapers/website";

const SYSTEME = `Tu qualifies des entreprises de construction du Québec pour Exemple
Construction (aménagement paysager, excavation, pavage, région Lévis/Québec).

PROFIL CLIENT IDÉAL (ICP) à scorer :
- Entrepreneur en construction, paysagement, pavage, excavation ou terrassement
  au Québec, PME de 1 à 50 employés, active.
- Un partenaire potentiel (sous-traitance, référencement mutuel, débouché
  commercial), PAS un géant national ni une multinationale.

Barème du score de fit (0-100) :
- 80-100 : cœur de cible (paysagement/pavage/excavation/maçonnerie, PME québécoise).
- 50-79 : construction générale ou spécialité connexe, pertinence correcte.
- 20-49 : lien faible (électricité, plomberie pure, hors région).
- 0-19 : hors cible (grande entreprise, hors Québec, secteur sans rapport).

Réponds UNIQUEMENT en JSON strict :
{"score": <0-100>, "notes": "<1-2 phrases, en français>", "segment": "<paysagement|pavage|excavation|construction|maconnerie|autre>"}`;

const sortieSchema = z.object({
  score: z.number().int().min(0).max(100),
  notes: z.string().min(1),
  segment: z.string().min(1),
});
export type EnrichissementIa = z.infer<typeof sortieSchema>;

// Étiquettes lisibles de quelques sous-catégories RBQ fréquentes (contexte IA).
const SOUSCAT_LABEL: Record<string, string> = {
  "1.4": "excavation/terrassement",
  "1.5": "pavage de béton bitumineux",
  "1.6": "ouvrages de voirie",
  "2.2": "structures de béton",
  "2.5": "maçonnerie",
  "3.2": "revêtement extérieur",
  "13.5": "aménagement paysager",
};

export async function enrichirLeadEntreprise(
  lead: LeadEntreprise,
  infoWeb?: InfoWeb,
): Promise<EnrichissementIa> {
  const souscat = lead.rbqSubcategories
    .map((c) => (SOUSCAT_LABEL[c] ? `${c} (${SOUSCAT_LABEL[c]})` : c))
    .join(", ");
  const site = infoWeb?.website ?? lead.website;
  const reseaux = infoWeb
    ? [infoWeb.facebook && "Facebook", infoWeb.instagram && "Instagram", infoWeb.linkedin && "LinkedIn"]
        .filter(Boolean)
        .join(", ")
    : "";
  const llm = getAnalystLlm();
  const reponse = await llm.complete({
    system: SYSTEME,
    json: true,
    temperature: 0.2,
    maxTokens: 400,
    messages: [
      {
        role: "user",
        content:
          `Entreprise : ${lead.companyName}\n` +
          `Nom légal : ${lead.legalName ?? "—"}\n` +
          `Région : ${lead.region ?? "—"} · Ville : ${lead.city ?? "—"}\n` +
          `Sous-catégories RBQ : ${souscat || "—"}\n` +
          `Courriel : ${lead.email ?? "—"} · Site : ${site ?? "—"}\n` +
          `Présence web : ${site ? "site actif" : "aucun site"}${reseaux ? ` · réseaux : ${reseaux}` : ""}\n\n` +
          `Donne le score de fit ICP en JSON.`,
      },
    ],
  });
  const parsed = sortieSchema.safeParse(extractJson<unknown>(reponse));
  if (!parsed.success) throw new Error("Réponse IA invalide");
  return parsed.data;
}

/**
 * Enrichit un lot de leads NEW (défaut 10). Retourne le nombre traité —
 * s'il reste des leads NEW, l'appelant replanifie (batching + rate limit API).
 */
export async function enrichirLotLeads(taille = 10): Promise<{ traites: number; restants: number }> {
  const leads = await (await prismaOrg()).db.leadEntreprise.findMany({
    where: { status: "NEW" },
    orderBy: { createdAt: "asc" },
    take: taille,
  });

  for (const lead of leads) {
    // Enrichissement web (site déduit du courriel + réseaux sociaux) avant l'IA :
    // best-effort, ne bloque jamais le scoring.
    let infoWeb: InfoWeb | undefined;
    try {
      infoWeb = await enrichirSiteWeb({ website: lead.website, email: lead.email });
    } catch {
      infoWeb = undefined;
    }
    try {
      const r = await enrichirLeadEntreprise(lead, infoWeb);
      await (await prismaOrg()).db.leadEntreprise.update({
        where: { id: lead.id },
        data: {
          status: "ENRICHED",
          aiScore: r.score,
          aiNotes: r.notes,
          aiSegment: r.segment,
          website: infoWeb?.website ?? lead.website,
          facebook: infoWeb?.facebook ?? null,
          instagram: infoWeb?.instagram ?? null,
          linkedin: infoWeb?.linkedin ?? null,
          webEnrichedAt: new Date(),
        },
      });
    } catch (e) {
      // Échec ponctuel (rate limit, JSON) : on note et on laisse en NEW pour réessai.
      await (await prismaOrg()).db.leadEntreprise.update({
        where: { id: lead.id },
        data: { aiNotes: `Échec enrichissement : ${(e as Error).message.slice(0, 160)}` },
      });
    }
    // Respiration entre appels API (rate limit).
    await new Promise((res) => setTimeout(res, 600));
  }

  const restants = await (await prismaOrg()).db.leadEntreprise.count({ where: { status: "NEW" } });
  return { traites: leads.length, restants };
}

/**
 * Backfill web (site + réseaux) sur les leads déjà enrichis mais jamais passés
 * par l'enrichissement web (`webEnrichedAt` null). N'appelle PAS l'IA — juste le
 * fetch du site. Traité par lots (job ENRICH_WEBSITES), se replanifie s'il reste.
 */
export async function enrichirLotSitesWeb(taille = 8): Promise<{ traites: number; restants: number }> {
  const leads = await (await prismaOrg()).db.leadEntreprise.findMany({
    where: { webEnrichedAt: null },
    orderBy: { aiScore: "desc" },
    take: taille,
  });

  for (const lead of leads) {
    let infoWeb: InfoWeb | null = null;
    try {
      infoWeb = await enrichirSiteWeb({ website: lead.website, email: lead.email });
    } catch {
      infoWeb = null;
    }
    await (await prismaOrg()).db.leadEntreprise.update({
      where: { id: lead.id },
      data: {
        website: infoWeb?.website ?? lead.website,
        facebook: infoWeb?.facebook ?? null,
        instagram: infoWeb?.instagram ?? null,
        linkedin: infoWeb?.linkedin ?? null,
        webEnrichedAt: new Date(),
      },
    });
    await new Promise((res) => setTimeout(res, 300));
  }

  const restants = await (await prismaOrg()).db.leadEntreprise.count({ where: { webEnrichedAt: null } });
  return { traites: leads.length, restants };
}
