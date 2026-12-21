/**
 * Plan 24 phase 2 : ce que la page publique de signature, sa route de signature et la route du contrat en direct
 * lisent pour les options d'une soumission. Module NEUTRE (aucun accès à la base) : on lui passe les lignes du devis
 * (avec leurs rôles) et le brouillon (aiDraft) dont SEULS `structure`, `recommandee`, `acomptePct`, `versements` et, pour le
 * rabais « ensemble » (plan 25), les numéros des options et `contenu` (parents, rabaisEnsemble) sont lus.
 */
import { versementsDe } from "@/lib/soumission-versements";
import { calculerMontants, reglesOptions, type LigneOption, type RegleOption, type Regles } from "./montants";
import { lireContenu, rabaisDuContenu, type RabaisEnsemble } from "./contenu-pdf";

export interface LigneDevisBrute {
  id: string;
  description: string;
  montant: unknown;
  role?: "BASE" | "CHOIX" | "AJOUT" | null;
  groupe?: string | null;
  requiert?: number[] | null;
  parDefaut?: boolean | null;
}

interface BrouillonLu {
  draft?: { structure?: string | null; recommandee?: number | null; acomptePct?: number | null; versements?: number[] | null; options?: { numero?: unknown }[] | null; contenu?: unknown };
}

export interface ContexteOptions {
  lignes: LigneOption[];
  regles: Regles;
  structure: string | null;
  recommandee: number | null;
  versements: number[];
  /** Plan 25 : rabais quand toutes les parties sont retenues (null = aucun). */
  rabais: RabaisEnsemble | null;
}

export function contexteOptions(lignes: LigneDevisBrute[], aiDraft: unknown): ContexteOptions {
  const d = (aiDraft as BrouillonLu | null)?.draft;
  const lignesNum: LigneOption[] = lignes.map((l) => ({
    id: l.id, description: l.description, montant: Number(l.montant), role: l.role ?? null, groupe: l.groupe ?? null, requiert: l.requiert ?? [], parDefaut: l.parDefaut ?? false,
  }));
  const structure = d?.structure ?? null;
  return {
    lignes: lignesNum,
    regles: reglesOptions(lignesNum, { structure }),
    structure,
    recommandee: typeof d?.recommandee === "number" ? d.recommandee : null,
    versements: versementsDe({ acomptePct: Number(d?.acomptePct ?? 20), versements: d?.versements ?? null }),
    rabais: rabaisDuContenu((Array.isArray(d?.options) ? d.options : []).filter((o) => Number.isInteger(o?.numero)) as { numero: number }[], lireContenu(d?.contenu ?? null)),
  };
}

/** Le client choisit des options (rôles) : pas un devis simple, pas une seule ligne, pas un forfait (choix d'avant). */
export function avecChoixParRoles(c: ContexteOptions): boolean {
  return c.regles.source === "configure" || c.regles.source === "deduit";
}

/** Règles transmises au navigateur : seulement ce que la page affiche (aucun coût, aucun champ interne). */
export type RegleOptionPublique = Pick<RegleOption, "id" | "numero" | "description" | "montant" | "role" | "groupe" | "requiert" | "parDefaut">;

export function reglesPubliques(c: ContexteOptions): RegleOptionPublique[] {
  return c.regles.options.map(({ id, numero, description, montant, role, groupe, requiert, parDefaut }) => ({ id, numero, description, montant, role, groupe, requiert, parDefaut }));
}

/** Sélection pré-cochée : la configuration recommandée. */
export function selectionInitiale(c: ContexteOptions): string[] {
  return calculerMontants(c.lignes, { structure: c.structure, recommandee: c.recommandee, versements: c.versements, rabais: c.rabais }).recommande.ids;
}

/** Montants d'une sélection du client, validée par les règles (jamais le montant envoyé par le navigateur). */
export function montantsSelection(c: ContexteOptions, ids: string[]) {
  return calculerMontants(c.lignes, { structure: c.structure, recommandee: c.recommandee, versements: c.versements, rabais: c.rabais, selection: ids });
}
