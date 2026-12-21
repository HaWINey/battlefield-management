/**
 * Assistants marketing IA — quatre rôles spécialisés (stratège pub, stratège
 * contenu, gardien de marque, analyste marketing) branchés sur OpenRouter
 * (getAnalystLlm) avec un portrait marketing chiffré injecté en contexte,
 * même patron que lib/analyst.ts.
 */

import { prismaOrg } from "@/lib/organisation/db";
import { getAnalystLlm, type LlmMessage } from "@/lib/llm";
import { getIdentite } from "@/lib/organisation/parametres";
import { consigneTon } from "@/lib/marque/marque";
import { entrepriseEnMots, type IdentiteConsigne } from "@/lib/organisation/voix";
import { getBrandProfile } from "@/lib/marketing/brand";

export type MarketingRole = "pub" | "contenu" | "marque" | "analyste";

export interface MarketingTurn {
  role: "user" | "assistant";
  content: string;
}

// Exemple : texte d'origine ; autre organisation : sans les métiers, la région ni les couleurs de Exemple.
const contexte = (identite: IdentiteConsigne) => identite.marque.operatrice
  ? `Tu travailles pour ${identite.nom}, compagnie d'aménagement paysager,
d'excavation et de pavage de la région de Lévis/Québec. Clientèle résidentielle.
Saisonnalité québécoise : pavage et aménagement d'avril à novembre, déneigement
et planification l'hiver, pic de demandes au printemps.`
  : `Tu travailles pour ${entrepriseEnMots(identite)}.`;

const base = (identite: IdentiteConsigne) => `${contexte(identite)}

Règles communes :
- Réponds en français québécois, direct et concret.
- Respecte le profil de marque fourni (ton, valeurs, interdits). JAMAIS de prix
  dans un texto, une publication sociale ou un courriel.
- Appuie-toi sur les chiffres fournis; n'invente jamais de données.
- Sois bref : puces courtes, recommandations priorisées par impact.`;

export const rolePrompts = (identite: IdentiteConsigne): Record<MarketingRole, string> => {
  const BASE = base(identite);
  const orgOp = identite.marque.operatrice;
  return {
  pub: `${BASE}

Ton rôle : STRATÈGE PUBLICITAIRE (Meta et Google Ads).
- Propose des stratégies de campagnes, des audiences et des variantes de textes
  publicitaires adaptées ${orgOp ? `aux saisons québécoises et aux services (pavé, muret,
  excavation, terrassement)` : "à la saison et aux services de l'entreprise"}.
- Quand on te demande du texte d'annonce, donne 3-5 variantes : accroche,
  texte principal, appel à l'action.
- Analyse les métriques fournies (dépense, clics, leads, CPL) avant de
  recommander des changements de budget ou de ciblage.`,
  contenu: `${BASE}

Ton rôle : STRATÈGE DE CONTENU ORGANIQUE.
- Propose des idées de publications Facebook/Instagram/Google Business :
  avant/après de chantiers, conseils saisonniers, coulisses d'équipe.
- Utilise les projets récents fournis comme matière première (avant/après).
- Structure tes propositions : titre, plateforme, texte prêt à publier,
  suggestions de hashtags, meilleur moment de publication.
- Pense calendrier : étale les idées sur les semaines à venir selon la saison.`,
  marque: `${BASE}

Ton rôle : GARDIEN DE LA MARQUE.
- Tu veilles à la cohérence de l'identité : logo, couleurs, typographie, ton.
- Quand on te soumet un texte ou une idée, vérifie l'alignement avec le profil
  de marque et propose une version corrigée si nécessaire.
- Tu peux proposer des évolutions d'identité (slogan, déclinaisons du logo${orgOp ? ` BM/
  Exemple, gabarits de publications) en restant fidèle aux couleurs rose/magenta.` : `,
  gabarits de publications) en restant fidèle aux couleurs de la marque.`}
- Formule des lignes directrices claires et réutilisables.`,
  analyste: `${BASE}

Ton rôle : ANALYSTE MARKETING.
- Tu croises les dépenses publicitaires avec les leads et ventes du CRM :
  coût par lead par plateforme, sources de leads qui convertissent en devis
  signés, retour sur investissement estimé.
- Signale les campagnes qui sous-performent et celles à amplifier.
- Termine toujours par les 3 actions marketing prioritaires de la semaine.`,
  };
};

