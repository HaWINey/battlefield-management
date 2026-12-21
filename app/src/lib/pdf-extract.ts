import { journal } from "@/lib/journal";
/**
 * Extrait les montants d'un PDF de soumission via parsing + IA.
 * IA : OpenRouter si configuré (fiable), sinon le LLM local (Ollama).
 */
import { getLlm, getAnalystLlm, extractJson, type LlmProvider } from "@/lib/llm";

export interface ExtractedQuoteData {
  sousTotal: number | null;
  tps: number | null;
  tvq: number | null;
  total: number | null;
  lignes: { description: string; quantite: number; prixUnitaire: number; montant: number }[];
  notes: string | null;
}

/** Coerce une valeur IA (« 1 234,56 $ », "1234.56", nombre) en nombre ou null. */
function num(v: unknown): number | null {
  if (typeof v === "number" && isFinite(v)) return v;
  if (typeof v === "string") {
    const cleaned = v.replace(/[^\d.,-]/g, "").replace(/\s/g, "");
    // format FR « 1 234,56 » → 1234.56
    const normalized = cleaned.includes(",") && !cleaned.includes(".")
      ? cleaned.replace(",", ".")
      : cleaned.replace(/,/g, "");
    const n = Number(normalized);
    return isFinite(n) && normalized !== "" ? n : null;
  }
  return null;
}

async function parsePdfText(buffer: Buffer): Promise<string | null> {
  try {
    // Import direct du module interne : l'index de pdf-parse exécute du code
    // de « debug » qui plante dans un build Next (fichier de test introuvable).
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const pdfParse = require("pdf-parse/lib/pdf-parse.js");
    const data = await pdfParse(buffer);
    return typeof data?.text === "string" ? data.text : null;
  } catch (e) {
    journal.error("[pdf-extract] Erreur parsing PDF:", (e as Error).message);
    return null;
  }
}

export async function extractFromPdf(buffer: Buffer): Promise<ExtractedQuoteData | null> {
  const text = await parsePdfText(buffer);
  if (!text || text.trim().length < 10) {
    journal.error("[pdf-extract] PDF vide ou illisible (scanné sans OCR?)");
    return null;
  }

  // OpenRouter (si clé configurée) est nettement plus fiable pour le JSON
  // structuré que le modèle local; on garde Ollama en secours.
  let llm: LlmProvider;
  let excerptLen = 4000;
  if (process.env.OPENROUTER_API_KEY) {
    llm = getAnalystLlm();
    excerptLen = 8000;
  } else {
    llm = getLlm();
  }
  const excerpt = text.slice(0, excerptLen);

  try {
    const raw = await llm.complete({
      system: `Tu es un assistant qui extrait les données financières d'un texte de soumission/devis. Réponds UNIQUEMENT en JSON valide.`,
      messages: [
        {
          role: "user",
          content: `Voici le texte extrait d'un PDF de soumission. Extrais les montants.

TEXTE DU PDF :
---
${excerpt}
---

Réponds en JSON avec cette structure exacte :
{
  "sousTotal": <nombre ou null>,
  "tps": <nombre ou null>,
  "tvq": <nombre ou null>,
  "total": <nombre ou null>,
  "lignes": [{"description": "...", "quantite": 1, "prixUnitaire": 100, "montant": 100}],
  "notes": "<texte libre résumant le projet ou null>"
}

Règles :
- Les montants sont en dollars canadiens (les nombres SANS symbole ni espace, point décimal)
- TPS = taxe fédérale (~5%), TVQ = taxe provinciale (~9.975%)
- "total" = le grand total taxes incluses
- Si tu ne trouves pas un montant, mets null
- Pour les lignes, extrais les items facturés avec prix
- Sois précis sur les nombres (pas d'arrondi)`,
        },
      ],
      json: true,
      temperature: 0.1,
      maxTokens: 1500,
    });

    const parsed = extractJson<Record<string, unknown>>(raw);
    if (!parsed) {
      journal.error(`[pdf-extract] ${llm.name} n'a pas retourné de JSON valide`);
      return null;
    }

    const lignesRaw = Array.isArray(parsed.lignes) ? parsed.lignes : [];
    const result: ExtractedQuoteData = {
      sousTotal: num(parsed.sousTotal),
      tps: num(parsed.tps),
      tvq: num(parsed.tvq),
      total: num(parsed.total),
      lignes: lignesRaw
        .map((l) => {
          const o = l as Record<string, unknown>;
          return {
            description: String(o.description ?? "").slice(0, 300),
            quantite: num(o.quantite) ?? 1,
            prixUnitaire: num(o.prixUnitaire) ?? 0,
            montant: num(o.montant) ?? 0,
          };
        })
        .filter((l) => l.description.trim().length > 0),
      notes: typeof parsed.notes === "string" && parsed.notes.trim() ? parsed.notes.trim() : null,
    };

    // Compléter les trous évidents plutôt que laisser des zéros trompeurs.
    if (result.total === null && result.sousTotal !== null) {
      result.total =
        Math.round((result.sousTotal + (result.tps ?? 0) + (result.tvq ?? 0)) * 100) / 100;
    }
    if (result.sousTotal === null && result.total !== null && result.tps !== null && result.tvq !== null) {
      result.sousTotal = Math.round((result.total - result.tps - result.tvq) * 100) / 100;
    }

    return result;
  } catch (e) {
    journal.error("[pdf-extract] Erreur IA:", (e as Error).message);
    return null;
  }
}
