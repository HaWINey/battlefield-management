/**
 * L9-10 (vague 22) — lectures des conditions du début des travaux (logique : conditions-debut.ts ; actions :
 * conditions-debut-actions.ts). Lectures par l'organisation courante (prismaOrg) seulement.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { jourQuebec, versJour as jourDe } from "./calendrier";
import {
  conditionsSuggerees, projetExterieur, resumerConditions,
  type ConditionNormalisee, type ResumeConditions, type StatutCondition, type TypeCondition,
} from "./conditions-debut";

export interface ConditionLue extends ConditionNormalisee {
  id: string;
  /** Nom du document joint (s'il existe encore dans le projet). */
  documentNom: string | null;
}

const versJour = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export function versConditionNormalisee(r: {
  type: string; libelle: string | null; statut: string; numero: string | null; obtenueLe: Date | null; valideJusquau: Date | null;
  organisme: string | null; note: string | null; documentId: string | null;
}): ConditionNormalisee {
  return {
    type: r.type as TypeCondition, libelle: r.libelle, statut: r.statut as StatutCondition, numero: r.numero,
    obtenueLe: versJour(r.obtenueLe), valideJusquau: versJour(r.valideJusquau), organisme: r.organisme, note: r.note, documentId: r.documentId,
  };
}

export interface ConditionsDuProjet {
  conditions: ConditionLue[];
  resume: ResumeConditions;
  exterieur: boolean;
  suggerees: TypeCondition[];
  /** Documents du projet pouvant servir de pièce jointe (les plus récents). */
  documents: { id: string; nom: string }[];
}

/** Conditions d'un projet (visibilité du projet vérifiée par l'appelant), avec leur résumé au jour de Québec. */
export async function lireConditionsDebut(projectId: string, maintenant = new Date()): Promise<ConditionsDuProjet | null> {
  const { db } = await prismaOrg();
  const p = await db.project.findFirst({
    where: { id: projectId },
    select: { status: true, dateDebut: true, dateFin: true, secteur: true, quotes: { select: { typeSoumission: true } } },
  });
  if (!p) return null;
  const [lignes, documents] = await Promise.all([
    db.conditionDebut.findMany({ where: { projectId }, orderBy: { createdAt: "asc" } }),
    db.document.findMany({ where: { projectId }, select: { id: true, nom: true }, orderBy: { createdAt: "desc" }, take: 100 }),
  ]);
  const conditions = lignes.map((l): ConditionLue => ({
    id: l.id, ...versConditionNormalisee(l), documentNom: l.documentId ? documents.find((d) => d.id === l.documentId)?.nom ?? null : null,
  }));
  const exterieur = projetExterieur({ secteur: p.secteur, typesSoumission: p.quotes.map((q) => q.typeSoumission) });
  const resume = resumerConditions(conditions, { status: p.status, dateDebut: p.dateDebut ? jourDe(p.dateDebut) : null, dateFin: p.dateFin ? jourDe(p.dateFin) : null }, jourQuebec(maintenant));
  return { conditions, resume, exterieur, suggerees: conditionsSuggerees(exterieur, conditions.map((c) => c.type)), documents };
}

/** Alertes des conditions (niveau « alerte » seulement) de plusieurs projets, en une lecture. */
export async function alertesConditionsProjets(
  projets: { id: string; status: string; dateDebut: string | null; dateFin: string | null }[],
  aujourdhui: string,
): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!projets.length) return out;
  const { db } = await prismaOrg();
  const lignes = await db.conditionDebut.findMany({ where: { projectId: { in: projets.map((p) => p.id) } }, orderBy: { createdAt: "asc" } });
  for (const p of projets) {
    const siennes = lignes.filter((l) => l.projectId === p.id).map(versConditionNormalisee);
    if (!siennes.length) continue;
    const r = resumerConditions(siennes, p, aujourdhui);
    if (r.alertes.length) out.set(p.id, r.alertes);
  }
  return out;
}
