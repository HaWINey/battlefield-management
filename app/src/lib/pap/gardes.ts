/**
 * Plan 18 (docs/plan/18-porte-a-porte.md §5, T2.7) — gardes côté serveur du cognage :
 *  - ville « A_VERIFIER » (ou inconnue) = BLOQUÉE tant qu'un administrateur ne l'a pas confirmée ;
 *  - jours et heures permis, en HEURE DE QUÉBEC (lib/fuseau-quebec.ts) ;
 *  - permis du vendeur valide (si la ville exige un permis) ;
 *  - alertes : 15 min avant la fin de la plage, 14 jours avant la fin d'un permis.
 * Les fonctions pures (evaluerGarde, alertesGarde…) sont testées ; peutCogner lit la base.
 * ReglementMunicipal est une table de la PLATEFORME (aucune organisation) ; PermisVendeur est de l'organisation.
 */
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { instantQuebec, partiesQuebec } from "@/lib/fuseau-quebec";

export const MINUTES_ALERTE_FIN_PLAGE = 15;
export const JOURS_ALERTE_FIN_PERMIS = 14;

export interface ReglementGarde {
  codeMunicipalite: string;
  ville: string;
  etat: string; // CONFIRME | A_VERIFIER
  permisRequis: boolean;
  jours: number[];
  heureDebut: string; // HH:MM, Québec
  heureFin: string;
}

export interface PermisGarde {
  codeMunicipalite: string;
  debut: Date | null;
  /** Date de fin (colonne @db.Date : minuit UTC de ce jour) — valide JUSQU'À la fin de ce jour, heure de Québec. */
  fin: Date;
}

export type CodeRefus = "VILLE_INCONNUE" | "VILLE_A_VERIFIER" | "JOUR_INTERDIT" | "HORS_HEURES" | "PERMIS_MANQUANT" | "PERMIS_EXPIRE";
export type ResultatGarde = { ok: true } | { ok: false; code: CodeRefus; raison: string };

/** Refus qui bloquent l'enregistrement d'un cognage (les heures, elles, ne font que marquer « hors plage »). */
export const REFUS_BLOQUANTS: readonly CodeRefus[] = ["VILLE_INCONNUE", "VILLE_A_VERIFIER", "PERMIS_MANQUANT", "PERMIS_EXPIRE"];

const NOMS_JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];

