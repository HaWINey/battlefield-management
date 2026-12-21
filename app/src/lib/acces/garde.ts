/**
 * Gardes serveur des fonctions (module 13 R6–R7) pour les routes d'API, les pages et les actions sans action().
 */
import { getOrgId } from "@/lib/organisation/contexte";
import { droitsDe, reponseFonctionNonIncluse } from "./droits";
import { FEATURES, SANS_LECTURE, fonctionDeAction, type CleFonction, type DefinitionFonction } from "./fonctions";

const LECTURE = new Set(["GET", "HEAD", "OPTIONS"]);

export type EtatFonction = "permis" | "lecture" | "refuse";

/**
 * État d'une fonction pour l'organisation : « permis », « lecture » (désactivée mais lisible, R7) ou « refuse ».
 * Organisation indéterminable (session refusée…) : getOrgId lève, l'appelant garde son comportement d'avant.
 */
export async function etatFonction(cle: CleFonction, orgId?: string): Promise<EtatFonction> {
  const d = await droitsDe(orgId ?? (await getOrgId()));
  if (d.features[cle]) return "permis";
  // SANS_LECTURE (comptes de l'opératrice ou de la plateforme) : jamais « lecture seule », comme le menu et la page.
  if (SANS_LECTURE.includes(cle)) return "refuse";
  return (FEATURES[cle] as DefinitionFonction).lectureSeuleSiDesactive ? "lecture" : "refuse";
}

/**
 * Route d'API : 403 « Fonction non incluse dans votre accès » si la fonction manque (lecture permise en GET pour
 * une fonction lectureSeuleSiDesactive), sinon null. À appeler APRÈS l'authentification de la route.
 *   const refus = await refusFonction("comptabilite", req); if (refus) return refus;
 */
export async function refusFonction(cle: CleFonction, req?: Request, orgId?: string): Promise<Response | null> {
  const e = await etatFonction(cle, orgId);
  if (e === "permis") return null;
  if (e === "lecture" && LECTURE.has((req?.method ?? "GET").toUpperCase())) return null;
  return reponseFonctionNonIncluse(cle);
}

/** Action serveur : fonction de son nom (« domaine.verbe ») et refus si elle manque (les écritures ne sont jamais permises en lecture seule). */
export async function fonctionRefuseePourAction(nom: string): Promise<CleFonction | null> {
  const cle = fonctionDeAction(nom);
  if (!cle) return null;
  return (await etatFonction(cle)) === "permis" ? null : cle;
}
