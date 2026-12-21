/**
 * Plans cotés du relevé pour la page publique d'un sous-traitant (demande de prix d'un projet) : plan de la pièce et
 * élévation de chaque mur, tirés de la COPIE NEUTRE de la fiche (aucun nom, aucune note, références renumérotées).
 * Garde-fou : la copie neutre ET le SVG produit sont relus contre les infos du client ; au moindre doute, la pièce
 * n'a pas de dessin (la page garde alors sa liste de mesures en texte). Jamais d'erreur vers la page publique.
 */
import { journal } from "@/lib/journal";
import { ficheSansClient, fuitesClient } from "@/lib/fiches/aval/plan-sans-client";
import { elevationEnSvg, elevationsFiche } from "@/lib/fiches/guide/elevation";
import { rendrePlanSvg } from "@/lib/fiches/plan-svg";
import { chargerContexte } from "@/lib/fiches/sorties/serveur";

export interface PlansAnonymes {
  /** SVG du plan coté vu de dessus. */
  plan: string;
  /** SVG de la vue de face de chaque mur MESURÉ (longueur et hauteur) : un mur schématique montrerait des cotes supposées. */
  elevations: string[];
}

const MAX_ELEVATIONS = 8;

export async function plansAnonymes(ficheIds: string[]): Promise<Map<string, PlansAnonymes>> {
  const out = new Map<string, PlansAnonymes>();
  for (const id of ficheIds.slice(0, 6)) {
    try {
      const ctx = await chargerContexte(id);
      const saisie = ctx.fiche.saisie;
      if (saisie.murs.length < 3 || !saisie.murs.some((m) => m.longueur.mm !== null)) continue;
      const neutre = ficheSansClient(saisie);
      if (fuitesClient(neutre, ctx.infos).length) continue;
      const plan = rendrePlanSvg(neutre, { unite: "po" });
      const elevations = elevationsFiche(neutre, { unite: "pi-po" }).filter((e) => !e.schematique).slice(0, MAX_ELEVATIONS).map((e) => elevationEnSvg(e, { largeurPx: 900 }));
      if (fuitesClient([plan, ...elevations].join("\n"), ctx.infos).length) continue;
      out.set(id, { plan, elevations });
    } catch (err) {
      journal.warn("[prix-projet] plan anonyme du relevé", err);
    }
  }
  return out;
}
