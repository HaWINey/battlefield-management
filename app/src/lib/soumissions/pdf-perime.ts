/**
 * L2A-32 — Le PDF généré d'une soumission ne reflète plus ses lignes (lignes modifiées à la main après la génération :
 * devis.updateQuote, devis_modifier_ligne). Même comparaison que configurerOptions (lib/soumissions/configurer.ts) :
 * lignes attendues du brouillon enregistré (aiDraft.draft) contre lignes du devis. Code PUR, testé.
 */
import { lignesDevis } from "@/lib/soumission-choix";

interface QuotePourPdf {
  pdfCustomPath: string | null;
  signedAt: Date | null;
  aiDraft: unknown;
  lignes: { description: string; montant: unknown }[];
}

export function pdfPerime(q: QuotePourPdf): boolean {
  if (!q.pdfCustomPath || q.signedAt) return false;
  const draft = (q.aiDraft as { draft?: { options?: unknown[] } } | null)?.draft;
  if (!draft?.options?.length) return false; // devis manuel ou PDF téléversé : rien à comparer
  let attendues: { description: string; montant: number }[];
  try {
    attendues = lignesDevis(draft as never);
  } catch {
    return false;
  }
  if (attendues.length !== q.lignes.length) return true;
  return attendues.some((a, i) => a.description !== q.lignes[i].description || Math.abs(a.montant - Number(q.lignes[i].montant)) > 0.005);
}
