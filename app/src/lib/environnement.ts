import { journal } from "@/lib/journal";

/**
 * Environnement d'exécution (étape 0 R13). APP_ENV = production (défaut) | staging | test.
 * Hors production, AUCUN envoi réel vers l'extérieur (courriel, texto, Meta, Google Ads, Postiz, ChatbotX) :
 * l'envoi est journalisé puis ignoré. Toute nouvelle sortie vers un tiers appelle envoiBloque().
 */
export type AppEnv = "production" | "staging" | "test";

export function appEnv(): AppEnv {
  const v = (process.env.APP_ENV ?? "production").trim().toLowerCase();
  return v === "staging" || v === "test" ? v : "production";
}

export const estProduction = (): boolean => appEnv() === "production";

/** true = NE PAS envoyer (hors production) ; l'envoi bloqué est journalisé. */
export function envoiBloque(canal: "courriel" | "texto" | "meta" | "google" | "postiz" | "chatbotx", detail: string): boolean {
  if (estProduction()) return false;
  journal.info(`[${appEnv()}] envoi ${canal} BLOQUÉ (aucun envoi réel hors production) : ${detail.slice(0, 200)}`);
  return true;
}
