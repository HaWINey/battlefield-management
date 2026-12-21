/**
 * `devis.changerProjet` — règles PURES (testées) : peut-on rattacher cette soumission à ce projet ?
 * Logique d'écriture : changer-projet.ts. Chantier « fusion de projets » (SPEC 3.2, décisions 1 et 3 de l'admin, 2026-12-17).
 */

export interface SoumissionADeplacer {
  id: string;
  numero: string;
  projectId: string | null;
  clientId: string | null;
  leadId: string | null;
  /** Client du lead de la soumission (soumission faite à un lead pas encore client). */
  leadClientId: string | null;
}

export interface ProjetCible {
  id: string;
  name: string;
  clientId: string;
  leadId: string | null;
  archivedAt: Date | null;
}

export interface EntreeRegles {
  quote: SoumissionADeplacer;
  /** null = introuvable (ou d'une autre entreprise). */
  cible: ProjetCible | null;
  /** `ProjectStart.quoteId` du projet de départ (null = pas de plan). */
  quoteIdDuPlanDepart: string | null;
  /** Numéros des factures de la soumission qui ont une écriture comptabilisée ou un paiement. */
  facturesComptabilisees: string[];
  /** Liens de Gantt entre une tâche de la soumission et une tâche qui reste dans le projet de départ. */
  liensGanttCroises: number;
  /** Heures pointées sur les tâches de la soumission. */
  heuresPointees: number;
  /** Articles de liste d'achat de la soumission déjà liés à une facture fournisseur, une dépense ou un bon de commande. */
  achatsLies: number;
}

export const MESSAGE_PLAN_DE_DEMARRAGE = (numero: string) =>
  `La soumission ${numero} porte le plan de démarrage de son projet : la déplacer viderait ce projet. Utilisez la fusion de projets (projets.fusionner). Rien n'a été changé.`;

/** Même client : client de la soumission (ou de son lead) = client du projet ; sans client, même lead. PURE. */
export function memeClient(q: Pick<SoumissionADeplacer, "clientId" | "leadId" | "leadClientId">, p: Pick<ProjetCible, "clientId" | "leadId">): boolean {
  const client = q.clientId ?? q.leadClientId;
  if (client) return client === p.clientId;
  return !!q.leadId && q.leadId === p.leadId;
}

/** Message de refus, ou null si le déplacement est permis. PURE. */
export function refusChangerProjet(e: EntreeRegles): string | null {
  const { quote: q, cible } = e;
  if (!cible) return "Projet introuvable.";
  if (q.projectId === cible.id) return `La soumission ${q.numero} est déjà dans le projet « ${cible.name} ».`;
  if (!memeClient(q, cible)) return `Le projet « ${cible.name} » n'est pas celui du client de la soumission ${q.numero} : une soumission ne change de projet que chez le même client. Rien n'a été changé.`;
  if (cible.archivedAt) return `Le projet « ${cible.name} » est archivé : désarchivez-le d'abord. Rien n'a été changé.`;
  // Décision 3 de l'admin : la soumission du plan de démarrage ne se déplace pas seule.
  if (q.projectId && e.quoteIdDuPlanDepart === q.id) return MESSAGE_PLAN_DE_DEMARRAGE(q.numero);
  // Décision 1 : une écriture comptabilisée ne change jamais de projet (déclencheur journal_line_immuable).
  if (e.facturesComptabilisees.length)
    return `La soumission ${q.numero} a des factures déjà comptabilisées ou payées (${e.facturesComptabilisees.join(", ")}) : leurs écritures ne changent pas de projet. Utilisez la fusion de projets en gardant le projet qui a la comptabilité. Rien n'a été changé.`;
  if (e.liensGanttCroises)
    return `Des tâches de la soumission ${q.numero} sont liées (Gantt) à d'autres tâches de son projet (${e.liensGanttCroises} lien(s)) : retirez ces liens d'abord, ou utilisez la fusion de projets. Rien n'a été changé.`;
  if (e.heuresPointees)
    return `Des heures sont pointées sur des tâches de la soumission ${q.numero} (${e.heuresPointees}) : utilisez la fusion de projets. Rien n'a été changé.`;
  if (e.achatsLies)
    return `Des articles de la liste d'achat de la soumission ${q.numero} sont déjà liés à une facture fournisseur, une dépense ou un bon de commande (${e.achatsLies}) : utilisez la fusion de projets. Rien n'a été changé.`;
  return null;
}
