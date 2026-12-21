"use server";
import type { ResultatEstimation } from "@/lib/estimate/types";
import { action } from "@/server/action";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { requireRole } from "@/lib/session";
import { buildSoumissionDraft, buildCourriel, type SoumissionDraft } from "@/lib/soumission-ai";
import { estimerSoumission, modifierEstimation, type EstimationDetail } from "@/lib/soumission-estimate";
import { messageErreurIa } from "@/lib/llm";
import { getIdentite } from "@/lib/organisation/parametres";
import type { TypeSoumissionValeur } from "@/lib/soumission-types";

import { fusionnerLead, genererSoumissionPour, regenererSoumissionPour, type GenerationResult } from "@/lib/soumission-generation";

export const analyserSoumission = action({ nom: "devis.ia.analyserSoumission", roles: ["SUPERADMIN", "ADMIN", "OFFICE"] }, () => async (_user, input: string, directives?: string, leadId?: string | null): Promise<{ ok: boolean; error?: string; draft?: SoumissionDraft; courriel?: string }> => {
  if (!process.env.OPENROUTER_API_KEY) return { ok: false, error: "OPENROUTER_API_KEY non configurée." };
  if (input.trim().length < 20) return { ok: false, error: "Colle l'extrait Excel ou décris la soumission (client + options + prix)." };
  try {
    const draft = await buildSoumissionDraft(input, directives);
    await fusionnerLead(draft, leadId);
    draft.avertissements = draft.avertissements.filter(
      (a) => !(a.includes("Nom du client manquant") && draft.client.nom),
    );
    return { ok: true, draft, courriel: buildCourriel(await getIdentite(), draft) };
  } catch (e) {
    return { ok: false, error: messageErreurIa(e, "l'analyse de soumission IA").slice(0, 300) };
  }
});

/** Mode ESTIMATION : l'IA monte les prix (coût interne × markup (1,30)) depuis une description. */
export const estimerSoumissionAction = action({ nom: "devis.ia.estimerSoumissionAction", roles: ["SUPERADMIN", "ADMIN", "OFFICE"] }, () => async (_user, description: string, directives?: string, leadId?: string | null, typeSoumission?: string | null): Promise<{ ok: boolean; error?: string; draft?: SoumissionDraft; details?: EstimationDetail[]; markup?: number; questions?: string[]; courriel?: string }> => {
  if (!process.env.OPENROUTER_API_KEY) return { ok: false, error: "OPENROUTER_API_KEY non configurée." };
  if (description.trim().length < 15) {
    return { ok: false, error: "Décris le projet (travaux, dimensions, accès, gamme de pavé…)." };
  }
  try {
    // Le type choisi dans le formulaire fixe le taux de frais fixes écrit dans chaque option.
    const { draft, details, markup, questions } = await estimerSoumission(description, directives, typeSoumission);
    await fusionnerLead(draft, leadId);
    return { ok: true, draft, details, markup, questions, courriel: buildCourriel(await getIdentite(), draft) };
  } catch (e) {
    return { ok: false, error: messageErreurIa(e, "l'estimation de coûts").slice(0, 300) };
  }
});

/** Modification du brouillon par l'IA (« enlève l'option 2, ajoute du drainage… »). */
export const modifierSoumissionAction = action({ nom: "devis.ia.modifierSoumissionAction", roles: ["SUPERADMIN", "ADMIN", "OFFICE"] }, () => async (_user, draft: SoumissionDraft, details: EstimationDetail[], instruction: string, markup: number, typeSoumission?: string | null): Promise<{ ok: boolean; error?: string; draft?: SoumissionDraft; details?: EstimationDetail[]; questions?: string[]; courriel?: string }> => {
  if (!process.env.OPENROUTER_API_KEY) return { ok: false, error: "OPENROUTER_API_KEY non configurée." };
  if (instruction.trim().length < 5) return { ok: false, error: "Décris la modification voulue." };
  try {
    const res = await modifierEstimation(draft, details, instruction, markup, typeSoumission);
    return { ok: true, draft: res.draft, details: res.details, questions: res.questions, courriel: buildCourriel(await getIdentite(), res.draft) };
  } catch (e) {
    return { ok: false, error: messageErreurIa(e, "la modification de l'estimation").slice(0, 300) };
  }
});

