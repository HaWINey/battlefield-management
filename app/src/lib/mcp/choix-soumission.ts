/** Choix avant génération d'une soumission, lus des arguments du connecteur (generer_soumission, regenerer_soumission…). */
import type { ChoixAvantGeneration } from "@/lib/estimate/generer-soumission";
import { affichagePrixEffectif, estAffichagePrix } from "@/lib/soumission-affichage-prix";
import { garantieDuBrouillon, type GarantieSoumission } from "@/lib/soumission-garantie";
import { versementsDe } from "@/lib/soumission-versements";

/** Schéma JSON de la garantie personnalisée (generer / regenerer). */
export const GARANTIE = {
  type: "object",
  description: "Garantie imprimée : { active: true|false, dureeMois: 1 à 240 (12 = 1 an), texte?: phrase libre qui remplace « Garantie de N an(s) sur la main-d'œuvre » }. Là où le contrat d'entreprise s'applique, ce choix ne fait que PRÉ-REMPLIR les lignes de garantie du contrat (à confirmer) : la source de vérité est contrat_garantie_modifier, et le PDF est refait à contrat_valider si la garantie diffère.",
  properties: { active: { type: "boolean" }, dureeMois: { type: "number" }, texte: { type: "string" } },
  required: ["active"],
};

/** Schéma JSON de `conception` (G3, generer / regenerer). */
export const CONCEPTION = {
  type: "boolean",
  description: "Section « Votre conception » dans le PDF et sur la page de signature (vues 3D de la version choisie par le client, image réaliste si elle existe, récapitulatif des choix) quand un configurateur 3D est lié à l'estimation, au lead ou au client. Défaut : oui à la 1re génération, le choix précédent à la régénération ; false = l'écarter ; true à la régénération = la refaire (choix les plus récents).",
};

/** Schéma JSON de `format` (plan 25, generer / regenerer). */
export const FORMAT = {
  type: "string",
  enum: ["detaille", "simple"],
  description: "Gabarit du PDF : « detaille » = format détaillé (couverture, une page par option, matériaux, prix avec rabais, ajouts, prochaines étapes ; contenu par soumission.contenuModifier) ; « simple » = gabarit d'avant. Défaut : detaille pour RENOVATION_INTERIEURE, simple pour EXTERIEUR ; à la régénération, celui de la génération précédente.",
};

/** Schéma JSON de `projetId` / `nouveauProjet` (passe 22, generer_soumission et estimation_generer_soumission). */
export const PROJET_ID = {
  type: "string",
  description: "« Ajout au projet » : id d'un projet ACTIF (planifié, en cours ou en pause) du client de l'estimation (get_client → projets). La soumission ne change pas de projet tout de suite : à la SIGNATURE, elle s'ajoute au plan de ce projet au lieu d'en ouvrir un nouveau (remerciement simple au client, sans nouveau dépôt, aucun courriel ni texto de plus). Si ce projet est fermé d'ici là (terminé, annulé, fusionné), un nouveau projet est ouvert et l'admin est avisé. Refusé si le projet n'est pas un projet actif de ce client, ou si l'estimation n'a pas de fiche client. Absent = nouveau projet à la signature (comportement habituel).",
};
export const NOUVEAU_PROJET = {
  type: "boolean",
  description: "true = « Nouveau projet » choisi explicitement (comportement habituel ; retire l'avis « ce client a déjà un projet actif »). Jamais avec projetId.",
};

/** Choix avant génération lus des arguments du connecteur (mêmes noms partout). */
export function choixMcp(a: Record<string, unknown>): ChoixAvantGeneration {
  const g = a.garantie && typeof a.garantie === "object" ? (a.garantie as Record<string, unknown>) : null;
  return {
    versements: Array.isArray(a.versements) ? a.versements.map(Number) : null,
    garantie2ans: typeof a.garantie2ans === "boolean" ? a.garantie2ans : null,
    garantie: g ? { active: g.active === true, dureeMois: Number(g.dureeMois ?? 24), texte: typeof g.texte === "string" ? g.texte : null } : null,
    recommandee: typeof a.recommandee === "number" ? a.recommandee : a.recommandee === null ? null : undefined,
    dateValidite: typeof a.dateValidite === "string" && a.dateValidite.trim() ? a.dateValidite.trim() : null,
    conception: typeof a.conception === "boolean" ? a.conception : null,
    format: a.format === "detaille" || a.format === "simple" ? a.format : null,
    // Passe 22 — « Ajout au projet » (génération seulement) : erreurChoix refuse les deux ensemble.
    projetId: typeof a.projetId === "string" ? a.projetId : null,
    nouveauProjet: a.nouveauProjet === true ? true : null,
  };
}

/**
 * Choix EN VIGUEUR d'une soumission (lecture, get_quote) : ceux imprimés à la dernière génération (brouillon `aiDraft`)
 * et le prix des options sur la page de signature (choix du devis, sinon réglage de l'entreprise).
 * `null` = aucun brouillon enregistré (devis manuel) ; regenerer_soumission reprend ces choix s'ils ne sont pas fournis.
 */
export function choixEnVigueur(aiDraft: unknown, affichageDevis: unknown, affichageEntreprise: unknown) {
  const draft = aiDraft && typeof aiDraft === "object" ? ((aiDraft as { draft?: Record<string, unknown> }).draft ?? null) : null;
  const affichagePrixOptions = { enVigueur: affichagePrixEffectif(affichageDevis, affichageEntreprise), choixDuDevis: estAffichagePrix(affichageDevis) ? affichageDevis : null };
  if (!draft) return { versements: null, garantie: null, recommandee: null, affichagePrixOptions, note: "Aucun brouillon enregistré (devis manuel) : pas de versements / garantie / recommandation imprimés." };
  const garantie = garantieDuBrouillon(draft as { garantie?: GarantieSoumission | null; garantie2ans?: boolean });
  return {
    versements: versementsDe({ acomptePct: Number(draft.acomptePct), versements: draft.versements as number[] | null }),
    garantie: garantie ? { active: true, dureeMois: garantie.dureeMois, texte: garantie.texte } : { active: false },
    recommandee: typeof draft.recommandee === "number" ? draft.recommandee : null,
    conception: draft.sansConception === true ? "écartée" : draft.conception ? "incluse" : "aucun configurateur lié",
    format: draft.format === "detaille" || draft.format === "simple" ? draft.format : draft.contenu ? "detaille" : "simple",
    affichagePrixOptions,
  };
}
