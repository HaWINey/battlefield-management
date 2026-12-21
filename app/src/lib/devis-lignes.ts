/**
 * Changer UNE ligne d'un devis sans renvoyer les autres (connecteur : devis.modifierLigne / devis.ajouterLigne) —
 * code PUR. On relit les lignes du devis, on applique l'opération ici, puis l'action updateQuote réécrit la liste
 * complète (elle remplace toujours toutes les lignes : c'est pourquoi on fusionne d'abord).
 */
import type { QuoteLineInput } from "@/app/(app)/devis/actions";

export interface LigneDevisLue {
  id: string;
  description: string;
  quantite: number;
  prixUnitaire: number;
}

export type OperationLigneDevis =
  | { op: "modifier"; ligneId: string; description?: string; quantite?: number; prixUnitaire?: number }
  | { op: "retirer"; ligneId: string }
  | { op: "ajouter"; description: string; quantite?: number; prixUnitaire?: number; apresLigneId?: string | null };

const fini = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/** Applique les opérations dans l'ordre ; renvoie la liste complète à enregistrer, ou une erreur (rien n'est fait). */
export function fusionnerLignesDevis(lignes: LigneDevisLue[], ops: OperationLigneDevis[]): { lignes: QuoteLineInput[] } | { erreur: string } {
  // Les lignes ajoutées reçoivent un id provisoire pour pouvoir être visées par « apresLigneId » d'une opération suivante.
  const liste: LigneDevisLue[] = lignes.map((l) => ({ ...l }));
  let n = 0;
  const trouver = (id: string) => liste.findIndex((l) => l.id === id);
  for (const op of ops) {
    if (op.op === "ajouter") {
      const description = (op.description ?? "").trim();
      if (!description) return { erreur: "Ligne à ajouter : description requise." };
      if (op.quantite !== undefined && !fini(op.quantite)) return { erreur: "Ligne à ajouter : quantité invalide." };
      if (op.prixUnitaire !== undefined && !fini(op.prixUnitaire)) return { erreur: "Ligne à ajouter : prix unitaire invalide." };
      const nouvelle = { id: `nouvelle-${++n}`, description, quantite: op.quantite ?? 1, prixUnitaire: op.prixUnitaire ?? 0 };
      if (op.apresLigneId) {
        const i = trouver(op.apresLigneId);
        if (i < 0) return { erreur: `Ligne ${op.apresLigneId} introuvable dans ce devis (apresLigneId).` };
        liste.splice(i + 1, 0, nouvelle);
      } else liste.push(nouvelle);
      continue;
    }
    const i = trouver(op.ligneId);
    if (i < 0) return { erreur: `Ligne ${op.ligneId} introuvable dans ce devis (ids : get_quote → lignes[].id).` };
    if (op.op === "retirer") {
      if (liste.length === 1) return { erreur: "Un devis garde au moins une ligne : modifiez-la plutôt que la retirer." };
      liste.splice(i, 1);
      continue;
    }
    const l = liste[i];
    if (op.description !== undefined) {
      const d = op.description.trim();
      if (!d) return { erreur: "La description d'une ligne ne peut pas être vide (pour l'enlever : retirer)." };
      l.description = d;
    }
    if (op.quantite !== undefined) {
      if (!fini(op.quantite)) return { erreur: "Quantité invalide." };
      l.quantite = op.quantite;
    }
    if (op.prixUnitaire !== undefined) {
      if (!fini(op.prixUnitaire)) return { erreur: "Prix unitaire invalide." };
      l.prixUnitaire = op.prixUnitaire;
    }
  }
  return { lignes: liste.map(({ description, quantite, prixUnitaire }) => ({ description, quantite, prixUnitaire })) };
}

/**
 * Verrou des lignes d'un devis par le connecteur : seule une soumission BROUILLON, non signée et non annulée se
 * change ligne par ligne (envoyée = le client l'a en main ; signée = contrat). null = permis.
 */
export function refusModificationLignes(q: { status: string; signedAt: Date | null; brouillonAnnuleLe: Date | null }): string | null {
  if (q.signedAt) return "Soumission déjà signée par le client : ses lignes ne changent plus (nouvelle soumission ou avenant).";
  if (q.brouillonAnnuleLe) return "Ce brouillon a été annulé : ses lignes ne changent plus.";
  if (q.status !== "BROUILLON") return `Soumission ${q.status} : seules les lignes d'un BROUILLON se changent ici (déjà envoyée = créer une nouvelle soumission ou une nouvelle version de l'estimation).`;
  return null;
}