export type { GenerationResult } from "@/lib/soumission-generation";

/** Génère DOCX + PDF, archive en Documents, crée le devis CRM (avec lignes). */
export const genererSoumission = action({ nom: "devis.ia.genererSoumission", roles: ["SUPERADMIN", "ADMIN", "OFFICE"] }, () => async (user, draft: SoumissionDraft, leadId?: string | null, details?: EstimationDetail[] | null, markup?: number, typeSoumission: TypeSoumissionValeur = "EXTERIEUR"): Promise<GenerationResult> =>
  genererSoumissionPour(user, draft, leadId, details, markup, typeSoumission));

/** RÉGÉNÈRE une soumission existante (même numéro, même lien de signature). */
export const regenererSoumission = action({ nom: "devis.ia.regenererSoumission", roles: ["SUPERADMIN", "ADMIN", "OFFICE"] }, () => async (user, quoteId: string, draft: SoumissionDraft, details?: EstimationDetail[] | null, markup?: number, typeSoumission: TypeSoumissionValeur = "EXTERIEUR"): Promise<GenerationResult> =>
  regenererSoumissionPour(user, quoteId, draft, details, markup, typeSoumission));

/**
 * Crée le projet + le diagramme de Gantt depuis la soumission estimée :
 * une tâche par option (durée = jours estimés), en séquence à partir du
 * prochain lundi. Le Gantt devient le RAPPORT du chantier — le pointage réel
 * s'y comparera, et les futures estimations s'ajustent sur ces écarts.
 */
