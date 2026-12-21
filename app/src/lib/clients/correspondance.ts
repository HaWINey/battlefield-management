/**
 * Client déjà servi qui revient (plan multi-soumissions, lot 5a) — règles PURES (testées sans base).
 *
 * 1. Correspondance client : même téléphone (10 derniers chiffres) OU même courriel (minuscules), rien d'autre (ni nom,
 *    ni adresse). Deux fiches client différentes trouvées = DOUTE : on ne relie rien (jamais fusionner deux personnes).
 * 2. Nouvelle demande d'un numéro déjà connu : un lead encore OUVERT la reçoit (comportement d'avant) ; si tous les leads
 *    trouvés sont FERMÉS (gagné, en chantier, fini, perdu, ou archivé), c'est un nouveau projet → NOUVEAU lead, relié au
 *    même client.
 * 3. « Un rendez-vous par client » de l'agent IA : un rendez-vous à venir bloque une 2e réservation s'il est sur le lead
 *    qui recevrait la nouvelle, ou sur un autre lead encore ouvert (doublon probable) ; sur un lead fermé (autre projet),
 *    il ne bloque plus. Un rendez-vous passé ne bloque jamais (déjà vrai avant).
 */

/** Étapes d'un lead « fermé » : le projet est signé, en chantier, fini, ou le lead est perdu. */
export const ETAPES_FERMEES = ["GAGNE", "EN_COURS", "FINI", "PERDU"] as const;

/** Lead fermé : étape fermée, ou lead archivé (retiré du tableau : une nouvelle demande n'y serait jamais vue). */
export function leadFerme(l: { stage: string; archivedAt?: Date | null }): boolean {
  return Boolean(l.archivedAt) || (ETAPES_FERMEES as readonly string[]).includes(l.stage);
}

/** 10 derniers chiffres d'un numéro nord-américain ; null si moins de 10 chiffres. */
export function telephoneCle(t: string | null | undefined): string | null {
  const d = (t ?? "").replace(/\D/g, "");
  return d.length >= 10 ? d.slice(-10) : null;
}

/** Courriel en minuscules, sans espaces ; null s'il n'a pas la forme d'un courriel. */
export function courrielCle(c: string | null | undefined): string | null {
  const v = (c ?? "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : null;
}

/** Clés de recherche (sans doublon) tirées des coordonnées d'un lead et de ses contacts. */
export function clesDeRecherche(sources: { telephone?: string | null; email?: string | null }[]): { telephones: string[]; courriels: string[] } {
  const telephones = new Set<string>();
  const courriels = new Set<string>();
  for (const s of sources) {
    const t = telephoneCle(s.telephone);
    if (t) telephones.add(t);
    const c = courrielCle(s.email);
    if (c) courriels.add(c);
  }
  return { telephones: [...telephones], courriels: [...courriels] };
}

export type ParCorrespondance = "telephone" | "courriel";
export interface CandidatClient {
  clientId: string;
  par: ParCorrespondance;
}

export type ChoixClient =
  | { type: "aucun" }
  | { type: "unique"; clientId: string; par: ParCorrespondance }
  | { type: "doute"; clientIds: string[] };

/** Une seule fiche client trouvée → elle ; plusieurs fiches différentes → doute (rien n'est relié) ; aucune → aucun. */
export function choisirClient(candidats: CandidatClient[]): ChoixClient {
  const ids = [...new Set(candidats.map((c) => c.clientId).filter(Boolean))];
  if (ids.length === 0) return { type: "aucun" };
  if (ids.length > 1) return { type: "doute", clientIds: ids.sort() };
  const parTel = candidats.some((c) => c.clientId === ids[0] && c.par === "telephone");
  return { type: "unique", clientId: ids[0], par: parTel ? "telephone" : "courriel" };
}

export interface LeadTrouve {
  id: string;
  stage: string;
  archivedAt?: Date | null;
  clientId?: string | null;
  createdAt: Date;
}

export type DecisionDemande =
  | { action: "existant"; leadId: string }
  | { action: "nouveau"; ancienLeadId: string | null };

/**
 * Nouvelle demande d'un numéro (ou courriel) déjà connu : le lead OUVERT le plus récent la reçoit ; si tous les leads
 * trouvés sont fermés, un nouveau lead est créé (ancienLeadId = le plus récent, pour la note). Aucun lead → nouveau.
 */
export function deciderNouvelleDemande(leads: LeadTrouve[]): DecisionDemande {
  const tri = [...leads].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const ouvert = tri.find((l) => !leadFerme(l));
  if (ouvert) return { action: "existant", leadId: ouvert.id };
  return { action: "nouveau", ancienLeadId: tri[0]?.id ?? null };
}

/**
 * Filtre Prisma (Appointment) des rendez-vous qui empêchent l'agent IA d'en réserver un 2e pour ce téléphone :
 * confirmés, à venir, et sur le lead qui recevra la réservation (`cibleLeadId`) ou sur un autre lead encore ouvert.
 * Un rendez-vous d'un lead fermé (autre projet du même client) ne bloque plus.
 */
export function filtreRdvQuiBloque(phone: string, cibleLeadId: string | null, maintenant: Date) {
  return {
    statut: "CONFIRME" as const,
    dateHeure: { gt: maintenant },
    lead: { phone },
    OR: [
      ...(cibleLeadId ? [{ leadId: cibleLeadId }] : []),
      { lead: { archivedAt: null, stage: { notIn: [...ETAPES_FERMEES] } } },
    ],
  };
}

/** Le même filtre en fonction pure, pour un rendez-vous déjà chargé. */
export function rdvBloqueReservation(
  rdv: { leadId: string; dateHeure: Date; statut: string; lead: { stage: string; archivedAt?: Date | null } },
  cibleLeadId: string | null,
  maintenant: Date,
): boolean {
  if (rdv.statut !== "CONFIRME" || rdv.dateHeure.getTime() <= maintenant.getTime()) return false;
  if (cibleLeadId && rdv.leadId === cibleLeadId) return true;
  return !leadFerme(rdv.lead);
}
