"use server";

import { action } from "@/server/action";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { requireRole } from "@/lib/session";
import { recordAudit } from "@/lib/audit";
import { planifierEnvoiCampagne, corpsHtml, personnaliser, dateRelanceCampagne } from "@/lib/actions/campagne";
import { getIdentite } from "@/lib/organisation/parametres";
import { sendEmail } from "@/lib/gmail";
import { refusDestinataireTest } from "@/lib/envoi/destinataire-test";
import { messageErreurIa } from "@/lib/llm";
import {
  genererCourrielCampagne,
  analyserCampagneIa,
  type CourrielCampagneIa,
  type AnalyseCampagneIa,
} from "@/lib/campagne-ai";

interface ActionResult {
  ok: boolean;
  error?: string;
  id?: string;
}

export interface AudienceCriteres {
  anciensClients: boolean; // clients avec au moins un projet terminé
  tousClients: boolean;
  sousTraitants: boolean;
  specialite?: string; // filtre optionnel sur les sous-traitants
  referenceurs: boolean; // partenaires de référencement (courtiers…)
  typeReferenceur?: string; // filtre optionnel sur le type de référenceur
  /** Contacts choisis un par un dans « Ventes & partenaires » (s'ajoutent aux cases ci-dessus). */
  selection?: { type: "rbq" | "partenaire" | "soustraitant"; id: string }[];
}

interface Destinataire {
  nom: string;
  email: string;
  clientId?: string;
  sousTraitantId?: string;
  referrerId?: string;
}

/** Construit la liste des destinataires (dédupliquée, désabonnés exclus). */
async function batirAudience(c: AudienceCriteres): Promise<Destinataire[]> {
  const parEmail = new Map<string, Destinataire>();

  if (c.tousClients || c.anciensClients) {
    const clients = await (await prismaOrg()).db.client.findMany({
      where: {
        email: { not: null },
        emailOptOut: false,
        ...(c.tousClients ? {} : { projects: { some: { status: "TERMINE" } } }),
      },
      select: { id: true, name: true, email: true },
    });
    for (const cl of clients) {
      parEmail.set(cl.email!.toLowerCase(), { nom: cl.name, email: cl.email!, clientId: cl.id });
    }
  }

  if (c.sousTraitants) {
    const sts = await (await prismaOrg()).db.sousTraitant.findMany({
      where: {
        email: { not: null },
        emailOptOut: false,
        statut: { not: "INACTIF" },
        ...(c.specialite ? { specialite: c.specialite } : {}),
      },
      select: { id: true, nom: true, email: true },
    });
    for (const st of sts) {
      const cle = st.email!.toLowerCase();
      if (!parEmail.has(cle)) {
        parEmail.set(cle, { nom: st.nom, email: st.email!, sousTraitantId: st.id });
      }
    }
  }

  if (c.referenceurs) {
    const refs = await (await prismaOrg()).db.referrer.findMany({
      where: {
        email: { not: null },
        emailOptOut: false,
        statut: { not: "INACTIF" },
        ...(c.typeReferenceur ? { type: c.typeReferenceur } : {}),
      },
      select: { id: true, nom: true, email: true },
    });
    for (const r of refs) {
      const cle = r.email!.toLowerCase();
      if (!parEmail.has(cle)) {
        parEmail.set(cle, { nom: r.nom, email: r.email!, referrerId: r.id });
      }
    }
  }

  if (c.selection?.length) {
    const ids = (t: string) => c.selection!.filter((x) => x.type === t).map((x) => x.id).slice(0, 5000);
    const [refs, sts, rbq] = await Promise.all([
      (await prismaOrg()).db.referrer.findMany({
        where: { id: { in: ids("partenaire") }, email: { not: null }, emailOptOut: false, statut: { not: "INACTIF" } },
        select: { id: true, nom: true, email: true },
      }),
      (await prismaOrg()).db.sousTraitant.findMany({
        where: { id: { in: ids("soustraitant") }, email: { not: null }, emailOptOut: false, statut: { not: "INACTIF" } },
        select: { id: true, nom: true, email: true },
      }),
      // Entreprises RBQ : pas de case « désabonné » en base → un désabonnement les passe « Rejeté »
      // (exclureDestinataire), et un rejeté n'est jamais ciblé.
      (await prismaOrg()).db.leadEntreprise.findMany({
        where: { id: { in: ids("rbq") }, email: { not: null }, status: { not: "REJECTED" } },
        select: { companyName: true, email: true },
      }),
    ]);
    const ajouter = (d: Destinataire) => {
      const cle = d.email.trim().toLowerCase();
      if (!parEmail.has(cle)) parEmail.set(cle, d);
    };
    refs.forEach((r) => ajouter({ nom: r.nom, email: r.email!, referrerId: r.id }));
    sts.forEach((r) => ajouter({ nom: r.nom, email: r.email!, sousTraitantId: r.id }));
    rbq.forEach((r) => ajouter({ nom: r.companyName, email: r.email! }));
  }

  return Array.from(parEmail.values());
}

