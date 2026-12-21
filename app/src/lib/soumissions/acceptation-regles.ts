/**
 * Règles PURES de l'acceptation d'une soumission (L2A-26, L2A-28), partagées par la route de signature en ligne
 * (api/public/soumission/[id]/[sig]/signer) et « Signée sur papier » (devis.marquerSigneeSurPapier) :
 * - options retenues et montants (jamais ceux du navigateur) ;
 * - prix à signer quand un rabais de signature rapide est en cours.
 * Aucun accès à la base : testé dans acceptation-regles.test.ts.
 */
import { avecChoixParRoles, contexteOptions, montantsSelection, type LigneDevisBrute } from "./selection-publique";
import { ID_RABAIS_ENSEMBLE, LIBELLE_RABAIS_ENSEMBLE } from "./contenu-pdf";
import { totauxAvecRabais, type OffreRabais } from "@/lib/soumission-rabais";
import { instantQuebec, partiesQuebec } from "@/lib/fuseau-quebec";

export interface Totaux4 { sousTotal: number; tps: number; tvq: number; total: number }
// `type` (pas `interface`) : assignable au JSON de Prisma (signedOptions).
export type OptionRetenue = { id: string; description: string; montant: number };

export type ResultatOptions =
  | { ok: true; optionsRetenues: OptionRetenue[] | null; totauxChoisis: Totaux4 | null }
  | { ok: false; erreur: string; aChoisir: boolean };

/**
 * Options retenues (plan 24 : rôles BASE / CHOIX / AJOUT ; forfait = un choix exact) et leurs montants.
 * Soumission sans choix à faire : `optionsRetenues` et `totauxChoisis` null (le devis est signé en entier).
 */
export function optionsAcceptees(lignes: LigneDevisBrute[], aiDraft: unknown, optionIds: unknown): ResultatOptions {
  const ctx = contexteOptions(lignes, aiDraft);
  const aChoisir = avecChoixParRoles(ctx) || ctx.regles.source === "forfait";
  if (!aChoisir) return { ok: true, optionsRetenues: null, totauxChoisis: null };
  if (!Array.isArray(optionIds)) return { ok: false, erreur: "Choisissez vos options avant de signer (rechargez la page si elles ne s'affichent pas).", aChoisir: true };
  const m = montantsSelection(ctx, optionIds.filter((x): x is string => typeof x === "string"));
  if (!m.ok) return { ok: false, erreur: m.erreur, aChoisir: true };
  const optionsRetenues: OptionRetenue[] = m.options.map((o) => ({ id: o.id, description: o.description, montant: o.montant }));
  // Plan 25 : rabais « si on fait tout » = une ligne négative des options signées (facture, contrat, copie signée).
  if (m.rabais > 0) optionsRetenues.push({ id: ID_RABAIS_ENSEMBLE, description: LIBELLE_RABAIS_ENSEMBLE, montant: -m.rabais });
  return { ok: true, optionsRetenues, totauxChoisis: { sousTotal: m.ht, tps: m.tps, tvq: m.tvq, total: m.ttc } };
}

export type ResultatPrix =
  | { ok: true; totaux: Totaux4; rabaisHt: number }
  | { ok: false; totalServeur: number; rabaisTermine: boolean };

/**
 * Prix signé. Rabais de signature rapide EN COURS (fin + 2 min de grâce au serveur) : le décompte du navigateur s'arrête
 * à la fin exacte, donc un client qui signe pendant la grâce voit déjà le prix régulier. Les DEUX montants sont alors
 * acceptés et le client signe celui qu'il a sous les yeux (`totalAttendu`). Sans `totalAttendu` : rabais appliqué s'il est
 * en cours (comportement d'avant). Montant inconnu : refus, avec le total du serveur.
 */
export function prixASigner(regulier: Totaux4, offre: Pick<OffreRabais, "etat" | "type" | "valeur"> | null, totalAttendu: unknown): ResultatPrix {
  const candidats: { totaux: Totaux4; rabaisHt: number }[] = [];
  if (offre?.etat === "EN_COURS") {
    const t = totauxAvecRabais(regulier.sousTotal, offre);
    if (t.rabais > 0) candidats.push({ totaux: { sousTotal: t.ht, tps: t.tps, tvq: t.tvq, total: t.ttc }, rabaisHt: t.rabais });
  }
  candidats.push({ totaux: regulier, rabaisHt: 0 });
  if (typeof totalAttendu !== "number") return { ok: true, ...candidats[0] };
  const bon = candidats.find((c) => Math.abs(c.totaux.total - totalAttendu) <= 0.011);
  if (bon) return { ok: true, ...bon };
  return { ok: false, totalServeur: candidats[0].totaux.total, rabaisTermine: offre?.etat === "TERMINEE" };
}

const RX_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** « Signée sur papier » : midi, heure de Québec, du jour saisi (aujourd'hui → maintenant). null = date invalide ou future. */
export function instantSignaturePapier(date: string | null | undefined, maintenant: Date = new Date()): Date | null {
  if (!date) return maintenant;
  const m = RX_DATE.exec(date.trim());
  if (!m) return null;
  const t = instantQuebec(Number(m[1]), Number(m[2]), Number(m[3]), 12, 0);
  if (Number.isNaN(t.getTime())) return null;
  const p = partiesQuebec(t);
  if (p.annee !== Number(m[1]) || p.mois !== Number(m[2]) || p.jour !== Number(m[3])) return null; // ex. 2026-02-31
  // Jour même (midi pas encore passé) : maintenant ; jour futur : refusé.
  if (t.getTime() > maintenant.getTime()) {
    const aujourdHui = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(maintenant);
    return aujourdHui === date.trim() ? maintenant : null;
  }
  return t;
}


/**
 * L4-14 — Mode de signature d'une soumission signée, sans colonne en base : la signature en ligne enregistre TOUJOURS
 * l'image tracée (`signaturePath`, route signer) ; « Signée sur papier » n'en enregistre jamais. null = pas signée.
 */
export function modeSignatureDevis(q: { signedAt: Date | null; signaturePath: string | null }): "en_ligne" | "papier" | null {
  if (!q.signedAt) return null;
  return q.signaturePath ? "en_ligne" : "papier";
}

/** Note posée sur la photo du contrat signé sur papier (Document, catégorie CONTRAT) : sert aussi à la retrouver. */
export const notePhotoContratPapier = (numero: string) => `Contrat signé sur papier — ${numero}`;
