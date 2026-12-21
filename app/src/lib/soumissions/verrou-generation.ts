/**
 * L2A-25 — Une seule génération à la fois pour une même estimation (ou une même soumission à régénérer).
 *
 * Un double clic sur « Générer la soumission client » lançait deux générations : chacune lisait `estimate.quoteId`
 * encore vide (il n'est écrit qu'APRÈS le PDF, plusieurs secondes plus tard) et créait sa propre SOU. On pose une
 * marque courte dans les réglages de l'organisation (AppSetting, clé unique : la création est atomique) ; le 2e appel
 * la trouve et reçoit « déjà en cours ». La marque est retirée à la fin, même en erreur ; une marque abandonnée
 * (conteneur arrêté pendant la génération) expire après `EXPIRATION_MS`.
 *
 * Pas de verrou consultatif de session PostgreSQL : avec le pool de Prisma, la prise et la libération pourraient
 * passer par deux connexions différentes.
 */
import { reglagesOrg, type Reglages } from "@/lib/reglages";

export const EXPIRATION_MS = 10 * 60_000;
export const MESSAGE_DEJA_EN_COURS = "Une génération de cette soumission est déjà en cours : attendez qu'elle se termine (quelques secondes), puis rechargez la page.";

export const cleVerrouGeneration = (type: "estimation" | "devis", id: string) => `verrou:generation-soumission:${type}:${id}`;

/** Exécute `fn` si personne d'autre ne génère pour la même clé ; sinon `{ ok: false, error: MESSAGE_DEJA_EN_COURS }`. */
export async function avecVerrouGeneration<T>(
  cle: string,
  fn: () => Promise<T>,
  opts: { reglages?: Reglages; maintenant?: () => number } = {},
): Promise<T | { ok: false; error: string }> {
  const r = opts.reglages ?? (await reglagesOrg());
  const maintenant = opts.maintenant ?? Date.now;
  let pris = await r.creerSiAbsent(cle, String(maintenant()));
  if (!pris) {
    const depuis = Number(await r.lire(cle));
    if (!Number.isFinite(depuis) || maintenant() - depuis > EXPIRATION_MS) {
      // marque abandonnée : on la retire et on retente une seule fois (un autre appel peut l'avoir reprise entre-temps)
      await r.supprimer(cle);
      pris = await r.creerSiAbsent(cle, String(maintenant()));
    }
  }
  if (!pris) return { ok: false, error: MESSAGE_DEJA_EN_COURS };
  try {
    return await fn();
  } finally {
    await r.supprimer(cle).catch(() => undefined);
  }
}
