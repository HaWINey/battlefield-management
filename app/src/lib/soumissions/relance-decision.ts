/**
 * Relances de soumission (phase 2 de la refonte des relances, l'admin 2026-12-05) : UN canal à la fois et les ouvertures du
 * lien de signature décident du message.
 *  - J+2 courriel, J+5 texto, J+10 courriel ; un canal absent → l'autre.
 *  - Jamais ouverte à J+2 (ouvertures comptées depuis le 2026-11-23) → texto « l'avez-vous bien reçue ? » (courriel
 *    peut-être dans les indésirables).
 *  - Ouverte 2 fois ou plus dans les 7 derniers jours → pas de message à J+2 ni J+5 : tâche « appeler » à la place
 *    (lib/soumissions/a-signer.ts). Le dernier suivi (J+10) part quand même.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { DEBUT_COMPTE_VUES } from "@/lib/soumissions/a-signer";

export type CanalRelance = "courriel" | "texto";

export const CANAL_SUIVI_SOUMISSION: Record<string, CanalRelance> = { "2j": "courriel", "5j": "texto", "10j": "courriel" };

export interface VuesRelance { envoyeeLe: Date | null; vues: number; derniereVue: Date | null }

export type DecisionRelance =
  | { action: "envoyer"; canal: CanalRelance; variante: string }
  | { action: "appeler"; vues: number };

const JOUR = 86_400_000;

/** Décision pour une étape (code pur, testé). `canalPrevu` : celui du job (absent pour les jobs d'avant). */
export function decisionSuiviSoumission(step: string, canalPrevu: CanalRelance | undefined, v: VuesRelance, maintenant = new Date()): DecisionRelance {
  const chaude = v.vues >= 2 && !!v.derniereVue && maintenant.getTime() - v.derniereVue.getTime() <= 7 * JOUR;
  if (chaude && step !== "10j") return { action: "appeler", vues: v.vues };
  const compte = !!v.envoyeeLe && v.envoyeeLe >= DEBUT_COMPTE_VUES;
  if (step === "2j" && compte && v.vues === 0) return { action: "envoyer", canal: "texto", variante: "2j-recue" };
  return { action: "envoyer", canal: canalPrevu ?? CANAL_SUIVI_SOUMISSION[step] ?? "courriel", variante: step };
}

/** Envoi et ouvertures de la soumission relancée (la dernière du lead pour les jobs d'avant, sans quoteId). */
export async function vuesPourRelance(leadId: string, quoteId: string | undefined): Promise<VuesRelance> {
  const { db } = await prismaOrg();
  const soum = await db.soumission.findFirst({
    where: { leadId, statut: "ENVOYEE", ...(quoteId ? { quoteId } : {}) },
    orderBy: { envoyeeAt: "desc" },
    select: { quoteId: true, envoyeeAt: true },
  });
  const qid = quoteId ?? soum?.quoteId ?? null;
  if (!qid) return { envoyeeLe: soum?.envoyeeAt ?? null, vues: 0, derniereVue: null };
  const agg = await db.vueSoumission.aggregate({ where: { quoteId: qid }, _count: { _all: true }, _max: { createdAt: true } });
  return { envoyeeLe: soum?.envoyeeAt ?? null, vues: agg._count._all, derniereVue: agg._max.createdAt ?? null };
}
