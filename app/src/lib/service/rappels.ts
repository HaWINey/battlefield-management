/**
 * Après-vente : garanties qui expirent bientôt (liste consultable sur /service). Le rappel automatique « proposer une
 * inspection » a été RETIRÉ le 2026-12-02 à la demande de l'admin : aucune relance des anciens clients, même en tâche.
 */
import { garantiesActives } from "@/lib/contrat/lecture";
import { partiesQuebec } from "@/lib/fuseau-quebec";

export interface GarantieQuiExpire {
  quoteId: string; numero: string | null; clientId: string | null; client: string | null; telephone: string | null;
  projectId: string | null; projet: string | null; ligne: string; expiration: string; joursRestants: number; visitesMax: number;
}

export function jourQuebec(d: Date): string {
  const p = partiesQuebec(d);
  return `${p.annee}-${String(p.mois).padStart(2, "0")}-${String(p.jour).padStart(2, "0")}`;
}

export function joursEntre(de: string, a: string): number {
  return Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86_400_000);
}

type Contrat = Awaited<ReturnType<typeof garantiesActives>>[number];

/** Lignes EN VIGUEUR qui expirent dans `jours` jours ou moins (code pur, testé). */
export function lignesQuiExpirent(contrats: Contrat[], aujourdhui: string, jours: number): GarantieQuiExpire[] {
  return contrats.flatMap((c) => c.garanties
    .filter((g) => g.etat === "EN_VIGUEUR" && g.expiration)
    .map((g) => ({ g, restants: joursEntre(aujourdhui, g.expiration!) }))
    .filter(({ restants }) => restants >= 0 && restants <= jours)
    .map(({ g, restants }) => ({
      quoteId: c.quoteId, numero: c.numero, clientId: c.clientId, client: c.client, telephone: c.telephone,
      projectId: c.projectId, projet: c.projet, ligne: g.travaux, expiration: g.expiration!, joursRestants: restants, visitesMax: g.visitesMax,
    })))
    .sort((a, b) => a.joursRestants - b.joursRestants);
}

export async function garantiesQuiExpirent(jours = 60, maintenant = new Date()): Promise<GarantieQuiExpire[]> {
  return lignesQuiExpirent(await garantiesActives({ seulementEnVigueur: true }), jourQuebec(maintenant), jours);
}
