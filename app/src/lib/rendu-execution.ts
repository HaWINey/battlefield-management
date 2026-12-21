/**
 * Séquence d'un rendu OpenRouter payant, partagée par le rendu initial
 * (/api/ai/rendu) et la retouche (/api/ai/rendu/retouche) : mêmes garde-fous
 * de budget, même journalisation, même stockage. Une retouche coûte et compte
 * exactement comme un rendu complet.
 */

import { MODELES } from "@/lib/modeles-rendu";
import { genererImageOpenRouter } from "@/lib/openrouter-images";
import { verifierBudgetRendu, journaliserRendu, LIMITES_RENDU, type LigneeRendu } from "@/lib/rendu-budget";
import { ecrireRendu, ecrireSource } from "@/lib/rendu-fichiers";
import { verifierAvantAppelIa } from "@/lib/llm";
import { estQuotaDepasse } from "@/lib/acces/erreurs";
import { estFonctionNonIncluse } from "@/lib/acces/droits";

export interface ReponseRendu {
  ok: true;
  status: "succeeded";
  output: string;
  /** URL de la photo d'origine compressée (référence des retouches). */
  source: string | null;
  profondeur: number;
  modele: { cle: string; id: string; fournisseur: "openrouter" };
  coutUsd: number;
  coutReel: boolean;
  depenseMois: number;
  budgetMensuelUsd: number;
  dureeMs: number;
}

export type ResultatRendu = { ok: true; reponse: ReponseRendu } | { ok: false; status: number; error: string };

/** Refus du forfait (limite du jour, budget du mois, fonction absente) → réponse claire ; rien n'a été envoyé à l'IA. */
function refusIa(e: unknown): { ok: false; status: number; error: string } | null {
  if (estFonctionNonIncluse(e)) return { ok: false, status: 403, error: e.message };
  if (!estQuotaDepasse(e)) return null;
  if (e.limite === "iaAppelsParJour") return { ok: false, status: 429, error: `Limite d'appels IA atteinte pour aujourd'hui : aucun rendu n'a été lancé. ${e.message}` };
  return { ok: false, status: 429, error: e.message }; // « Budget IA du mois atteint (…) » (lib/acces/quotas.ts)
}

export async function lancerRenduOpenRouter(args: {
  user: { id: string; name?: string | null; email?: string | null };
  cle: string;
  prompt: string;
  /** Images de référence, dans l'ordre (data URI). */
  images: string[];
  /** Lignée ; `source` absent + `sourceAEcrire` fourni = rendu initial. */
  lignee: LigneeRendu;
  /** Photo d'origine compressée à conserver (rendu initial seulement), écrite après succès. */
  sourceAEcrire?: Buffer;
}): Promise<ResultatRendu> {
  const modele = MODELES[args.cle];
  if (!modele || modele.fournisseur !== "openrouter") {
    return { ok: false, status: 400, error: `Le modèle « ${args.cle} » ne passe pas par OpenRouter.` };
  }
  if (!process.env.OPENROUTER_API_KEY) {
    return { ok: false, status: 503, error: "OPENROUTER_API_KEY non configurée." };
  }

  // Même contrôle que tout appel IA (lib/llm.ts), AVANT toute requête à OpenRouter (y compris la lecture du crédit) :
  // fonction du forfait, budget IA du mois, appels IA du jour. Chaque requête OpenRouter du rendu (crédit + image)
  // compte un appel du jour. Organisation sans limite (Exemple) : rien n'est compté, comportement inchangé.
  try {
    await verifierAvantAppelIa("rendus");
  } catch (e) {
    const refus = refusIa(e);
    if (refus) return refus;
    throw e;
  }

  // Lecture du crédit : la 1re requête est couverte par le contrôle ci-dessus ; une relance (2e requête) compte un appel
  // de plus (ISO-MCP-LIMITE-03). Organisation sans limite (Exemple) : rien n'est compté, comportement inchangé.
  let verdict: Awaited<ReturnType<typeof verifierBudgetRendu>>;
  try {
    verdict = await verifierBudgetRendu(args.user.id, modele.prixParImage, async (tentative) => {
      if (tentative > 1) await verifierAvantAppelIa("rendus");
    });
  } catch (e) {
    const refus = refusIa(e);
    if (refus) return refus;
    throw e;
  }
  if (!verdict.ok) return { ok: false, status: verdict.status, error: verdict.error };

  let rendu: Awaited<ReturnType<typeof genererImageOpenRouter>>;
  try {
    rendu = await genererImageOpenRouter({ modele: modele.id, prompt: args.prompt, images: args.images });
  } catch (e) {
    const refus = refusIa(e);
    if (refus) return refus;
    throw e;
  }

  // Rendu déjà facturé à partir d'ici : on journalise même si l'écriture échoue.
  // PNG ~2,1 Mo → JPEG q90 (~300 Ko). Ratio du rendu conservé tel quel
  // (il diffère légèrement de la photo : pas de superposition pixel à pixel).
  const fichier = await ecrireRendu(rendu.image).catch((e: Error) => e);
  let source = args.lignee.source;
  if (!source && args.sourceAEcrire) {
    source = (await ecrireSource(args.sourceAEcrire).catch(() => null))?.nom ?? null;
  }
  await journaliserRendu({
    user: args.user,
    cle: args.cle,
    modele: modele.id,
    coutUsd: rendu.coutUsd,
    estimationUsd: modele.prixParImage,
    jetons: rendu.jetons,
    generationId: rendu.generationId,
    fournisseurAmont: rendu.fournisseurAmont,
    dureeMs: rendu.dureeMs,
    fichier: fichier instanceof Error ? null : fichier.nom,
    tailleOctets: fichier instanceof Error ? null : fichier.tailleOctets,
    lignee: { ...args.lignee, source },
  });
  if (fichier instanceof Error) {
    return { ok: false, status: 500, error: `Rendu généré (et facturé) mais impossible de l'enregistrer sur le serveur — ${fichier.message}` };
  }

  const cout = rendu.coutUsd ?? modele.prixParImage;
  return {
    ok: true,
    reponse: {
      ok: true,
      status: "succeeded",
      output: fichier.url,
      source: source ? `/api/ai/rendu/fichier/${source}` : null,
      profondeur: args.lignee.profondeur,
      modele: { cle: args.cle, id: modele.id, fournisseur: "openrouter" },
      coutUsd: cout,
      coutReel: rendu.coutUsd !== null,
      depenseMois: verdict.depenseMois + cout,
      budgetMensuelUsd: LIMITES_RENDU.budgetMensuelUsd,
      dureeMs: rendu.dureeMs,
    },
  };
}