function minutesHM(hm: string): number {
  const [h, m] = hm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

/** Jour de semaine (0 = dimanche) et minutes depuis minuit, à Québec. */
export function momentQuebec(quand: Date): { jourSemaine: number; minutes: number; cle: string } {
  const q = partiesQuebec(quand);
  const jourSemaine = new Date(Date.UTC(q.annee, q.mois - 1, q.jour)).getUTCDay();
  const cle = `${q.annee}-${String(q.mois).padStart(2, "0")}-${String(q.jour).padStart(2, "0")}`;
  return { jourSemaine, minutes: q.heure * 60 + q.minute, cle };
}

/** Jour civil « AAAA-MM-JJ » d'une colonne @db.Date (minuit UTC). */
const cleDate = (d: Date) => d.toISOString().slice(0, 10);

/** Le permis couvre-t-il ce jour (heure de Québec) ? */
export function permisCouvre(p: PermisGarde, quand: Date): boolean {
  const jour = momentQuebec(quand).cle;
  if (p.debut && jour < cleDate(p.debut)) return false;
  return jour <= cleDate(p.fin);
}

/** Plage horaire permise ce jour-là ? (sans regarder l'état de la ville ni le permis) */
export function dansPlage(r: Pick<ReglementGarde, "jours" | "heureDebut" | "heureFin">, quand: Date): { ok: true } | { ok: false; code: "JOUR_INTERDIT" | "HORS_HEURES" } {
  const m = momentQuebec(quand);
  if (!r.jours.includes(m.jourSemaine)) return { ok: false, code: "JOUR_INTERDIT" };
  if (m.minutes < minutesHM(r.heureDebut) || m.minutes >= minutesHM(r.heureFin)) return { ok: false, code: "HORS_HEURES" };
  return { ok: true };
}

/**
 * Garde complète (pure) : ville connue et confirmée, jour et heure permis, permis du vendeur valide si requis.
 * Ordre des refus : ville, puis permis, puis jour, puis heure (le plus grave d'abord).
 */
export function evaluerGarde(r: ReglementGarde | null, permis: PermisGarde[], quand: Date): ResultatGarde {
  if (!r) return { ok: false, code: "VILLE_INCONNUE", raison: "Ville inconnue : ses règles de sollicitation ne sont pas inscrites. Impossible de cogner ici." };
  if (r.etat !== "CONFIRME") return { ok: false, code: "VILLE_A_VERIFIER", raison: `${r.ville} : règles « à vérifier », la ville est bloquée tant qu'un administrateur ne l'a pas confirmée.` };
  if (r.permisRequis) {
    const siens = permis.filter((p) => p.codeMunicipalite === r.codeMunicipalite);
    if (!siens.length) return { ok: false, code: "PERMIS_MANQUANT", raison: `${r.ville} exige un permis de sollicitation : aucun permis inscrit pour vous.` };
    if (!siens.some((p) => permisCouvre(p, quand))) return { ok: false, code: "PERMIS_EXPIRE", raison: `Votre permis de sollicitation de ${r.ville} n'est pas valide aujourd'hui.` };
  }
  const plage = dansPlage(r, quand);
  if (!plage.ok) {
    const jours = [...r.jours].sort().map((j) => NOMS_JOURS[j]).join(", ");
    return plage.code === "JOUR_INTERDIT"
      ? { ok: false, code: "JOUR_INTERDIT", raison: `${r.ville} : sollicitation permise seulement ${jours}.` }
      : { ok: false, code: "HORS_HEURES", raison: `${r.ville} : sollicitation permise de ${r.heureDebut} à ${r.heureFin}.` };
  }
  return { ok: true };
}

export type AlerteGarde =
  | { type: "FIN_PLAGE"; ville: string; minutesRestantes: number; fin: string }
  | { type: "FIN_PERMIS"; ville: string; joursRestants: number; fin: string };

/** Alertes (pures) : fin de plage dans 15 min ou moins, fin de permis dans 14 jours ou moins. */
export function alertesGarde(r: ReglementGarde | null, permis: PermisGarde[], maintenant: Date): AlerteGarde[] {
  const alertes: AlerteGarde[] = [];
  if (!r) return alertes;
  const m = momentQuebec(maintenant);
  const fin = minutesHM(r.heureFin);
  if (r.jours.includes(m.jourSemaine) && m.minutes >= minutesHM(r.heureDebut) && m.minutes < fin && fin - m.minutes <= MINUTES_ALERTE_FIN_PLAGE) {
    alertes.push({ type: "FIN_PLAGE", ville: r.ville, minutesRestantes: fin - m.minutes, fin: r.heureFin });
  }
  for (const p of permis.filter((x) => x.codeMunicipalite === r.codeMunicipalite)) {
    const [a, mo, j] = cleDate(p.fin).split("-").map(Number);
    const [ha, hm, hj] = m.cle.split("-").map(Number);
    const jours = Math.round((Date.UTC(a, mo - 1, j) - Date.UTC(ha, hm - 1, hj)) / 86_400_000);
    if (jours >= 0 && jours <= JOURS_ALERTE_FIN_PERMIS) alertes.push({ type: "FIN_PERMIS", ville: r.ville, joursRestants: jours, fin: cleDate(p.fin) });
  }
  return alertes;
}

/** Fin de la plage du jour (instant), null si la ville ne permet pas ce jour-là. Sert au compte à rebours du téléphone. */
export function finPlageDuJour(r: Pick<ReglementGarde, "jours" | "heureFin">, quand: Date): Date | null {
  const q = partiesQuebec(quand);
  if (!r.jours.includes(momentQuebec(quand).jourSemaine)) return null;
  const f = minutesHM(r.heureFin);
  return instantQuebec(q.annee, q.mois, q.jour, Math.floor(f / 60), f % 60);
}

// ─── Lecture en base ─────────────────────────────────────────────────────────

const champsReglement = { codeMunicipalite: true, ville: true, etat: true, permisRequis: true, jours: true, heureDebut: true, heureFin: true } as const;

export async function reglementDe(codeMunicipalite: string | null | undefined): Promise<ReglementGarde | null> {
  if (!codeMunicipalite) return null;
  return prisma.reglementMunicipal.findUnique({ where: { codeMunicipalite }, select: champsReglement });
}

export async function permisDuVendeur(orgId: string, vendeurId: string): Promise<PermisGarde[]> {
  return prismaPourOrg(prisma, orgId).permisVendeur.findMany({ where: { vendeurId }, select: { codeMunicipalite: true, debut: true, fin: true } });
}

/** Contrat D → E/F : le vendeur peut-il cogner dans cette ville à ce moment ? */
export async function peutCogner(orgId: string, vendeurId: string, codeMunicipalite: string | null | undefined, quand: Date = new Date()): Promise<ResultatGarde> {
  const [r, permis] = await Promise.all([reglementDe(codeMunicipalite), permisDuVendeur(orgId, vendeurId)]);
  return evaluerGarde(r, permis, quand);
}

// ─── Règles de départ (plan §5, étude) ────────────────────────────────────────

/**
 * Villes semées à partir de l'étude. TOUTES « A_VERIFIER » : la porte légale (OPC, R.V.Q. 42) n'est pas franchie ;
 * L'admin confirme chaque ville (Réglages → Porte-à-porte → Villes → Confirmer) après ses appels. Codes géographiques
 * du MAMH (à revérifier avec l'import du RQA, chantier A).
 */
export const REGLEMENTS_DEPART: readonly (Omit<ReglementGarde, "etat"> & { dureePermisJours: number | null; notes: string })[] = [
  { codeMunicipalite: "23027", ville: "Québec", permisRequis: true, dureePermisJours: 90, jours: [1, 2, 3, 4, 5, 6], heureDebut: "09:00", heureFin: "20:00", notes: "R.V.Q. 42 : permis de colporteur (exige le permis de l'OPC ?) — réponse de l'OPC et du 311 à noter dans docs/legal/." },
  { codeMunicipalite: "25213", ville: "Lévis", permisRequis: true, dureePermisJours: 90, jours: [1, 2, 3, 4, 5, 6], heureDebut: "09:00", heureFin: "20:00", notes: "Permis de 3 mois selon l'étude ; heures à confirmer." },
  { codeMunicipalite: "23072", ville: "Saint-Augustin-de-Desmaures", permisRequis: true, dureePermisJours: 90, jours: [1, 2, 3, 4, 5, 6], heureDebut: "09:00", heureFin: "20:00", notes: "Permis de 90 jours selon l'étude ; heures à confirmer." },
];

/** Semis idempotent (table de la plateforme) : ne touche jamais une ville déjà inscrite. */
export async function assurerReglements(): Promise<void> {
  await prisma.reglementMunicipal.createMany({
    data: REGLEMENTS_DEPART.map((r) => ({ ...r, etat: "A_VERIFIER" })),
    skipDuplicates: true,
  });
}
