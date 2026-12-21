/**
 * Réglages des options du configurateur (reglages-options.ts), côté serveur : lecture et écriture dans l'AppSetting
 * `configurateur:options` de l'organisation (lib/reglages.ts), application à un configurateur EXISTANT seulement sur
 * demande (« appliquer à ce configurateur » : nouvelle version). L'appelant contrôle le rôle.
 */

import { reglagesOrg } from "@/lib/reglages";
import { FAMILLE_DU_ROLE } from "../materials/catalogue";
import { appliquerReglagesOptions, CLE_REGLAGE_OPTIONS, erreursReglages, reglagesOptionsValides, type ReglagesOptions } from "../reglages-options";
import { descriptionRegles } from "../scene/regles";
import type { ConfigScene, RoleFini } from "../scene/schema";
import { catalogueOrg, chargerConfigurateur, ErreurConfigurateur, modifierConfigurateur, type ResultatModification } from "./service";

export async function lireReglagesOptions(): Promise<ReglagesOptions> {
  return reglagesOptionsValides(await (await reglagesOrg()).lire(CLE_REGLAGE_OPTIONS));
}

/** Réglages + règles (avec leur état) pour la page et le MCP. */
export async function etatReglagesOptions() {
  const r = await lireReglagesOptions();
  return { reglages: r, regles: descriptionRegles(null, r.reglesDesactivees) };
}

/** Enregistre (remplace) les réglages ; refusé si un défaut sort des valeurs, une céramique est impossible, un fini inconnu. */
export async function ecrireReglagesOptions(brut: unknown): Promise<ReglagesOptions> {
  const r = reglagesOptionsValides(brut);
  const catalogue = await catalogueOrg({ inclureInactifs: true });
  const erreurs = erreursReglages(r, catalogue, FAMILLE_DU_ROLE as Partial<Record<RoleFini, string>>);
  if (erreurs.length) throw new ErreurConfigurateur(erreurs.join("\n"));
  await (await reglagesOrg()).ecrire(CLE_REGLAGE_OPTIONS, JSON.stringify(r));
  return r;
}

/** Scène de départ d'un NOUVEAU configurateur (coquille, gabarit intégré) avec les réglages de l'entreprise. */
export async function sceneAvecReglages(scene: ConfigScene): Promise<ConfigScene> {
  const r = await lireReglagesOptions();
  return appliquerReglagesOptions(scene, r, { amenagements: true }).scene;
}

/** Applique les réglages de l'entreprise à UN configurateur existant (nouvelle version ; jamais automatique). */
export async function appliquerReglagesConfigurateur(auteur: { nom: string }, id: string): Promise<ResultatModification & { changements?: string[] }> {
  const c = await chargerConfigurateur(id);
  if (!c) throw new ErreurConfigurateur("Configurateur introuvable.");
  const { scene, changements } = appliquerReglagesOptions(c.scene as unknown as ConfigScene, await lireReglagesOptions(), { amenagements: true });
  if (!changements.length) return { ok: true, resume: ["Aucun réglage d'entreprise à appliquer."], changements };
  const r = await modifierConfigurateur(auteur, id, [{ op: "scene.remplacer", scene }], `Réglages de l'entreprise appliqués : ${changements.join(" ; ")}`);
  return { ...r, changements };
}
