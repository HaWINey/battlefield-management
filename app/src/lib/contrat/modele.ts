/**
 * Plan 22 — bibliothèque de clauses en vigueur dans le CODE (source du semis de ContratModele / ContratClause).
 * Publier une nouvelle version : nouveau fichier docs/contrat/bibliotheque-clauses-v<N>.md, générateur, puis pointer
 * ici vers la version N (docs/contrat/README.md). Les contrats signés gardent leur version (ContratSigne).
 */
import { CLAUSES_V1, ORDRE_GARANTIE_V1, VERSION_BIBLIOTHEQUE_V1 } from "./bibliotheque-v1";
import { CLAUSES_V2, ORDRE_GARANTIE_V2, VERSION_BIBLIOTHEQUE_V2 } from "./bibliotheque-v2";
import type { ClauseModele } from "./types";

export interface Bibliotheque { version: number; ordreGarantie: number; clauses: ClauseModele[] }

export const BIBLIOTHEQUES: Bibliotheque[] = [
  { version: VERSION_BIBLIOTHEQUE_V1, ordreGarantie: ORDRE_GARANTIE_V1, clauses: CLAUSES_V1 },
  // v2 (2026-12-04) : publication des photos avant/pendant/après sur les réseaux sociaux + pancarte publicitaire.
  { version: VERSION_BIBLIOTHEQUE_V2, ordreGarantie: ORDRE_GARANTIE_V2, clauses: CLAUSES_V2 },
];

/** Version publiée aux nouveaux contrats. */
export const BIBLIOTHEQUE_COURANTE: Bibliotheque = BIBLIOTHEQUES[BIBLIOTHEQUES.length - 1];

export const bibliothequeDeVersion = (version: number): Bibliotheque | null => BIBLIOTHEQUES.find((b) => b.version === version) ?? null;

/** Clauses qu'on pense manquantes : À FAIRE RÉDIGER par un juriste, jamais activées par le code (docs/contrat/README.md). */
export const CLAUSES_A_FAIRE_REDIGER: string[] = [];
