/**
 * Phase 4 des relances (2026-12-13) : délais des relances automatiques RÉGLABLES par organisation.
 *  - nouveau lead : J+2 / J+4 / J+7 (courriel ou texto, voir lib/actions/lead-followup.ts) ;
 *  - soumission envoyée : J+2 / J+5 / J+10 (lib/actions/soumission-followup.ts).
 * Ordre de priorité : réglage de l'organisation, sinon variables d'environnement d'avant, sinon valeurs de départ.
 * Le filet de suivi (lib/leads/filet-suivi.ts) est actif par défaut.
 */
import { reglagesDe } from "@/lib/reglages";

export interface Cadences {
  lead: [number, number, number];
  soumission: [number, number, number];
  /** Tâche automatique quand une fiche traîne sans aucun suivi prévu (filet-suivi.ts). */
  filet: boolean;
}

export const CLE_CADENCES = "relances:cadences";

function trois(texte: string | undefined, defaut: [number, number, number]): [number, number, number] {
  const n = (texte ?? "").split(",").map(Number);
  return n.length === 3 && valides(n) ? (n as [number, number, number]) : defaut;
}

/** Trois délais entiers, de 1 à 60 jours, strictement croissants. */
export function valides(n: unknown): n is [number, number, number] {
  return Array.isArray(n) && n.length === 3 && n.every((x) => Number.isInteger(x) && x >= 1 && x <= 60) && n[0] < n[1] && n[1] < n[2];
}

export function cadencesDepart(): Cadences {
  return {
    lead: trois(process.env.LEAD_FOLLOWUP_OFFSETS_DAYS, [2, 4, 7]),
    soumission: trois(process.env.FOLLOWUP_OFFSETS_DAYS, [2, 5, 10]),
    filet: true,
  };
}

export function lireCadencesTexte(brut: string | null): Cadences {
  const d = cadencesDepart();
  if (!brut) return d;
  try {
    const o = JSON.parse(brut) as Partial<Cadences>;
    return { lead: valides(o.lead) ? o.lead : d.lead, soumission: valides(o.soumission) ? o.soumission : d.soumission, filet: o.filet !== false };
  } catch {
    return d;
  }
}

export async function lireCadences(orgId: string): Promise<Cadences> {
  return lireCadencesTexte(await reglagesDe(orgId).lire(CLE_CADENCES));
}

export async function ecrireCadences(orgId: string, c: Cadences): Promise<void> {
  await reglagesDe(orgId).ecrire(CLE_CADENCES, JSON.stringify(c));
}
