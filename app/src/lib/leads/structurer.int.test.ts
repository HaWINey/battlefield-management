import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Demande structurée d'un lead (lib/leads/structurer.ts) — base JETABLE (scripts/tests-integration.sh ; RLS_APP=1 = crm_app).
 * Chaque écriture reste dans l'organisation du lead ; le job IA porte l'organisation du lead ; une autre organisation
 * ne peut ni lire ni structurer le lead. L'IA est simulée (aucun appel réseau).
 */
const { appelIa } = vi.hoisted(() => ({ appelIa: vi.fn(async () => ({
  contenu: JSON.stringify({ typeTravaux: "Réfection de toiture", resume: "Refaire la toiture avant l'hiver.", budget: "12 000 $", echeance: "Avant l'hiver", adresse: "99 rue Inventée", sollicitation: false }),
  finishReason: "stop",
  coutUsd: 0.0015,
  jetons: { entree: 600, sortie: 150 },
  appelsOutils: [],
})) }));
vi.mock("@/lib/llm", async (orig) => ({ ...(await orig<typeof import("@/lib/llm")>()), appelOpenRouterChat: appelIa }));

import type { ScheduledJob } from "@prisma/client";
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { structurerLead, traiterStructurerLead, TYPE_JOB_STRUCTURER } from "./structurer";
import { lireDetails } from "./details";

const A = "org_principale";
const B = `org_details_${Date.now()}`;
let leadMetaB = "";
let leadTexteB = "";
let leadA = "";

const TEXTE = "Bonjour, je voudrais faire refaire la toiture de ma maison avant l'hiver, mon budget est d'environ 12 000 $. Vous pouvez m'écrire par courriel.";

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement.");
  await prismaPlateforme.organization.upsert({ where: { id: A }, update: {}, create: { id: A, nom: "Exemple (test)", estOperateur: true } });
  await prismaPlateforme.organization.create({ data: { id: B, nom: "Entreprise B (test details)" } });
  const dbB = prismaPourOrg(prisma, B);
  leadMetaB = (
    await dbB.lead.create({
      data: {
        organizationId: B, title: "Lead Meta B", source: "PUBLICITE", description: "texte brut Meta",
        qualificationData: { meta_leadgen_id: "1", meta_platform: "fb", meta_reponses: { "quel_est_votre_budget?": "moins_de_20_000_$", "quand_commencer?": "d'ici_3_mois" } },
      },
    })
  ).id;
  leadTexteB = (await dbB.lead.create({ data: { organizationId: B, title: "Lead texte B", source: "EMAIL", description: TEXTE } })).id;
  leadA = (await prismaPourOrg(prisma, A).lead.create({ data: { organizationId: A, title: "Lead Exemple details", source: "WEB", description: "Services : Cuisine\nBudget : Moins de 15 000 $" } })).id;
});

afterAll(async () => {
  for (const o of [A, B]) await prismaPourOrg(prisma, o).scheduledJob.deleteMany({ where: { organizationId: o, type: TYPE_JOB_STRUCTURER } });
  await prismaPourOrg(prisma, A).lead.deleteMany({ where: { id: leadA } });
  await prismaPlateforme.organization.deleteMany({ where: { id: B } });
  await prisma.$disconnect();
  await prismaPlateforme.$disconnect();
});

describe("structuration à l'arrivée, par organisation", () => {
  it("formulaire Meta : details rangés tout de suite, sans job IA", async () => {
    expect(await avecOrganisation(B, () => structurerLead(leadMetaB))).toBe("formulaire");
    const l = await prismaPourOrg(prisma, B).lead.findUnique({ where: { id: leadMetaB } });
    expect(lireDetails(l?.details)).toMatchObject({ origine: "meta", budget: "Moins de 20 000 $", echeance: "D'ici 3 mois" });
    expect(l?.description).toBe("texte brut Meta"); // texte d'origine intact
  });

  it("texte libre : job IA dans l'organisation du lead, un seul même si on rappelle", async () => {
    expect(await avecOrganisation(B, () => structurerLead(leadTexteB))).toBe("ia-planifiee");
    await avecOrganisation(B, () => structurerLead(leadTexteB));
    const jobs = await prismaPourOrg(prisma, B).scheduledJob.findMany({ where: { type: TYPE_JOB_STRUCTURER, payload: { path: ["leadId"], equals: leadTexteB } } });
    expect(jobs).toHaveLength(1);
    expect(jobs[0].organizationId).toBe(B);
  });

  it("le job lit le texte par l'IA, filtre l'invention, garde l'organisation", async () => {
    const job = (await prismaPourOrg(prisma, B).scheduledJob.findFirst({ where: { type: TYPE_JOB_STRUCTURER, payload: { path: ["leadId"], equals: leadTexteB } } })) as ScheduledJob;
    await avecOrganisation(B, () => traiterStructurerLead(job));
    const d = lireDetails((await prismaPourOrg(prisma, B).lead.findUnique({ where: { id: leadTexteB } }))?.details);
    expect(d).toMatchObject({ methode: "ia", typeTravaux: "Réfection de toiture", budget: "12 000 $", echeance: "Avant l'hiver" });
    expect(d?.adresse).toBeUndefined(); // « 99 » absent du texte : retiré
    // Idempotent : même description déjà lue par l'IA → aucun nouvel appel.
    const n = appelIa.mock.calls.length;
    await avecOrganisation(B, () => traiterStructurerLead(job));
    expect(appelIa.mock.calls.length).toBe(n);
  });

  it("Exemple ne voit ni ne structure le lead de B ; B ne touche pas au lead de Exemple", async () => {
    expect(await avecOrganisation(A, () => structurerLead(leadTexteB))).toBe("rien");
    expect(await avecOrganisation(B, () => structurerLead(leadA))).toBe("rien");
    expect((await prismaPourOrg(prisma, A).lead.findUnique({ where: { id: leadA } }))?.details).toBeNull();
    expect(await avecOrganisation(A, () => structurerLead(leadA))).toBe("formulaire");
    expect(lireDetails((await prismaPourOrg(prisma, A).lead.findUnique({ where: { id: leadA } }))?.details)?.budget).toBe("Moins de 15 000 $");
  });
});