/** Aperçu du nombre de destinataires pour les critères choisis. */
export async function previewAudience(c: AudienceCriteres): Promise<{ total: number }> {
  await requireRole("ADMIN", "OFFICE");
  const audience = await batirAudience(c);
  return { total: audience.length };
}

const campagneSchema = z.object({
  nom: z.string().trim().min(1, "Le nom est requis"),
  objectif: z.string().trim().optional(),
  sujet: z.string().trim().min(1, "Le sujet est requis"),
  corps: z.string().trim().min(1, "Le message est requis"),
  estHtml: z.boolean().optional(),
  relanceJours: z.number().int().min(1).max(60).optional(),
  relanceSujet: z.string().trim().optional(),
  relanceCorps: z.string().trim().optional(),
});

export const createCampagne = action({ nom: "campagnes.createCampagne", roles: ["ADMIN", "OFFICE"] }, () => async (user, data: z.infer<typeof campagneSchema>, criteres: AudienceCriteres): Promise<ActionResult> => {
  const parsed = campagneSchema.safeParse(data);
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Données invalides" };
  const d = parsed.data;

  const audience = await batirAudience(criteres);
  if (audience.length === 0)
    return { ok: false, error: "Aucun destinataire avec courriel pour ces critères." };

  const orgCampagne = await getOrgId();
  const campagne = await (await prismaOrg()).db.campagne.create({
    data: {
      organizationId: orgCampagne,
      nom: d.nom,
      objectif: d.objectif || null,
      sujet: d.sujet,
      corps: d.corps,
      estHtml: d.estHtml ?? false,
      relanceJours: d.relanceJours ?? null,
      relanceSujet: d.relanceSujet || null,
      relanceCorps: d.relanceCorps || null,
      createdById: user.id,
      destinataires: {
        create: audience.map((a) => ({
          organizationId: orgCampagne,
          nom: a.nom,
          email: a.email,
          clientId: a.clientId ?? null,
          sousTraitantId: a.sousTraitantId ?? null,
          referrerId: a.referrerId ?? null,
        })),
      },
    },
  });

  revalidatePath("/campagnes");
  return { ok: true, id: campagne.id };
});

/**
 * Modifie un brouillon de campagne (contenu : nom, objectif, sujet, corps,
 * HTML, relance). L'audience/les destinataires ne changent pas ici. Interdit
 * une fois la campagne lancée/planifiée/terminée.
 */
