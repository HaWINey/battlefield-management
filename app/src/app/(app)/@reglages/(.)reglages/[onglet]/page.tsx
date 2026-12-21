import { contexteReglages } from "@/lib/reglages/serveur";
import { SectionReglages, type ParametresSection } from "@/components/reglages/sections";

export const dynamic = "force-dynamic";

/**
 * Contenu d'un onglet dans la fenêtre Réglages (navigation douce vers /reglages/<onglet> depuis l'app, route interceptée).
 * La fenêtre elle-même est dans le gabarit (../layout.tsx) : elle reste montée d'un onglet à l'autre.
 */
export default async function FenetreReglagesInterceptee({ params, searchParams }: { params: { onglet: string }; searchParams: ParametresSection }) {
  const { actif } = await contexteReglages(params.onglet);
  return <SectionReglages id={actif.id} searchParams={searchParams} />;
}
