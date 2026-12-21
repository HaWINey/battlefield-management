/**
 * Recalcul d'une estimation (moteur pur + catalogue à jour), résultat gardé (statut CALCULE). SANS contrôle de rôle :
 * l'appelant le fait (action de l'écran : requireRole ; MCP : jeton). Une estimation verrouillée garde son résultat figé.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { chargerCatalogue } from "@/lib/estimate/charger";
import { estimer } from "@/lib/estimate/engine";
import { lireRefReleve } from "@/lib/estimate/releve";
import { lireRefImage } from "@/lib/estimate/mesure-image";
import { elementsManquants } from "@/lib/estimate/prix-web";
import { ignorerErreur } from "@/lib/journal";
import type { AjustementLigne, AjustementOption, ResultatEstimation, TypeSoumission } from "@/lib/estimate/types";

type Mesures = Record<string, number | string | boolean>;

export async function recalculerEstimation(id: string): Promise<{ ok: true; resultat: ResultatEstimation } | { ok: false; error: string }> {
  const e = await (await prismaOrg()).db.estimate.findUnique({ where: { id }, include: { options: { orderBy: { numero: "asc" }, include: { lignes: { orderBy: { ordre: "asc" } } } } } });
  if (!e) return { ok: false, error: "Estimation introuvable" };
  if (e.statut === "VERROUILLE" && e.resultat) return { ok: true, resultat: e.resultat as unknown as ResultatEstimation };
  try {
    const cat = await chargerCatalogue(e.typeSoumission as TypeSoumission);
    const resultat = estimer(cat, {
      options: e.options.map((o) => ({ numero: o.numero, titre: o.titre, inclusDansForfait: o.inclusDansForfait, ajustements: (o.ajustements as AjustementOption[] | null) ?? undefined, gamme: o.gamme, groupeGamme: o.groupeGamme, lignes: o.lignes.map((l) => ({ assemblyCode: l.assemblyCode, mesures: l.mesures as Mesures, facteursLigne: (l.facteursLigne as Record<string, string> | null) ?? undefined, ajustements: (l.ajustements as AjustementLigne[] | null) ?? undefined, aConfirmer: l.sourceMesure === "IA", aMesurer: lireRefReleve(l.sourceMesure, l.sourceRef)?.estimees, mesureCarte: lireRefImage(l.sourceMesure, l.sourceRef)?.source === "CARTE" })) })),
      facteurs: (e.facteurs as Record<string, string>) ?? {},
      contingencePct: e.contingencePct === null ? null : Number(e.contingencePct),
      distanceKm: e.distanceKm === null ? null : Number(e.distanceKm),
      tempsTrajetMin: e.tempsTrajetMin,
      maintenant: new Date().toISOString(),
    });
    await (await prismaOrg()).db.estimate.update({ where: { id }, data: { resultat: resultat as never, calculeLe: new Date(), statut: "CALCULE", pricingPolicyId: resultat.versions.pricingPolicyId } });
    // Prix manquants : recherche sur le web en arrière-plan (au mieux ; jamais bloquant pour le calcul).
    if (elementsManquants(resultat).length) {
      await import("@/lib/estimate/prix-web-serveur").then((m) => m.planifierRecherchePrix(id, { resultat })).catch(ignorerErreur("prix-web.planifier"));
    }
    return { ok: true, resultat };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}
