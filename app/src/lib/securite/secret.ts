/**
 * Comparaison de secrets à temps constant (évite de deviner un secret caractère par caractère
 * en mesurant le temps de réponse). Les deux valeurs sont hachées : longueurs différentes OK.
 */
import { createHash, timingSafeEqual } from "crypto";

export function secretsEgaux(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

/** Vrai seulement si le secret attendu est configuré ET égal au secret reçu. */
export function secretValide(recu: string | null | undefined, attendu: string | null | undefined): boolean {
  if (!attendu || !recu) return false;
  return secretsEgaux(recu, attendu);
}

/**
 * Appel machine → CRM (cron, n8n, site public) : en-tête `x-worker-secret` (workers) ou
 * `x-intake-secret` (leads / stats du site), comparé à INTAKE_SECRET.
 */
export function appelInterneValide(request: Request, entete: "x-worker-secret" | "x-intake-secret" = "x-worker-secret"): boolean {
  return secretValide(request.headers.get(entete), process.env.INTAKE_SECRET);
}
