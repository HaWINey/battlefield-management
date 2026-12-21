"use server";

/**
 * Tableau de bord « Ma journée » (2026-12-02) : boutons de la liste « Maintenant », avis lus, délais des fiches qui traînent.
 * Seulement des tâches créées par le système (avis) et un réglage : rien n'est envoyé à personne.
 */
import { revalidatePath } from "next/cache";
import { ecrireCadences, valides } from "@/lib/leads/cadences";
import { action } from "@/server/action";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { reglagesDe } from "@/lib/reglages";
import { jourQuebec, plusJours } from "@/lib/projects/calendrier";
import { instantQuebec } from "@/lib/fuseau-quebec";
import { exigerTodoVisible } from "@/lib/securite/acces-projet";
import { CLE_REGLAGE_SEUILS, ORIGINE_AVIS_FERME, SEUILS_DEFAUT } from "@/lib/tableau-bord/regles";

type Resultat = { ok: boolean; error?: string; n?: number };

/** Reporte une tâche à demain 9 h (heure de Québec). */
export const reporterADemain = action({ nom: "dashboard.journee.reporterADemain", roles: "connecte" }, () => async (user, todoId: string): Promise<Resultat> => {
  const { db } = await prismaOrg();
  await exigerTodoVisible(user, todoId);
  const t = await db.todo.findUnique({ where: { id: todoId }, select: { id: true, statut: true } });
  if (!t || t.statut === "FAIT") return { ok: false, error: "Tâche introuvable ou déjà faite." };
  const [a, m, j] = plusJours(jourQuebec(new Date()), 1).split("-").map(Number);
  await db.todo.update({ where: { id: todoId }, data: { echeance: instantQuebec(a, m, j, 9) } });
  revalidatePath("/dashboard");
  return { ok: true };
});

/** Marque des avis du système comme lus (fermés, rouvrables : origine AVIS_FERME). Ignore les tâches créées par une personne. */
export const marquerAvisLus = action({ nom: "dashboard.journee.marquerAvisLus", roles: "connecte" }, () => async (_user, ids: string[]): Promise<Resultat> => {
  const liste = (Array.isArray(ids) ? ids : []).filter((x) => typeof x === "string").slice(0, 200);
  if (!liste.length) return { ok: true, n: 0 };
  const { db } = await prismaOrg();
  const r = await db.todo.updateMany({
    where: { id: { in: liste }, createdById: null, origine: null, statut: { not: "FAIT" } },
    data: { statut: "FAIT", origine: ORIGINE_AVIS_FERME },
  });
  revalidatePath("/dashboard");
  return { ok: true, n: r.count };
});

/** Délais (jours) au-delà desquels une fiche « traîne », par étape. Valeur absente = défaut. */
export const reglerSeuilsTraine = action({ nom: "dashboard.journee.reglerSeuils", roles: ["SUPERADMIN", "ADMIN"] }, () => async (_user, seuils: Record<string, number>): Promise<Resultat> => {
  const propre: Record<string, number> = {};
  for (const [k, v] of Object.entries(seuils ?? {})) {
    if (!(k in SEUILS_DEFAUT)) return { ok: false, error: `Étape inconnue : ${k}` };
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || n > 365) return { ok: false, error: `Délai invalide pour ${k} (0 à 365 jours).` };
    propre[k] = Math.round(n);
  }
  await reglagesDe(await getOrgId()).ecrire(CLE_REGLAGE_SEUILS, JSON.stringify(propre));
  revalidatePath("/dashboard");
  return { ok: true };
});

/** Phase 4 des relances : délais des relances automatiques (nouveau lead, soumission) et filet de suivi. */
export const reglerCadences = action({ nom: "dashboard.journee.reglerCadences", roles: ["SUPERADMIN", "ADMIN"] }, () => async (_user, c: { lead: number[]; soumission: number[]; filet: boolean }): Promise<Resultat> => {
  const lead = (c?.lead ?? []).map(Number);
  const soumission = (c?.soumission ?? []).map(Number);
  if (!valides(lead)) return { ok: false, error: "Relances d'un nouveau lead : trois délais entiers de 1 à 60 jours, en ordre croissant." };
  if (!valides(soumission)) return { ok: false, error: "Relances d'une soumission : trois délais entiers de 1 à 60 jours, en ordre croissant." };
  await ecrireCadences(await getOrgId(), { lead, soumission, filet: c?.filet !== false });
  revalidatePath("/dashboard");
  return { ok: true };
});
