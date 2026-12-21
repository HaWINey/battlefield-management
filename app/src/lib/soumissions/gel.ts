/**
 * Lot 1 (L1-03) : une soumission SIGNÉE est gelée. Ni ses lignes, ni son statut, ni son PDF, ni son affichage des prix,
 * ni son rabais, ni son contenu ne changent plus, et elle ne se supprime plus. Seuls le titre interne et les notes
 * internes restent modifiables ; un désistement du client passe par `devis.annulerSignee` (SUPERADMIN, motif, audit).
 *
 * Appelé en tête des actions du devis, du contenu du PDF et du téléversement d'un PDF. Pas de "use server".
 */
import { prismaOrg } from "@/lib/organisation/db";

export const MESSAGE_SOUMISSION_SIGNEE = "Soumission signée : faites un avenant ou une nouvelle soumission.";

/** Partie pure : refus si la soumission porte une signature. */
export function refusSiSigneeDe(q: { signedAt: Date | null } | null | undefined): string | null {
  return q?.signedAt ? MESSAGE_SOUMISSION_SIGNEE : null;
}

export const MESSAGE_CHANGER_PROJET =
  "Soumission signée : pour la rattacher à un autre projet du même client, utilisez devis.changerProjet (le contenu signé ne change pas).";

interface EtatModifiable {
  signedAt: Date | null;
  clientId: string | null;
  leadId: string | null;
  projectId: string | null;
  status: string;
  dateValidite: Date | null;
  notes: string | null;
  lignes: { description: string; quantite: unknown; prixUnitaire: unknown; ordre: number }[];
}
interface ModificationDemandee {
  clientId?: string | null;
  leadId?: string | null;
  projectId?: string | null;
  status?: string;
  dateValidite?: string | null;
  notes?: string | null;
  lines: { description: string; quantite: number; prixUnitaire: number }[];
}

const jour = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString().slice(0, 10) : null);

/**
 * Partie pure de la modification d'une soumission (updateQuote) : null si elle n'est pas signée ; sinon le message du
 * gel, ou celui de devis.changerProjet quand SEUL le projet change (lignes, liens, statut, date, notes identiques).
 */
export function refusModificationSignee(avant: EtatModifiable, m: ModificationDemandee): string | null {
  if (!avant.signedAt) return null;
  const projetChange = (m.projectId || null) !== avant.projectId;
  const lignesAvant = [...avant.lignes].sort((a, b) => a.ordre - b.ordre);
  const lignes = m.lines.filter((l) => l.description.trim().length > 0);
  const memesLignes =
    lignes.length === lignesAvant.length &&
    lignes.every((l, i) => l.description.trim() === lignesAvant[i].description && (Number(l.quantite) || 0) === Number(lignesAvant[i].quantite) && (Number(l.prixUnitaire) || 0) === Number(lignesAvant[i].prixUnitaire));
  const reste =
    memesLignes &&
    (m.clientId === undefined || (m.clientId || null) === avant.clientId) &&
    (m.leadId === undefined || (m.leadId || null) === avant.leadId) &&
    (m.status === undefined || m.status === avant.status) &&
    jour(m.dateValidite) === jour(avant.dateValidite) &&
    (m.notes || null) === (avant.notes || null);
  return projetChange && reste ? MESSAGE_CHANGER_PROJET : MESSAGE_SOUMISSION_SIGNEE;
}

/** Refus (message) si la soumission `quoteId` est signée ; null = on peut la modifier (ou introuvable : l'action le dira). */
export async function refusSiSignee(quoteId: string): Promise<string | null> {
  const q = await (await prismaOrg()).db.quote.findUnique({ where: { id: quoteId }, select: { signedAt: true } });
  return refusSiSigneeDe(q);
}
