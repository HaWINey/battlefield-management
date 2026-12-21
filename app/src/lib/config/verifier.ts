import { journal } from "@/lib/journal";
/**
 * Contrôle de la configuration au démarrage du serveur (appelé par src/instrumentation.ts).
 * N'affiche JAMAIS de valeur : seulement des noms de variables.
 */
import { VARIABLES, niveauEffectif } from "./variables";

export interface BilanConfig {
  manquantesRequises: string[];
  manquantesImportantes: string[];
}

const presente = (env: NodeJS.ProcessEnv, nom: string) => (env[nom] ?? "").trim() !== "";

export function bilanConfig(env: NodeJS.ProcessEnv = process.env): BilanConfig {
  return {
    manquantesRequises: VARIABLES.filter((x) => niveauEffectif(x, env) === "requis" && !presente(env, x.nom)).map((x) => x.nom),
    manquantesImportantes: VARIABLES.filter((x) => niveauEffectif(x, env) === "important" && !presente(env, x.nom)).map((x) => x.nom),
  };
}

/** Journalise le bilan ; lève une erreur si une variable requise manque (le serveur ne démarre pas). */
export function verifierConfig(env: NodeJS.ProcessEnv = process.env): BilanConfig {
  const bilan = bilanConfig(env);
  for (const nom of bilan.manquantesImportantes) {
    const d = VARIABLES.find((x) => x.nom === nom)!;
    journal.warn(`[config] ⚠ ${nom} absente — ${d.description}`);
  }
  if (bilan.manquantesRequises.length) {
    throw new Error(
      `[config] ✗ Variables requises absentes : ${bilan.manquantesRequises.join(", ")}. ` +
        "Les ajouter dans le fichier .env puis relancer (voir lib/config/variables.ts).",
    );
  }
  journal.info(`[config] ✓ configuration vérifiée (${VARIABLES.length} variables connues, ${bilan.manquantesImportantes.length} avertissement(s)).`);
  return bilan;
}
