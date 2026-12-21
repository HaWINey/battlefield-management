/**
 * Client minimal de l'API Images d'OpenRouter (image-to-image) pour les rendus.
 * Réutilise la clé et les en-têtes des autres outils IA (lib/llm.ts).
 *
 * Forme d'appel vérifiée par un rendu réel le 2026-10-07 :
 *   POST /api/v1/images { model, prompt, input_references: [{ type: "image_url", image_url: { url } }] }
 *   → { created, data: [{ b64_json, media_type }], usage: { cost, completion_tokens_details: { image_tokens } … } }
 * Appel SYNCHRONE (pas de prédiction à sonder comme chez Replicate) : l'image
 * revient encodée en base64 dans la réponse (~2,9 Mo de JSON pour un PNG).
 * Facturation tout ou rien : un échec (502) n'est pas facturé.
 *
 * Plusieurs références dans le même appel : `input_references` est un tableau
 * (« the number of references accepted varies by provider ») — max 3 pour
 * gemini-2.5-flash-image, 14 pour gemini-3-pro-image (fiches /endpoints,
 * 2026-10-07). Les retouches envoient [photo d'origine, version courante].
 */

import { OPENROUTER_BASE, enTetesOpenRouter, enregistrerCoutIa, requeteImagesOpenRouter } from "@/lib/llm";
import { estQuotaDepasse } from "@/lib/acces/erreurs";
import { estFonctionNonIncluse } from "@/lib/acces/droits";

export interface ImageGeneree {
  image: Buffer;
  mediaType: string;
  /** Coût réel facturé (usage.cost), en USD — null si OpenRouter ne l'a pas fourni. */
  coutUsd: number | null;
  jetons: { entree: number | null; sortie: number | null; image: number | null };
  /** En-tête x-generation-id : retrouve le rendu dans le tableau de bord OpenRouter. */
  generationId: string | null;
  fournisseurAmont: string | null;
  dureeMs: number;
}

/** Délai max : sous la limite de ~100 s du tunnel Cloudflare. */
const DELAI_MS = 90_000;

const nombre = (v: unknown): number | null => (typeof v === "number" && isFinite(v) ? v : null);

/** Message clair par code HTTP (contexte : rendus). */
function messageErreur(status: number, detail: string): string {
  switch (status) {
    case 402:
      return "Crédit OpenRouter épuisé — aucun rendu n'a été facturé. Prévenez le propriétaire du compte OpenRouter.";
    case 401:
      return "Clé OpenRouter refusée (OPENROUTER_API_KEY invalide ou désactivée).";
    case 403:
      return "OpenRouter a refusé la demande (modération ou permissions) — reformulez les critères.";
    case 408:
    case 504:
      return "Le rendu a pris trop de temps — réessayez. Rien n'a été facturé.";
    case 429:
      return "OpenRouter limite le débit pour l'instant — réessayez dans une minute.";
    case 502:
    case 503:
      return "Le modèle de rendu est indisponible pour le moment — réessayez. Rien n'a été facturé.";
    default:
      return `OpenRouter ${status} — ${detail.slice(0, 200)}`;
  }
}

/** Génère une image à partir d'images de référence (data URI ou URL, dans l'ordre) + une instruction. */
export async function genererImageOpenRouter(input: {
  modele: string;
  prompt: string;
  images: string[];
}): Promise<ImageGeneree> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DELAI_MS);
  const debut = Date.now();
  try {
    let res: Response;
    try {
      // Par lib/llm.ts : fonction du forfait, budget IA du mois et appel du jour vérifiés AVANT la requête
      // (QuotaDepasse / FonctionNonIncluse remontent tels quels, rien n'est envoyé).
      res = await requeteImagesOpenRouter(
        "rendus",
        {
          model: input.modele,
          prompt: input.prompt,
          input_references: input.images.map((url) => ({ type: "image_url", image_url: { url } })),
        },
        controller.signal,
      );
    } catch (e) {
      if (estQuotaDepasse(e) || estFonctionNonIncluse(e)) throw e;
      if ((e as Error).name === "AbortError") throw new Error(messageErreur(408, ""));
      throw new Error(`Impossible de joindre OpenRouter — ${(e as Error).message}`);
    }

    if (!res.ok) {
      const t = await res.text().catch(() => "");
      throw new Error(messageErreur(res.status, t));
    }

    const d = await res.json();
    const img = d?.data?.[0];
    if (!img?.b64_json) throw new Error("OpenRouter n'a retourné aucune image — réessayez.");
    const usage = d?.usage ?? {};
    const coutUsd = nombre(usage.cost);
    if (coutUsd) void enregistrerCoutIa("rendus", coutUsd); // cumul mensuel commun à toute l'IA (lib/llm.ts)
    return {
      image: Buffer.from(String(img.b64_json), "base64"),
      mediaType: typeof img.media_type === "string" ? img.media_type : "image/png",
      coutUsd,
      jetons: {
        entree: nombre(usage.prompt_tokens),
        sortie: nombre(usage.completion_tokens),
        image: nombre(usage.completion_tokens_details?.image_tokens),
      },
      generationId: res.headers.get("x-generation-id"),
      fournisseurAmont: res.headers.get("x-provider-name"),
      dureeMs: Date.now() - debut,
    };
  } finally {
    clearTimeout(timer);
  }
}

let soldeCache: { valeur: number | null; at: number } | null = null;

/**
 * Crédit restant sur le compte OpenRouter (total_credits − total_usage), en USD.
 * Le compte est partagé avec d'autres clés : c'est ce solde qui protège les
 * outils IA du CRM. null si illisible.
 *
 * `ageMaxMs` = fraîcheur exigée du cache (partagé) : 60 s pour la vérification
 * de réserve avant un rendu, 5 min pour l'affichage de la page Rendus IA (on
 * n'interroge pas OpenRouter à chaque chargement de page).
 */
export async function creditRestantOpenRouter(ageMaxMs = 60_000, avantRequete?: (tentative: number) => Promise<void>): Promise<number | null> {
  if (soldeCache && Date.now() - soldeCache.at < ageMaxMs) return soldeCache.valeur;
  let valeur: number | null = null;
  // Deux tentatives : un accroc réseau ne doit pas bloquer un rendu (la
  // vérification refuse le rendu si le solde reste illisible).
  for (let tentative = 1; tentative <= 2 && valeur === null; tentative++) {
    // Rendu : chaque requête à OpenRouter compte un appel IA du jour (audit 2e organisation, ISO-MCP-LIMITE-03) ; un
    // refus du forfait (QuotaDepasse) remonte tel quel, hors du try : rien n'est envoyé.
    if (avantRequete) await avantRequete(tentative);
    try {
      const res = await fetch(`${OPENROUTER_BASE}/credits`, { headers: enTetesOpenRouter(), cache: "no-store" });
      if (res.ok) {
        const d = (await res.json())?.data;
        const total = nombre(d?.total_credits);
        const utilise = nombre(d?.total_usage);
        if (total !== null && utilise !== null) valeur = total - utilise;
      }
    } catch {
      valeur = null;
    }
  }
  // Un solde illisible n'est pas mis en cache : on réessaiera au prochain rendu.
  if (valeur !== null) soldeCache = { valeur, at: Date.now() };
  return valeur;
}
