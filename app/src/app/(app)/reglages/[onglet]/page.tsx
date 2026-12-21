import { contexteReglages } from "@/lib/reglages/serveur";
import { accueilDuRole } from "@/lib/securite/permissions";
import { getOrgId } from "@/lib/organisation/contexte";
import { PageReglages } from "@/components/reglages/fenetre";
import { SectionReglages, type ParametresSection } from "@/components/reglages/sections";

export const dynamic = "force-dynamic";
export const metadata = { title: "Réglages" };

/** Réglages en pleine page : adresse ouverte directement (favori, courriel, rechargement). Depuis l'app → fenêtre (@reglages). */
export default async function ReglagesPage({ params, searchParams }: { params: { onglet: string }; searchParams: ParametresSection }) {
  const [{ user, onglets, actif }, orgId] = await Promise.all([contexteReglages(params.onglet), getOrgId()]);
  return (
    <PageReglages onglets={onglets.map(({ id, label, icone }) => ({ id, label, icone }))} actif={actif.id} retour={accueilDuRole(user.role)} espace={`${orgId}:${user.id}`}>
      <SectionReglages id={actif.id} searchParams={searchParams} />
    </PageReglages>
  );
}
