/**
 * Plan 22 — empreinte de la soumission au moment où le contrat est validé (code PUR). Le devis n'a pas de numéro de
 * version : si l'empreinte courante diffère de celle validée, le contrat ET la garantie sont « à revalider »
 * (soumission modifiée, régénérée, client corrigé, clause ou garantie changée, nouvelle version du modèle).
 */
import { createHash } from "node:crypto";
import type { ContratDonnees, LigneGarantie } from "./types";

export interface MatiereEmpreinte {
  modeleVersion: number;
  clausesRetenues: string[];
  amianteEnEvidence: boolean;
  donnees: ContratDonnees;
  garanties: LigneGarantie[];
  /** Lignes du devis telles que le client les signe. */
  lignes: { description: string; montant: number }[];
  /** PDF officiel servi au client (change à chaque régénération). */
  pdf: string | null;
  /** Plan 25 : rabais « si on fait tout » (absent = aucun ; les empreintes d'avant ne changent pas). */
  rabaisEnsemble?: { ht: number; parties: number[] };
}

/** JSON aux clés triées : la même matière donne toujours la même empreinte. */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v ?? null);
}

export function empreinteContrat(m: MatiereEmpreinte): string {
  const { signature: _signature, ...donnees } = m.donnees;
  const garanties = [...m.garanties].sort((a, b) => a.ordre - b.ordre).map(({ confirmee: _c, ...g }) => g);
  return createHash("sha256").update(stable({ ...m, donnees, garanties, clausesRetenues: [...m.clausesRetenues].sort() })).digest("hex");
}

export type StatutContrat = "A_FAIRE" | "VALIDE" | "A_REVALIDER";

export function statutContrat(empreinteValidee: string | null | undefined, empreinteCourante: string): StatutContrat {
  if (!empreinteValidee) return "A_FAIRE";
  return empreinteValidee === empreinteCourante ? "VALIDE" : "A_REVALIDER";
}

export const LIBELLE_STATUT: Record<StatutContrat, string> = { A_FAIRE: "À valider", VALIDE: "Validé", A_REVALIDER: "À revalider" };