export const updateCampagne = action({ nom: "campagnes.updateCampagne", roles: ["ADMIN", "OFFICE"] }, () => async (_user, id: string, data: z.infer<typeof campagneSchema>): Promise<ActionResult> => {
  const parsed = campagneSchema.safeParse(data);
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Données invalides" };
  const d = parsed.data;
  const campagne = await (await prismaOrg()).db.campagne.findUnique({ where: { id }, select: { statut: true } });
  if (!campagne) return { ok: false, error: "Campagne introuvable" };
  if (campagne.statut !== "BROUILLON")
    return { ok: false, error: "Seul un brouillon peut être modifié (celle-ci est déjà lancée ou planifiée)." };
  await (await prismaOrg()).db.campagne.update({
    where: { id },
    data: {
      nom: d.nom,
      objectif: d.objectif || null,
      sujet: d.sujet,
      corps: d.corps,
      estHtml: d.estHtml ?? false,
      relanceJours: d.relanceJours ?? null,
      relanceSujet: d.relanceSujet || null,
      relanceCorps: d.relanceCorps || null,
    },
  });
  revalidatePath("/campagnes");
  revalidatePath(`/campagnes/${id}`);
  return { ok: true, id };
});

const testSchema = z.object({
  email: z.string().trim().email("Adresse courriel invalide"),
  sujet: z.string().trim().min(1, "Le sujet est requis"),
  corps: z.string().trim().min(1, "Le message est requis"),
  estHtml: z.boolean().optional(),
});

/**
 * Envoie un courriel de TEST du brouillon (contenu courant) à l'adresse choisie,
 * rendu exactement comme le vrai envoi (perso {prenom}/{nom} + pied CASL). Sujet
 * préfixé « [TEST] ». N'affecte pas les destinataires ni le statut.
 * Classé INTERNE (hors garde d'envoi) : il ne part qu'à l'utilisateur connecté ou à un utilisateur actif de
 * l'organisation (lib/envoi/destinataire-test.ts), jamais à un client.
 */