export const creerProjetGantt = action({ nom: "devis.ia.creerProjetGantt", roles: ["SUPERADMIN", "ADMIN", "OFFICE"] }, () => async (_user, quoteId: string, taches?: { titre: string; jours: number }[]): Promise<{ ok: boolean; error?: string; projectId?: string }> => {

  const quote = await (await prismaOrg()).db.quote.findUnique({
    where: { id: quoteId },
    include: { lead: true, client: true },
  });
  if (!quote) return { ok: false, error: "Soumission introuvable." };
  if (quote.projectId) return { ok: false, error: "Un projet existe déjà pour cette soumission." };

  // Module 16 : soumission ACCEPTÉE → le plan complet (tâches datées, liste d'achat, équipement, tâches
  // administratives) vient du service unique startProject. Ce qui suit ne sert plus qu'aux soumissions pas encore signées.
  if (quote.status === "ACCEPTE" && (await (await import("@/lib/projects/sans-soumission")).demarrageActif())) {
    const r = await (await import("@/lib/projects/start")).startProject(quoteId, { mode: "manuel", userId: _user.id });
    if (!r.ok) return { ok: false, error: r.error };
    if (r.etat === "OPTIONS_A_PRECISER") return { ok: false, error: r.message };
    revalidatePath("/projets");
    revalidatePath("/planification");
    return { ok: true, projectId: r.projectId ?? undefined };
  }

  // Estimateur V2 (R28) : plan de projet tiré du calcul (tâches datées et dépendantes, budget, achats, sous-traitants).
  const estimation = await (await prismaOrg()).db.estimate.findUnique({ where: { quoteId }, select: { resultat: true } });
  if (estimation?.resultat) return creerProjetDepuisEstimation(quote, estimation.resultat as unknown as ResultatEstimation);

  // Tâches : fournies, sinon durées d'estimation sauvegardées sur le devis.
  if (!taches?.length) {
    taches = (quote.estimationDetails as { titre: string; jours: number }[] | null) ?? [];
  }
  // Le client a signé un sous-ensemble d'options → ne planifier QUE celles-là.
  const signees = quote.signedOptions as { description: string }[] | null;
  if (signees?.length && taches.length) {
    const retenues = new Set(signees.map((s) => s.description));
    const filtrees = taches.filter((t) => retenues.has(t.titre));
    if (filtrees.length) taches = filtrees;
  }
  if (!taches.length) return { ok: false, error: "Aucune durée estimée sur ce devis — génère-le via la Soumission IA (mode estimation)." };
  const clientId = quote.clientId ?? quote.lead?.clientId ?? null;
  if (!clientId) {
    return {
      ok: false,
      error: "Le lead n'a pas encore de fiche client — convertis-le en client (fiche lead → Convertir), puis reviens créer le projet.",
    };
  }

  // Départ : prochain lundi
  const debut = new Date();
  debut.setHours(0, 0, 0, 0);
  debut.setDate(debut.getDate() + ((8 - debut.getDay()) % 7 || 7));

  const COULEURS = ["#e91e63", "#8b5cf6", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444"];

  const project = await (await prismaOrg()).db.project.create({
    data: {
      organizationId: await getOrgId(),
      name: quote.notes?.replace(/^\[Soumission IA\]\s*/, "").split("—")[0]?.trim() || `Projet ${quote.numero}`,
      clientId,
      leadId: quote.leadId,
      status: "PLANIFIE",
      dateDebut: debut,
      budget: quote.sousTotal,
      address: quote.lead?.address ?? null,
      city: quote.lead?.city ?? null,
      lat: quote.lead?.lat ?? null,
      lng: quote.lead?.lng ?? null,
    },
  });

  // Tâches séquentielles (jours ouvrés, fin de semaine sautée)
  let cursor = new Date(debut);
  const avance = (d: Date, jours: number) => {
    const x = new Date(d);
    let restants = Math.max(1, Math.ceil(jours));
    while (restants > 1) {
      x.setDate(x.getDate() + 1);
      if (x.getDay() !== 0 && x.getDay() !== 6) restants--;
    }
    return x;
  };
  for (let i = 0; i < taches.length; i++) {
    const t = taches[i];
    const dateFin = avance(cursor, t.jours);
    await (await prismaOrg()).db.scheduleTask.create({
      data: {
        organizationId: await getOrgId(),
        projectId: project.id,
        nom: t.titre.slice(0, 120),
        dateDebut: new Date(cursor),
        dateFin,
        dureeJours: Math.max(1, Math.ceil(t.jours)),
        couleur: COULEURS[i % COULEURS.length],
        ordre: i,
      },
    });
    // Prochaine tâche : jour ouvré suivant
    cursor = new Date(dateFin);
    do { cursor.setDate(cursor.getDate() + 1); } while (cursor.getDay() === 0 || cursor.getDay() === 6);
  }

  await (await prismaOrg()).db.quote.update({ where: { id: quoteId }, data: { projectId: project.id } });
  await (await prismaOrg()).db.project.update({ where: { id: project.id }, data: { dateFin: cursor } });

  revalidatePath("/projets");
  revalidatePath("/planification");
  return { ok: true, projectId: project.id };
});

/** R28 — Projet depuis une estimation V2 : seulement les options signées (toutes si rien n'est encore signé). */
async function creerProjetDepuisEstimation(
  quote: Prisma.QuoteGetPayload<{ include: { lead: true; client: true } }>,
  resultat: ResultatEstimation,
): Promise<{ ok: boolean; error?: string; projectId?: string }> {
  const { db } = await prismaOrg();
  const { optionsSignees, planDeProjet } = await import("@/lib/estimate/acceptation");
  const clientId = quote.clientId ?? quote.lead?.clientId ?? null;
  if (!clientId) return { ok: false, error: "Le lead n'a pas encore de fiche client — convertis-le en client (fiche lead → Convertir), puis reviens créer le projet." };
  const signees = optionsSignees(((quote.signedOptions as { description: string }[] | null) ?? []).map((x) => x.description));
  const retenues = signees.length ? signees : resultat.options.map((o) => o.numero);
  const prerequis = Object.fromEntries((await db.workTask.findMany({ select: { code: true, prerequisCodes: true } })).map((t) => [t.code, t.prerequisCodes]));
  const debut = new Date();
  debut.setHours(0, 0, 0, 0);
  debut.setDate(debut.getDate() + ((8 - debut.getDay()) % 7 || 7)); // prochain lundi
  const plan = planDeProjet(resultat, retenues, prerequis, debut);
  if (!plan.taches.length) return { ok: false, error: "Aucune tâche planifiée dans l'estimation." };
  const COULEURS = ["#e91e63", "#8b5cf6", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444"];
  const project = await (await prismaOrg()).db.project.create({
    data: {
      organizationId: await getOrgId(),
      name: quote.notes?.replace(/^\[Soumission IA\]\s*/, "").split("—")[0]?.trim() || `Projet ${quote.numero}`,
      clientId, leadId: quote.leadId, status: "PLANIFIE", dateDebut: debut, dateFin: plan.dateFin, budget: quote.sousTotal,
      address: quote.lead?.address ?? null, city: quote.lead?.city ?? null, lat: quote.lead?.lat ?? null, lng: quote.lead?.lng ?? null,
    },
  });
  const ids = new Map<string, string>();
  for (const [i, t] of plan.taches.entries()) {
    const st = await (await prismaOrg()).db.scheduleTask.create({ data: { organizationId: await getOrgId(), projectId: project.id, nom: t.nom.slice(0, 120), dateDebut: t.dateDebut, dateFin: t.dateFin, dureeJours: t.dureeJours, couleur: COULEURS[(t.option - 1) % COULEURS.length], ordre: i, workTaskCode: t.code, unite: t.unite, quantitePrevue: new Prisma.Decimal(t.quantite), heuresPrevues: new Prisma.Decimal(Math.round(t.heures * 100) / 100) } });
    ids.set(t.cle, st.id);
  }
  for (const t of plan.taches) for (const p of t.predecesseurs) {
    const pred = ids.get(p), succ = ids.get(t.cle);
    if (pred && succ) await (await prismaOrg()).db.taskDependency.create({ data: { organizationId: await getOrgId(), predecessorId: pred, successorId: succ, type: "FS" } });
  }
  // Plus de BudgetItem ici : ils portent maintenant le BUDGET INTERNE par poste (lib/projects/budget.ts) ; le prévu de
  // la soumission se lit directement dans l'estimation (lib/prevu-reel.ts).
  for (const a of plan.achats) {
    await (await prismaOrg()).db.todo.create({ data: { organizationId: await getOrgId(), titre: `🧱 Commander chez ${a.fournisseur} — ${project.name}`.slice(0, 200), description: `Liste d'achat (estimation V2) :\n${a.lignes.map((l) => `• ${l}`).join("\n")}`, priorite: "NORMALE", statut: "A_FAIRE", echeance: a.avant, projectId: project.id } }).catch(() => null);
  }
  for (const s2 of plan.sousTraitants) {
    await (await prismaOrg()).db.todo.create({ data: { organizationId: await getOrgId(), titre: `🔧 Confirmer ${s2.nom} — ${project.name}`.slice(0, 200), description: `Sous-traitance prévue : ${s2.description}. Confirmer la date et le prix.`, priorite: "NORMALE", statut: "A_FAIRE", echeance: s2.pour, projectId: project.id } }).catch(() => null);
  }
  await (await prismaOrg()).db.quote.update({ where: { id: quote.id }, data: { projectId: project.id } });
  revalidatePath("/projets");
  revalidatePath("/planification");
  return { ok: true, projectId: project.id };
}

/** Leads actifs SANS soumission déjà envoyée (pour rattacher une nouvelle soumission). */
export async function getLeadsForSoumission() {
  await requireRole("SUPERADMIN", "ADMIN", "OFFICE");
  return (await prismaOrg()).db.lead.findMany({
    where: {
      archivedAt: null,
      stage: { notIn: ["SOUMISSION", "CORRECTION_SOUMISSION", "GAGNE", "EN_COURS", "FINI", "PERDU"] },
      engagementStatus: { notIn: ["SOUMISSION_ENVOYEE", "GAGNE", "PERDU", "OPT_OUT"] },
    },
    orderBy: { updatedAt: "desc" },
    select: { id: true, title: true },
    take: 150,
  });
}
