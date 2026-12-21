/**
 * Tâche du matin SANTE_PROJETS (lots 5.1 et 8.2) : une fois par jour en matinée (heure de Québec), par organisation,
 * idempotente par clé de job « sante:<jour> » :
 *  1. alerte de dépassement pendant le chantier : pour chaque projet actif qui PASSE au rouge ou dont une NOUVELLE raison
 *     rouge apparaît, un texto à l'admin « 🔴 <projet> : <raison>. <lien> » — jamais deux fois pour la même raison (dernier
 *     état connu dans le réglage `projets:sante:<projectId>`, plus la clé anti-répétition de texterAdmin) ;
 *  2. le LUNDI : un résumé des chantiers (réglage `projets:resume-hebdo`, actif par défaut ; envoyé au plus une fois par
 *     lundi, réglage `projets:resume-hebdo-dernier`).
 * Jamais de montant dans ces textos (textoSansMontant).
 */
import { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { reglagesOrg } from "@/lib/reglages";
import { journal } from "@/lib/journal";
import { lienCrm, texterAdmin } from "@/lib/notify-admin";
import { jourQuebec, versDate, type Jour } from "./calendrier";
import { etatsProjets, type Etape } from "./tableau";
import { lireEtatConnu, nouvellesAlertes, santesProjets, texteAlerte, texteResumeHebdo, type LigneSante } from "./sante";

export const TYPE_JOB_SANTE = "SANTE_PROJETS";
export const CLE_RESUME_HEBDO = "projets:resume-hebdo";
const CLE_RESUME_DERNIER = "projets:resume-hebdo-dernier";
export const cleEtatSante = (projectId: string) => `projets:sante:${projectId}`;
/** Matinée, heure de Québec : de 7 h à midi. */
const HEURE_DEBUT = 7;
const HEURE_FIN = 12;
/** Anti-répétition de texterAdmin : en pratique jamais (le réglage d'état fait déjà foi). */
const UN_AN_MS = 366 * 86_400_000;

const heureQuebec = (d: Date) => Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", hour: "2-digit", hour12: false }).format(d)) % 24;
const estLundi = (j: Jour) => versDate(j).getUTCDay() === 1;

export interface ReglagesSante {
  resumeHebdo: boolean;
}

export async function lireReglagesSante(): Promise<ReglagesSante> {
  const v = await (await reglagesOrg()).lire(CLE_RESUME_HEBDO);
  return { resumeHebdo: v !== "0" && v !== "false" };
}

export async function ecrireReglagesSante(r: Partial<ReglagesSante>): Promise<ReglagesSante> {
  if (typeof r.resumeHebdo === "boolean") await (await reglagesOrg()).ecrire(CLE_RESUME_HEBDO, r.resumeHebdo ? "1" : "0");
  return lireReglagesSante();
}

/** Déclencheur (/api/worker/poll) : crée le job du jour en matinée, une seule fois par organisation et par jour. */
export async function planifierSanteProjets(maintenant = new Date()): Promise<boolean> {
  const h = heureQuebec(maintenant);
  if (h < HEURE_DEBUT || h >= HEURE_FIN) return false;
  const { db, orgId } = await prismaOrg();
  const jour = jourQuebec(maintenant);
  const key = `sante:${jour}`;
  if (await db.scheduledJob.findFirst({ where: { type: TYPE_JOB_SANTE, payload: { path: ["key"], equals: key } }, select: { id: true } })) return false;
  await db.scheduledJob.create({ data: { organizationId: orgId, type: TYPE_JOB_SANTE, runAt: maintenant, status: "PENDING", payload: { key, jour } as Prisma.InputJsonValue } });
  return true;
}

export interface BilanSante {
  projets: number;
  alertes: number;
  resume: boolean;
}

/** Alertes de dépassement : un texto par raison rouge jamais encore alertée. */
export async function alerterSante(lignes: LigneSante[], jour: Jour): Promise<number> {
  const r = await reglagesOrg();
  let n = 0;
  for (const l of lignes) {
    const cle = cleEtatSante(l.projectId);
    const { aEnvoyer, etat } = nouvellesAlertes(lireEtatConnu(await r.lire(cle)), l, jour);
    for (const raison of aEnvoyer) {
      try {
        await texterAdmin(texteAlerte(l.nom, raison, lienCrm(`/projets/${l.projectId}`)), { cle: `projets:sante:${l.projectId}:${raison.code}`, delaiMs: UN_AN_MS });
        n++;
      } catch (e) {
        // Texte refusé (montant dans le nom du projet…) : journalisé, la raison est quand même marquée (aucune boucle).
        journal.warn(`[sante-projets] alerte ${l.projectId} ${raison.code} non envoyée :`, (e as Error).message);
      }
    }
    await r.ecrire(cle, JSON.stringify(etat));
  }
  return n;
}

const DEMARRER: Etape[] = ["A_PLANIFIER", "DEPOT_ATTENDU", "DATE_A_CONFIRMER", "MATERIEL_A_COMMANDER", "PRET"];

/** Résumé du lundi (au plus une fois par jour) ; false si coupé, déjà envoyé ou aucun projet actif. */
export async function envoyerResumeHebdo(lignes: LigneSante[], jour: Jour, maintenant = new Date()): Promise<boolean> {
  const r = await reglagesOrg();
  if (!(await lireReglagesSante()).resumeHebdo) return false;
  if ((await r.lire(CLE_RESUME_DERNIER)) === jour) return false;
  if (!lignes.length) return false;
  const { db } = await prismaOrg();
  const termines = await db.project.findMany({ where: { status: "TERMINE", paye: false, archivedAt: null }, select: { id: true }, take: 100 });
  const etats = await etatsProjets(termines.map((p) => p.id), maintenant);
  const texte = texteResumeHebdo({
    enChantier: lignes.filter((l) => l.etape === "EN_CHANTIER" || l.etape === "A_CLOTURER").length,
    aDemarrer: lignes.filter((l) => l.etape && DEMARRER.includes(l.etape)).length,
    aFacturer: [...etats.values()].filter((e) => e.etape === "A_FACTURER").length,
    projets: lignes.map((l) => ({ nom: l.nom, sante: l })),
  });
  if (!texte) return false;
  await r.ecrire(CLE_RESUME_DERNIER, jour);
  await texterAdmin(texte, { cle: `projets:resume-hebdo:${jour}`, delaiMs: 7 * 86_400_000 });
  return true;
}

/** Job SANTE_PROJETS (exécuté dans l'organisation du job). */
export async function traiterSanteProjets(job: { payload: unknown }, maintenant = new Date()): Promise<BilanSante> {
  const p = (job.payload ?? {}) as { jour?: string };
  const jour = typeof p.jour === "string" && /^\d{4}-\d{2}-\d{2}$/.test(p.jour) ? p.jour : jourQuebec(maintenant);
  const lignes = [...(await santesProjets(undefined, maintenant)).values()];
  const alertes = await alerterSante(lignes, jour);
  const resume = estLundi(jour) ? await envoyerResumeHebdo(lignes, jour, maintenant) : false;
  return { projets: lignes.length, alertes, resume };
}
