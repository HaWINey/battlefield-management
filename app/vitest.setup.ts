import { afterAll } from "vitest";

/**
 * Variables d'environnement : chaque fichier de test repart de l'état d'origine. Plusieurs tests posent
 * `process.env.X = …` sans le remettre ; comme les processus de vitest servent à plusieurs fichiers, la valeur
 * fuyait dans le fichier suivant (échecs au hasard selon l'ordre). Ici : photo au début du fichier, remise à la fin.
 */
const avant = { ...process.env };
afterAll(() => {
  for (const cle of Object.keys(process.env)) if (!(cle in avant)) delete process.env[cle];
  Object.assign(process.env, avant);
});
