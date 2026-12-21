/**
 * Appel du modèle de vision pour « Remplir à partir de photos » (SERVEUR seulement).
 * Même modèle que les scans de reçus et de leads (OPENROUTER_MODEL), par lib/llm.ts : budget IA vérifié et coût
 * compté (outil « analyse-fiche »). Délai 85 s, UN seul essai : sous la limite de 100 s de Cloudflare pour la
 * requête du navigateur.
 */

import { appelOpenRouterChat } from "@/lib/llm";
import type { ImagePreparee } from "./images";

const DELAI_MS = 85_000;
const MAX_JETONS = 6000;

export async function appelerModeleVision(systeme: string, utilisateur: string, images: ImagePreparee[]): Promise<string> {
  const r = await appelOpenRouterChat({
    outil: "analyse-fiche",
    model: process.env.OPENROUTER_MODEL ?? "anthropic/claude-sonnet-4.5",
    maxTokens: MAX_JETONS,
    temperature: 0.1,
    timeoutMs: DELAI_MS,
    essais: 1,
    messages: [
      { role: "system", content: systeme },
      {
        role: "user",
        content: [
          { type: "text", text: utilisateur },
          ...images.flatMap((i) => [
            { type: "text" as const, text: `Image ${i.numero}${i.plan ? " (plan coté)" : ""} :` },
            { type: "image_url" as const, image_url: { url: `data:image/jpeg;base64,${i.jpegBase64}` } },
          ]),
        ],
      },
    ],
  });
  if (r.finishReason === "length") throw new Error("Réponse de l'IA tronquée (trop d'éléments) — essayez avec moins de photos.");
  return r.contenu;
}
