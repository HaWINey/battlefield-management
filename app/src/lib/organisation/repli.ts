import { journal } from "@/lib/journal";

/**
 * Repli IMPLICITE sur l'organisation opératrice (audit 2e organisation, constat M3) : getOrgId() appelé SANS session
 * et HORS avecOrganisation / tacheOperatrice / pourChaqueOrganisation / dansOrgDeLigne. Avant : Exemple, en silence
 * (un webhook ou une page publique d'une autre compagnie mal branché aurait écrit CHEZ EXEMPLE). Réglé par
 * ORG_REPLI_OPERATRICE (lib/config/variables.ts) :
 *  - "strict"  : lève ContexteOrganisationManquant (aucune lecture ni écriture au hasard) ;
 *  - "journal" : rend l'opératrice comme avant, MAIS journalise « [organisation] repli implicite sur l'opératrice »
 *    avec une pile courte (chemins de fichiers seulement, aucune donnée de personne) ; une même pile au plus une fois
 *    par 10 min et par processus (pas d'inondation des journaux sur un chemin chaud).
 * Défaut : "strict" quand APP_ENV=test (tests d'isolation), "journal" partout ailleurs (production, staging) tant que
 * le propriétaire n'a pas vu une période sans avertissement. Fonctions pures + état local : testables sans base.
 */
export type ModeRepli = "strict" | "journal";

export function modeRepli(env: NodeJS.ProcessEnv = process.env): ModeRepli {
  const v = (env.ORG_REPLI_OPERATRICE ?? "").trim().toLowerCase();
  if (v === "strict" || v === "journal") return v;
  return (env.APP_ENV ?? "").trim().toLowerCase() === "test" ? "strict" : "journal";
}

/** Pile courte de l'appelant : lignes « at … » hors de ce module et de contexte.ts, sans arguments ni valeurs. */
export function pileCourte(pile: string | undefined, max = 6): string[] {
  return (pile ?? "")
    .split("\n")
    .slice(1)
    .map((l) => l.trim())
    .filter((l) => l.startsWith("at ") && !/organisation[\\/](repli|contexte)\.|node:internal|node_modules/.test(l))
    .slice(0, max)
    .map((l) => l.replace(/\(?(?:file:\/\/)?[^\s()]*?(src[\\/][^\s()]+)\)?/, "($1)"));
}

const DELAI_MEME_PILE_MS = 10 * 60_000;
const dejaVues = new Map<string, number>();

/** Journalise le repli (mode « journal ») ; rend true si la ligne a été écrite (false : même pile il y a < 10 min). */
export function journaliserRepli(pile: string[], maintenant = Date.now()): boolean {
  const cle = pile.join("|");
  const avant = dejaVues.get(cle);
  if (avant !== undefined && maintenant - avant < DELAI_MEME_PILE_MS) return false;
  if (dejaVues.size > 500) dejaVues.clear();
  dejaVues.set(cle, maintenant);
  journal.warn("[organisation] repli implicite sur l'opératrice", { pile });
  return true;
}

/** Pour les tests : oublie les piles déjà journalisées. */
export function oublierReplis(): void {
  dejaVues.clear();
}
