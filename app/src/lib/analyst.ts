/**
 * Analyste d'affaires IA — reçoit un portrait chiffré complet de la compagnie
 * (KPIs + listes courtes concrètes) et répond aux questions du gestionnaire
 * via OpenRouter (getAnalystLlm), indépendamment de l'IA des leads (Jean).
 */

import { prisma } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { getCompanyKpis } from "@/lib/kpi";
import { getAnalystLlm, type LlmMessage } from "@/lib/llm";
import { getIdentite } from "@/lib/organisation/parametres";
import { entrepriseEnMots, type IdentiteConsigne } from "@/lib/organisation/voix";

// Exemple : texte d'origine ; autre organisation : sans les métiers ni la région de Exemple.
export const systeme = (identite: IdentiteConsigne) => `${identite.marque.operatrice
  ? `Tu es l'analyste d'affaires interne de ${identite.nom}, une compagnie
d'aménagement paysager, d'excavation et de pavage de la région de Lévis/Québec.`
  : `Tu es l'analyste d'affaires interne de ${entrepriseEnMots(identite)}.`}
Tu reçois un portrait chiffré (JSON) de la compagnie : leads et ventes, projets,
heures de l'équipe, finances. Réponds en français québécois, de façon directe et
concrète, comme un partenaire d'affaires de confiance.

Règles :
- Appuie chaque constat sur les chiffres fournis; n'invente jamais de données.
- Si une donnée manque ou est nulle, dis-le simplement.
- Donne des recommandations actionnables et priorisées (impact d'abord).
- Montants en dollars canadiens; sois bref : des puces courtes plutôt que des paragraphes.`;

export interface AnalystTurn {
  role: "user" | "assistant";
  content: string;
}

async function buildSnapshot(): Promise<string> {
  const now = new Date();
  const [kpis, projetsEnCours, arTop, derniersLeads] = await Promise.all([
    getCompanyKpis(),
    prismaPourOrg(prisma, await getOrgId()).project.findMany({
      where: { status: "EN_COURS" },
      select: { name: true, dateFin: true, budget: true },
      orderBy: { dateFin: "asc" },
      take: 10,
    }),
    prismaPourOrg(prisma, await getOrgId()).invoice.findMany({
      where: { statut: { in: ["ENVOYEE", "EN_RETARD"] } },
      select: { numero: true, total: true, client: { select: { name: true } }, date: true },
      orderBy: { date: "asc" },
      take: 5,
    }),
    (await prismaOrg()).db.lead.findMany({
      where: { archivedAt: null },
      orderBy: { createdAt: "desc" },
      select: { title: true, engagementStatus: true, qualificationScore: true, source: true },
      take: 8,
    }),
  ]);

  return JSON.stringify(
    {
      date: now.toISOString().slice(0, 10),
      kpis,
      projetsEnCours: projetsEnCours.map((p) => ({
        nom: p.name,
        finPrevue: p.dateFin?.toISOString().slice(0, 10) ?? null,
        budget: p.budget ? Number(p.budget) : null,
      })),
      facturesImpayeesLesPlusAnciennes: arTop.map((f) => ({
        numero: f.numero,
        client: f.client.name,
        total: Number(f.total),
        date: f.date.toISOString().slice(0, 10),
      })),
      derniersLeads: derniersLeads.map((l) => ({
        nom: l.title,
        statut: l.engagementStatus,
        score: l.qualificationScore,
        source: l.source,
      })),
    },
    null,
    1,
  );
}

/**
 * Pose une question à l'analyste (ou génère des insights si question vide).
 * `history` = tours précédents de la conversation (sans le snapshot).
 */
export async function askAnalyst(question: string, history: AnalystTurn[] = []): Promise<string> {
  const snapshot = await buildSnapshot();
  const q = question.trim() ||
    "Génère 5 à 8 insights sur l'état de la compagnie : forces, risques, opportunités, et les 3 actions prioritaires de la semaine.";

  const messages: LlmMessage[] = [
    {
      role: "user",
      content: `Voici le portrait chiffré à jour de la compagnie :\n\`\`\`json\n${snapshot}\n\`\`\``,
    },
    { role: "assistant", content: "Bien reçu, j'ai le portrait complet. Quelle est ta question?" },
    ...history.slice(-8).map((t) => ({ role: t.role, content: t.content })),
    { role: "user" as const, content: q },
  ];

  return getAnalystLlm().complete({
    system: systeme(await getIdentite()),
    messages,
    temperature: 0.4,
    maxTokens: 1200,
  });
}
