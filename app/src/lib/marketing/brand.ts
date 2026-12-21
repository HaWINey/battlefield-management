/**
 * Profil de marque de l'entreprise — stocké dans AppSetting (marketing:brand)
 * et injecté dans les prompts des assistants marketing pour garder tout le
 * contenu généré aligné sur l'identité de la compagnie.
 */

import { reglagesOrg } from "@/lib/reglages";
import { getIdentite } from "@/lib/organisation/parametres";
import type { Identite } from "@/lib/organisation/identite";

const KEY = "marketing:brand";

export interface BrandProfile {
  nomAffichage: string;
  slogan: string;
  /** Couleurs hex de la marque, la première étant la principale. */
  couleurs: string[];
  polices: string;
  /** Ton de voix (ex. « direct, fier, artisan, québécois »). */
  tonVoix: string;
  valeurs: string;
  publicCible: string;
  /** À ne jamais faire (ex. « jamais de prix dans un post »). */
  interdits: string;
}

/** Profil par défaut (nom et signature tirés de l'identité de l'entreprise). */
export const brandParDefaut = (identite: Pick<Identite, "nom" | "signature" | "ville" | "marque">): BrandProfile => ({
  nomAffichage: identite.nom,
  slogan: "",
  // Exemple : valeurs d'origine ; autre organisation : couleurs de SA marque, public sans les métiers de Exemple.
  couleurs: identite.marque.operatrice ? ["#e0338c", "#9d174d"] : [identite.marque.primaire, identite.marque.secondaire],
  polices: "",
  tonVoix: "Direct, fier du travail bien fait, québécois, accessible",
  valeurs: "Qualité artisanale, fiabilité, respect des délais",
  publicCible: identite.marque.operatrice
    ? "Propriétaires résidentiels de Lévis/Québec, 30-65 ans, projets d'aménagement paysager, d'excavation et de pavage"
    : `Propriétaires résidentiels${identite.ville ? ` de la région de ${identite.ville}` : ""}`,
  interdits: `Jamais de prix dans les publications ou textos; toujours signer « ${identite.signature} »`,
});

export async function getBrandProfile(): Promise<BrandProfile> {
  const setting = await (await reglagesOrg()).lire(KEY);
  const DEFAULT_BRAND = brandParDefaut(await getIdentite());
  if (setting === null) return DEFAULT_BRAND;
  try {
    return { ...DEFAULT_BRAND, ...(JSON.parse(setting) as Partial<BrandProfile>) };
  } catch {
    return DEFAULT_BRAND;
  }
}

export async function saveBrandProfile(profile: BrandProfile): Promise<void> {
  const value = JSON.stringify(profile);
  await (await reglagesOrg()).ecrire(KEY, value);
}
