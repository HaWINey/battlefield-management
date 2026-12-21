import { Bandeau, type BandeauProps } from "@/components/poste/bandeau";

/**
 * En-tête des pages du CRM = bandeau « poste de commande » (components/poste/bandeau.tsx).
 * Compact par défaut ; avec `stats` (tuiles chiffrées) il prend la taille du tableau de bord.
 */
export function PageHeader(props: BandeauProps) {
  return <Bandeau {...props} />;
}
