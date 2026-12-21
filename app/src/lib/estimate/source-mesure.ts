/**
 * Origine des mesures d'une ligne après une saisie à la main. Seuls les paramètres MODIFIÉS perdent leur origine :
 * choisir le matériau d'une ligne mesurée au relevé ou sur la carte garde « à mesurer / à confirmer sur place »
 * pour la surface. Une ligne de l'IA devient SAISIE dès qu'on y touche (R25 : mesures vues par un humain).
 */
import { lireRefImage } from "./mesure-image";
import { lireRefReleve } from "./releve";

type Mesures = Record<string, number | string | boolean>;

export function sourceApresSaisie(sourceMesure: string, sourceRef: string | null, avant: Mesures, apres: Mesures): { sourceMesure: string; sourceRef: string | null } {
  const changees = new Set([...Object.keys(avant), ...Object.keys(apres)].filter((k) => avant[k] !== apres[k]));
  const releve = lireRefReleve(sourceMesure, sourceRef);
  if (releve) {
    const estimees = releve.estimees.filter((k) => !changees.has(k));
    return { sourceMesure: "RELEVE", sourceRef: JSON.stringify({ ...releve, estimees }) };
  }
  const image = lireRefImage(sourceMesure, sourceRef);
  if (image) {
    const params = image.params.filter((k) => !changees.has(k));
    return params.length ? { sourceMesure, sourceRef: JSON.stringify({ ...image, params }) } : { sourceMesure: "SAISIE", sourceRef: null };
  }
  return { sourceMesure: "SAISIE", sourceRef: sourceMesure === "IA" ? null : sourceRef };
}