async function buildMarketingSnapshot(): Promise<string> {
  const now = new Date();
  const d30 = new Date(now.getTime() - 30 * 86_400_000);
  const d90 = new Date(now.getTime() - 90 * 86_400_000);

  const [insights, leadsParSource, leadsGagnes, projetsRecents, postsPlanifies, brand] =
    await Promise.all([
      (await prismaOrg()).db.adInsight.findMany({
        where: { date: { gte: d30 } },
        select: {
          platform: true,
          campaignName: true,
          spend: true,
          impressions: true,
          clicks: true,
          leads: true,
        },
      }),
      (await prismaOrg()).db.lead.groupBy({
        by: ["source"],
        where: { createdAt: { gte: d90 } },
        _count: { _all: true },
      }),
      (await prismaOrg()).db.lead.count({ where: { stage: "GAGNE", updatedAt: { gte: d90 } } }),
      (await prismaOrg()).db.project.findMany({
        where: { status: { in: ["EN_COURS", "TERMINE"] } },
        orderBy: { updatedAt: "desc" },
        take: 8,
        select: { name: true, city: true, status: true, secteur: true },
      }),
      (await prismaOrg()).db.contentPost.findMany({
        where: { statut: { in: ["BROUILLON", "PLANIFIE"] } },
        orderBy: { datePrevue: "asc" },
        take: 10,
        select: { titre: true, plateforme: true, statut: true, datePrevue: true },
      }),
      getBrandProfile(),
    ]);

  // Agrégat par plateforme + campagne (30 derniers jours).
  const parCampagne = new Map<
    string,
    { plateforme: string; campagne: string; depense: number; impressions: number; clics: number; leads: number }
  >();
  for (const i of insights) {
    const k = `${i.platform}:${i.campaignName}`;
    const agg = parCampagne.get(k) ?? {
      plateforme: i.platform,
      campagne: i.campaignName,
      depense: 0,
      impressions: 0,
      clics: 0,
      leads: 0,
    };
    agg.depense += Number(i.spend);
    agg.impressions += i.impressions;
    agg.clics += i.clicks;
    agg.leads += i.leads;
    parCampagne.set(k, agg);
  }
  const campagnes = [...parCampagne.values()]
    .sort((a, b) => b.depense - a.depense)
    .map((c) => ({
      ...c,
      depense: Math.round(c.depense * 100) / 100,
      cpl: c.leads > 0 ? Math.round((c.depense / c.leads) * 100) / 100 : null,
    }));

  return JSON.stringify(
    {
      date: now.toISOString().slice(0, 10),
      profilMarque: brand,
      pub30Jours: {
        campagnes,
        totalDepense: Math.round(campagnes.reduce((s, c) => s + c.depense, 0) * 100) / 100,
        totalLeads: campagnes.reduce((s, c) => s + c.leads, 0),
        note: campagnes.length === 0 ? "Aucune donnée synchronisée — lancer la synchronisation Meta/Google." : undefined,
      },
      leads90Jours: {
        parSource: leadsParSource.map((l) => ({ source: l.source ?? "INCONNUE", nombre: l._count._all })),
        gagnes: leadsGagnes,
      },
      projetsRecents: projetsRecents.map((p) => ({
        nom: p.name,
        ville: p.city,
        statut: p.status,
        secteur: p.secteur,
      })),
      contenuPlanifie: postsPlanifies.map((p) => ({
        titre: p.titre,
        plateforme: p.plateforme,
        statut: p.statut,
        date: p.datePrevue?.toISOString().slice(0, 10) ?? null,
      })),
    },
    null,
    1,
  );
}

const DEFAULT_QUESTIONS: Record<MarketingRole, string> = {
  pub: "Analyse les campagnes en cours et propose la stratégie publicitaire du mois à venir.",
  contenu: "Propose un calendrier de contenu pour les 2 prochaines semaines à partir des projets récents.",
  marque: "Évalue la cohérence actuelle de la marque et propose 5 lignes directrices prioritaires.",
  analyste: "Dresse le portrait marketing : coût par lead, sources qui convertissent, et les 3 actions de la semaine.",
};

export async function askMarketing(
  role: MarketingRole,
  question: string,
  history: MarketingTurn[] = [],
): Promise<string> {
  const snapshot = await buildMarketingSnapshot();
  const q = question.trim() || DEFAULT_QUESTIONS[role];

  const messages: LlmMessage[] = [
    {
      role: "user",
      content: `Voici le portrait marketing à jour de la compagnie :\n\`\`\`json\n${snapshot}\n\`\`\``,
    },
    { role: "assistant", content: "Bien reçu, j'ai le portrait marketing complet. Quelle est ta question?" },
    ...history.slice(-8).map((t) => ({ role: t.role, content: t.content })),
    { role: "user" as const, content: q },
  ];

  return getAnalystLlm().complete({
    system: await (async () => { const id = await getIdentite(); return rolePrompts(id)[role] + consigneTon(id.marque); })(),
    messages,
    temperature: role === "analyste" ? 0.3 : 0.6,
    maxTokens: 1400,
  });
}
