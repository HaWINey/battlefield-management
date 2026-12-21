/**
 * Données des écrans d'accès et de quotas (console /admin/organisations/[id]/acces|quotas, /admin/plans,
 * /parametres/abonnement). Lecture seule.
 */
import { prisma } from "@/lib/prisma";
import { droitsDe } from "./droits";
import {
  CLES_FONCTIONS,
  CLES_LIMITES,
  FEATURES,
  LIMITES,
  PLAN_BETA,
  PLAN_OPERATEUR,
  resoudreDroits,
  type CategorieFonction,
  type CleFonction,
  type CleLimite,
  type DefinitionFonction,
} from "./fonctions";
import { COMPTEURS, coutIaMois, lireCompteur, type CleCompteur } from "./quotas";
import { usageOctets } from "./stockage";

export interface LigneFonction {
  cle: CleFonction;
  libelle: string;
  description: string;
  categorie: CategorieFonction;
  coutVariable: boolean;
  aVenir: boolean;
  lectureSeule: boolean;
  duPlan: boolean;
  effective: boolean;
  surchargee: boolean;
  motif: string | null;
}

export interface LigneLimite {
  cle: CleLimite;
  libelle: string;
  unite: string;
  plafond: number | null;
  duPlan: number | null;
  effective: number | null;
  surchargee: boolean;
  motif: string | null;
}

export interface EtatAcces {
  organisation: { id: string; nom: string; estOperateur: boolean };
  plan: { id: string | null; code: string | null; nom: string; illimite: boolean };
  fonctions: LigneFonction[];
  limites: LigneLimite[];
}

export async function etatAcces(orgId: string): Promise<EtatAcces> {
  const org = await prisma.organization.findUniqueOrThrow({
    where: { id: orgId },
    select: { id: true, nom: true, estOperateur: true, plan: { select: { id: true, code: true, nom: true, features: true, limites: true, illimite: true } } },
  });
  const d = await droitsDe(orgId);
  // Valeurs du plan seul (sans surcharge) pour l'affichage « hérité ».
  const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, never>) : {});
  const base = resoudreDroits({
    plan: org.plan ? { code: org.plan.code, features: obj(org.plan.features), limites: obj(org.plan.limites), illimite: org.plan.illimite } : null,
    estOperateur: org.estOperateur,
    surcharges: [],
  });
  const defaut = org.estOperateur ? PLAN_OPERATEUR : PLAN_BETA;
  return {
    organisation: { id: org.id, nom: org.nom, estOperateur: org.estOperateur },
    plan: org.plan
      ? { id: org.plan.id, code: org.plan.code, nom: org.plan.nom, illimite: org.plan.illimite }
      : { id: null, code: null, nom: `Aucun (règles ${org.estOperateur ? "OPERATEUR" : "BETA"} par défaut)`, illimite: defaut.illimite },
    fonctions: CLES_FONCTIONS.map((cle) => {
      const f = FEATURES[cle] as DefinitionFonction;
      return {
        cle, libelle: f.libelle, description: f.description, categorie: f.categorie, coutVariable: f.coutVariable,
        aVenir: f.aVenir === true, lectureSeule: f.lectureSeuleSiDesactive === true,
        duPlan: base.features[cle], effective: d.features[cle], surchargee: d.sources[cle] === "surcharge", motif: d.surcharges[cle]?.motif ?? null,
      };
    }),
    limites: CLES_LIMITES.map((cle) => ({
      cle, libelle: LIMITES[cle].libelle, unite: LIMITES[cle].unite, plafond: LIMITES[cle].plafond,
      duPlan: base.limites[cle], effective: d.limites[cle], surchargee: d.sources[cle] === "surcharge", motif: d.surcharges[cle]?.motif ?? null,
    })),
  };
}

export interface Utilisation {
  stockage: { octets: number; limiteOctets: number | null; recalculeLe: Date | null };
  ia: { coutMoisUsd: number; budgetUsd: number | null };
  compteurs: { cle: CleCompteur; libelle: string; valeur: number; limite: number | null }[];
  utilisateurs: { actifs: number; limite: number | null };
}

export async function utilisation(orgId: string): Promise<Utilisation> {
  const d = await droitsDe(orgId);
  const { prismaPourOrg } = await import("@/lib/organisation/contexte");
  const su = await prismaPourOrg(prisma, orgId).storageUsage.findUnique({ where: { organizationId: orgId }, select: { recalculeLe: true } });
  const compteurs = await Promise.all(
    (Object.keys(COMPTEURS) as CleCompteur[]).map(async (cle) => ({
      cle, libelle: COMPTEURS[cle].libelle, valeur: await lireCompteur(orgId, cle), limite: d.limites[COMPTEURS[cle].limite],
    })),
  );
  return {
    stockage: { octets: await usageOctets(orgId), limiteOctets: d.limites.stockageGo === null ? null : d.limites.stockageGo * 1024 ** 3, recalculeLe: su?.recalculeLe ?? null },
    ia: { coutMoisUsd: await coutIaMois(orgId), budgetUsd: d.limites.iaBudgetMensuelUsd },
    compteurs,
    utilisateurs: {
      actifs: await prisma.membership.count({ where: { organizationId: orgId, actif: true, user: { active: true } } }),
      limite: d.limites.utilisateurs,
    },
  };
}

export const CATEGORIES: CategorieFonction[] = ["Base", "Estimation", "Comptabilité", "Terrain", "Clients", "Marketing", "IA", "Scraping", "Avancé"];

export function formatOctets(o: number): string {
  if (o >= 1024 ** 3) return `${(o / 1024 ** 3).toFixed(2).replace(".", ",")} Go`;
  if (o >= 1024 ** 2) return `${(o / 1024 ** 2).toFixed(1).replace(".", ",")} Mo`;
  return `${Math.round(o / 1024)} Ko`;
}
