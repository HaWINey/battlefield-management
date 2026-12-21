import { journal } from "@/lib/journal";
/**
 * Client minimal de l'API Replicate pour générer des rendus d'aménagement
 * intérieur/extérieur à partir d'une photo + une description (image-to-image).
 * Le choix du modèle est centralisé dans `modeles-rendu.ts` (catalogue +
 * `choisirModele` / `identifiantComplet`). On utilise l'endpoint « models »
 * (dernière version) pour les modèles officiels, et l'endpoint « predictions »
 * versionné quand une version est épinglée pour un modèle communautaire.
 */

import {
  choisirModele,
  identifiantComplet,
  type TacheRendu,
  type QualiteRendu,
} from "./modeles-rendu";

const BASE = "https://api.replicate.com/v1";

// Avertissement au chargement : REPLICATE_MODEL n'est plus lu (le modèle vient
// désormais du catalogue modeles-rendu.ts). Évite les surprises « je change la
// variable mais rien ne bouge ».
if (process.env.REPLICATE_MODEL) {
  journal.warn(
    `[rendu] REPLICATE_MODEL="${process.env.REPLICATE_MODEL}" est défini mais N'EST PLUS UTILISÉ : ` +
      `le modèle est choisi via le catalogue (src/lib/modeles-rendu.ts, paramètres tache/qualite). ` +
      `Vous pouvez retirer REPLICATE_MODEL du .env.`,
  );
}

export interface Prediction {
  id: string;
  status: string; // starting | processing | succeeded | failed | canceled
  output: string[] | string | null;
  error: string | null;
}

/** Résultat du lancement d'un rendu : la prédiction + le modèle et le coût. */
export interface RenduLance {
  prediction: Prediction;
  modele: { cle: string; id: string };
  coutUsd: number;
  dureeMs: number;
}

function token(): string {
  const t = process.env.REPLICATE_API_TOKEN;
  if (!t) throw new Error("REPLICATE_API_TOKEN non configurée.");
  return t;
}

/**
 * Lance une génération de rendu. `image` = data URI (base64) ou URL publique.
 * Le modèle est déterminé par `tache` / `qualite` via le catalogue ; sans
 * paramètres, le défaut du catalogue est utilisé (tâche « renovation »).
 */
export async function creerRendu(input: {
  image: string;
  instruction?: string;
  negatif?: string;
  tache?: TacheRendu;
  qualite?: QualiteRendu;
}): Promise<RenduLance> {
  const { cle, modele } = choisirModele({ tache: input.tache, qualite: input.qualite });
  // Le catalogue route aussi vers OpenRouter : ne jamais envoyer un id OpenRouter à Replicate.
  if (modele.fournisseur !== "replicate") {
    throw new Error(`Le modèle « ${cle} » passe par ${modele.fournisseur}, pas par Replicate.`);
  }
  // Le negative_prompt vient de la requête si fourni, sinon du défaut du catalogue.
  const negatif = input.negatif ?? modele.negatifDefaut;
  const entree = modele.entree({ image: input.image, instruction: input.instruction, negatif });

  // Modèle officiel (pas de version) → endpoint « models » (dernière version).
  // Modèle communautaire épinglé (version) → endpoint « predictions » versionné.
  const url = modele.version ? `${BASE}/predictions` : `${BASE}/models/${modele.id}/predictions`;
  const body = modele.version ? { version: modele.version, input: entree } : { input: entree };

  const debut = Date.now();
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => "");
    throw new Error(`Replicate ${res.status} — ${t.slice(0, 240)}`);
  }
  const d = await res.json();
  return {
    prediction: { id: d.id, status: d.status, output: d.output ?? null, error: d.error ?? null },
    modele: { cle, id: identifiantComplet(modele) },
    coutUsd: modele.prixParImage,
    dureeMs: Date.now() - debut,
  };
}

/** État d'une génération (à sonder jusqu'à succeeded/failed). */
export async function getRendu(id: string): Promise<Prediction> {
  const res = await fetch(`${BASE}/predictions/${id}`, {
    headers: { Authorization: `Bearer ${token()}` },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Replicate ${res.status}`);
  const d = await res.json();
  return { id: d.id, status: d.status, output: d.output ?? null, error: d.error ?? null };
}

/** Normalise la sortie (le modèle peut retourner une URL ou un tableau d'URLs). */
export function outputUrl(p: Prediction): string | null {
  if (!p.output) return null;
  return Array.isArray(p.output) ? p.output[p.output.length - 1] ?? null : p.output;
}
