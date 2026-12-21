/**
 * Phase 4 des relances (2026-12-13) : FILET DE SUIVI. Chaque matin, une fiche ouverte qui n'a AUCUN suivi prévu
 * (ni message automatique, ni tâche, ni RDV à venir : lib/leads/prochain-pas.ts) ET qui traîne dans son étape (délais du
 * tableau de bord, réglables : lib/tableau-bord/regles.ts) reçoit UNE tâche de suivi adaptée à l'étape, par
 * creerTacheSuiviLead (une seule tâche de suivi par lead, phase 3). RIEN n'est envoyé au client.
 * Responsable : la personne assignée au lead, sinon le premier administrateur de l'organisation.
 */
import type { LeadStage, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { reglagesDe } from "@/lib/reglages";
import { jourQuebec } from "@/lib/projects/calendrier";
import { instantQuebec } from "@/lib/fuseau-quebec";
import { CLE_REGLAGE_SEUILS, ETAPES_COMPTEUR, PREFIXE_RAPPEL, debutEtape, lireSeuils, traine } from "@/lib/tableau-bord/regles";
import { raisonBidon } from "@/lib/tableau-bord/bilan-regles";
import { prochainsPas } from "./prochain-pas";
import { creerTacheSuiviLead } from "./tache-suivi";
import { lireCadences } from "./cadences";

export const TYPE_JOB_FILET = "FILET_SUIVI";
const HEURE_DEBUT = 8;
const HEURE_FIN = 17;
const heureQuebec = (d: Date) => Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", hour: "2-digit", hour12: false }).format(d)) % 24;

/** Titre de la tâche selon l'étape (pictogramme de suivi en tête : compte comme tâche de suivi). */
export function titreFilet(stage: LeadStage, nom: string): string {
  switch (stage) {
    case "NOUVEAU": return `📞 Appeler ${nom} : relances automatiques terminées`;
    case "CONTACTE": return `📞 Relancer ${nom}`;
    case "APPEL_SANS_REPONSE": case "A_RELANCER": return `📞 Rappeler ${nom}`;
    case "RDV_BOOKE": return `📅 RDV de ${nom} : prévoir la suite`;
    case "SOUMISSION_A_FAIRE": return `✍️ Préparer la soumission de ${nom}`;
    case "PROPOSITION_3D": return `📞 Relancer ${nom} pour ses choix (plan 3D)`;
    case "CORRECTION_SOUMISSION": return `✍️ Corriger la soumission de ${nom}`;
    case "SOUMISSION": return `📞 Appeler ${nom} pour la soumission`;
    case "EN_ATTENTE": return `📞 Prendre des nouvelles de ${nom}`;
    case "PAS_SUR": case "PLUS_TARD": return `📅 Choisir une date de rappel pour ${nom}`;
    default: return `📞 Faire un suivi avec ${nom}`;
  }
}

export async function planifierFilet(maintenant = new Date()): Promise<boolean> {
  const h = heureQuebec(maintenant);
  if (h < HEURE_DEBUT || h >= HEURE_FIN) return false;
  const { db, orgId } = await prismaOrg();
  if (!(await lireCadences(orgId)).filet) return false;
  const key = `filet:${jourQuebec(maintenant)}`;
  if (await db.scheduledJob.findFirst({ where: { type: TYPE_JOB_FILET, payload: { path: ["key"], equals: key } }, select: { id: true } })) return false;
  await db.scheduledJob.create({ data: { organizationId: orgId, type: TYPE_JOB_FILET, runAt: maintenant, status: "PENDING", payload: { key } as Prisma.InputJsonValue } });
  return true;
}

/** Crée les tâches du filet ; rend le nombre de tâches créées (ou fusionnées). */
export async function traiterFilet(maintenant = new Date()): Promise<number> {
  const { db, orgId } = await prismaOrg();
  if (!(await lireCadences(orgId)).filet) return 0;
  const leads = await db.lead.findMany({
    // Lead archivé : jamais de tâche « 📞 Appeler » (L1-01).
    where: { stage: { in: ETAPES_COMPTEUR }, archivedAt: null },
    select: {
      id: true, title: true, stage: true, rdvAt: true, createdAt: true, assignedToId: true, description: true, details: true, phone: true,
      activities: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
      todos: { where: { statut: { not: "FAIT" }, titre: { startsWith: PREFIXE_RAPPEL } }, select: { echeance: true }, orderBy: { echeance: "asc" }, take: 1 },
    },
  });
  if (!leads.length) return 0;
  const pas = await prochainsPas(leads, maintenant);
  // Leads bidon (essais, démonstrations, sollicitations : même règle que le bilan) : jamais de tâche, ils vont au ménage.
  const sansSuivi = leads.filter((l) => pas.get(l.id)?.niveau === "aucun" && !raisonBidon({ titre: l.title, description: l.description, details: l.details, telephone: l.phone }));
  if (!sansSuivi.length) return 0;
  const seuils = lireSeuils(await reglagesDe(orgId).lire(CLE_REGLAGE_SEUILS));
  const changements = await db.leadEtapeChangement.groupBy({ by: ["leadId"], where: { leadId: { in: sansSuivi.map((l) => l.id) }, de: { not: null } }, _max: { le: true } });
  const dernier = new Map(changements.map((c) => [c.leadId, c._max.le]));
  // Responsable par défaut : premier SUPERADMIN / ADMIN actif (Membership = table de la plateforme, filtrée ici).
  const admin = await prisma.membership.findFirst({
    where: { organizationId: orgId, role: { in: ["SUPERADMIN", "ADMIN"] }, user: { active: true } },
    orderBy: { createdAt: "asc" }, select: { userId: true },
  });
  const [a, m, j] = jourQuebec(maintenant).split("-").map(Number);
  const echeance = instantQuebec(a, m, j, 9);
  let n = 0;
  for (const l of sansSuivi) {
    const depuis = debutEtape(dernier.get(l.id) ?? null, l.activities[0]?.createdAt ?? null, l.createdAt);
    const raison = traine({ stage: l.stage, depuis, rdvAt: l.rdvAt, rappelLe: l.todos[0]?.echeance ?? null }, maintenant, seuils);
    if (!raison) continue;
    await creerTacheSuiviLead({
      organizationId: orgId, leadId: l.id, titre: titreFilet(l.stage, l.title), description: `Aucun suivi prévu : ${raison}.`,
      echeance, priorite: "NORMALE", statut: "A_FAIRE", assignedToId: l.assignedToId ?? admin?.userId ?? null,
    });
    n++;
  }
  return n;
}