export const envoyerTestCampagne = action({ nom: "campagnes.envoyerTestCampagne", roles: ["ADMIN", "OFFICE"] }, () => async (user, input: {
  email: string;
  sujet: string;
  corps: string;
  estHtml?: boolean;
}): Promise<ActionResult> => {
  const parsed = testSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Données invalides" };
  const { email, sujet, corps, estHtml } = parsed.data;
  const refus = await refusDestinataireTest(email, user);
  if (refus) return { ok: false, error: refus };
  const nomExemple = "Marie Tremblay"; // destinataire exemple pour visualiser la perso
  try {
    await sendEmail({
      to: email,
      subject: `[TEST] ${personnaliser(sujet, nomExemple)}`,
      html:
        `<div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:8px;padding:8px 12px;margin-bottom:16px;font-family:Arial,sans-serif;font-size:12px;color:#9a3412">` +
        `Courriel de TEST — aperçu avec un destinataire exemple (${nomExemple}). Le vrai envoi personnalise chaque destinataire.` +
        `</div>` +
        corpsHtml(await getIdentite(), corps, nomExemple, estHtml ?? false),
      envoi: { categorie: "INTERNE", source: "courriel de test d'une campagne" },
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: `Échec de l'envoi : ${(e as Error).message.slice(0, 160)}` };
  }
});

/**
 * Lance l'envoi (par lots, via les workers — étalé ~16 courriels/min).
 * Si `envoiAtIso` est fourni et dans le futur, la campagne est PLANIFIÉE : le
 * job démarre à cette date/heure exacte. Sinon l'envoi démarre immédiatement.
 */
export const lancerCampagne = action({ nom: "campagnes.lancerCampagne", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, envoiAtIso?: string | null): Promise<ActionResult> => {
  const campagne = await (await prismaOrg()).db.campagne.findUnique({
    where: { id },
    include: { _count: { select: { destinataires: true } } },
  });
  if (!campagne) return { ok: false, error: "Campagne introuvable" };
  if (campagne.statut !== "BROUILLON") return { ok: false, error: "Cette campagne est déjà lancée ou planifiée." };

  const maintenant = new Date();
  let envoiAt: Date | null = null;
  if (envoiAtIso) {
    const d = new Date(envoiAtIso);
    if (isNaN(d.getTime())) return { ok: false, error: "Date d'envoi invalide." };
    // Marge de 30 s : au-delà on considère « planifié », sinon « immédiat ».
    if (d.getTime() > maintenant.getTime() + 30_000) envoiAt = d;
  }

  if (envoiAt) {
    await (await prismaOrg()).db.campagne.update({
      where: { id },
      data: { statut: "PLANIFIEE", envoiPlanifieAt: envoiAt, lanceeAt: null },
    });
    await planifierEnvoiCampagne(id, "ENVOI", envoiAt);
  } else {
    await (await prismaOrg()).db.campagne.update({
      where: { id },
      data: { statut: "EN_COURS", lanceeAt: maintenant, envoiPlanifieAt: null },
    });
    await planifierEnvoiCampagne(id, "ENVOI", maintenant);
  }
  await recordAudit({
    entityType: "CAMPAGNE",
    entityId: id,
    action: "CREATE",
    user,
    summary: envoiAt
      ? `Campagne « ${campagne.nom} » planifiée pour le ${envoiAt.toLocaleString("fr-CA")} (${campagne._count.destinataires} destinataires)`
      : `Campagne courriel « ${campagne.nom} » lancée (${campagne._count.destinataires} destinataires)`,
  });
  revalidatePath("/campagnes");
  revalidatePath(`/campagnes/${id}`);
  return { ok: true, id };
});

/** Annule un envoi planifié : la campagne revient en BROUILLON, le job est annulé. */
export const annulerPlanification = action({ nom: "campagnes.annulerPlanification", roles: ["ADMIN", "OFFICE"] }, () => async (_user, id: string): Promise<ActionResult> => {
  const campagne = await (await prismaOrg()).db.campagne.findUnique({ where: { id }, select: { statut: true } });
  if (!campagne) return { ok: false, error: "Introuvable" };
  if (campagne.statut !== "PLANIFIEE") return { ok: false, error: "Cette campagne n'est pas en attente d'envoi planifié." };
  await (await prismaOrg()).db.scheduledJob.updateMany({
    where: { type: "CAMPAGNE", status: "PENDING", payload: { path: ["campagneId"], equals: id } },
    data: { status: "CANCELLED" },
  });
  await (await prismaOrg()).db.campagne.update({ where: { id }, data: { statut: "BROUILLON", envoiPlanifieAt: null } });
  revalidatePath("/campagnes");
  revalidatePath(`/campagnes/${id}`);
  return { ok: true, id };
});

/**
 * Exclut un destinataire (plus de relance) — et si demandé, le désabonne de
 * toutes les campagnes futures (CASL : il a répondu « désabonner »).
 */
export const exclureDestinataire = action({ nom: "campagnes.exclureDestinataire", roles: ["ADMIN", "OFFICE"] }, () => async (_user, id: string, desabonner: boolean): Promise<ActionResult> => {
  const dest = await (await prismaOrg()).db.campagneDestinataire.update({
    where: { id },
    data: { statut: "EXCLU" },
  });
  if (desabonner) {
    if (dest.clientId)
      await (await prismaOrg()).db.client.update({ where: { id: dest.clientId }, data: { emailOptOut: true } });
    if (dest.sousTraitantId)
      await (await prismaOrg()).db.sousTraitant.update({
        where: { id: dest.sousTraitantId },
        data: { emailOptOut: true },
      });
    if (dest.referrerId)
      await (await prismaOrg()).db.referrer.update({
        where: { id: dest.referrerId },
        data: { emailOptOut: true, statut: "INACTIF" },
      });
    // Entreprise RBQ (aucun lien en base) : retrouvée par son courriel, passée « Rejeté ».
    if (!dest.clientId && !dest.sousTraitantId && !dest.referrerId)
      await (await prismaOrg()).db.leadEntreprise.updateMany({
        where: { email: { equals: dest.email, mode: "insensitive" } },
        data: { status: "REJECTED" },
      });
  }
  revalidatePath(`/campagnes/${dest.campagneId}`);
  return { ok: true };
});

/** IA : rédige sujet/corps + relance selon l'objectif et l'audience. */
export const genererCourrielIa = action({ nom: "campagnes.genererCourrielIa", roles: ["ADMIN", "OFFICE"] }, () => async (_user, input: {
  nom: string;
  objectif: string;
  audience: string;
  but?: string;
  consignes?: string;
}): Promise<{ ok: boolean; error?: string; courriel?: CourrielCampagneIa }> => {
  try {
    const courriel = await genererCourrielCampagne(input);
    return { ok: true, courriel };
  } catch (e) {
    return { ok: false, error: messageErreurIa(e, "la rédaction IA de campagne") };
  }
});

/** IA : analyse la performance (stats + retombées CRM) et archive le résultat. */
export const analyserCampagne = action({ nom: "campagnes.analyserCampagne", roles: ["ADMIN", "OFFICE"] }, () => async (_user, id: string): Promise<{ ok: boolean; error?: string; analyse?: AnalyseCampagneIa }> => {
  try {
    const analyse = await analyserCampagneIa(id);
    revalidatePath(`/campagnes/${id}`);
    return { ok: true, analyse };
  } catch (e) {
    return { ok: false, error: messageErreurIa(e, "l'analyse IA de campagne") };
  }
});

/** Applique la relance suggérée par l'IA (si la relance n'est pas encore partie). */
export const appliquerRelanceSuggeree = action({ nom: "campagnes.appliquerRelanceSuggeree", roles: ["ADMIN", "OFFICE"] }, () => async (_user, id: string): Promise<ActionResult> => {
  const campagne = await (await prismaOrg()).db.campagne.findUnique({
    where: { id },
    include: { destinataires: { where: { relanceEnvoyeAt: { not: null } }, take: 1 } },
  });
  if (!campagne?.analyseIa) return { ok: false, error: "Aucune analyse IA — analysez d'abord." };
  if (campagne.destinataires.length > 0)
    return { ok: false, error: "La relance est déjà partie — trop tard pour l'ajuster." };
  let suggestion: { sujet: string; corps: string } | null = null;
  try {
    suggestion = (JSON.parse(campagne.analyseIa) as AnalyseCampagneIa).relanceSuggestion ?? null;
  } catch {
    /* analyse illisible */
  }
  if (!suggestion) return { ok: false, error: "L'analyse ne contient pas de relance suggérée." };
  await (await prismaOrg()).db.campagne.update({
    where: { id },
    data: {
      relanceSujet: suggestion.sujet,
      relanceCorps: suggestion.corps,
      // Une campagne sans relance planifiée en gagne une à J+5 par défaut.
      relanceJours: campagne.relanceJours ?? 5,
    },
  });
  if (!campagne.relanceJours && campagne.lanceeAt && campagne.statut === "TERMINEE") {
    await planifierEnvoiCampagne(id, "RELANCE", dateRelanceCampagne(new Date(), 1));
    await (await prismaOrg()).db.campagne.update({ where: { id }, data: { statut: "RELANCE_PLANIFIEE" } });
  }
  revalidatePath(`/campagnes/${id}`);
  return { ok: true, id };
});

export const deleteCampagne = action({ nom: "campagnes.deleteCampagne", roles: ["ADMIN", "OFFICE"] }, () => async (_user, id: string): Promise<ActionResult> => {
  const campagne = await (await prismaOrg()).db.campagne.findUnique({ where: { id }, select: { statut: true } });
  if (!campagne) return { ok: false, error: "Introuvable" };
  if (campagne.statut !== "BROUILLON" && campagne.statut !== "TERMINEE")
    return { ok: false, error: "Impossible de supprimer une campagne en cours d'envoi." };
  await (await prismaOrg()).db.scheduledJob.updateMany({
    where: { type: "CAMPAGNE", status: "PENDING", payload: { path: ["campagneId"], equals: id } },
    data: { status: "CANCELLED" },
  });
  await (await prismaOrg()).db.campagne.delete({ where: { id } });
  revalidatePath("/campagnes");
  return { ok: true };
});
