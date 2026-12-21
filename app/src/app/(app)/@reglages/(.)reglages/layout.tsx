import { contexteReglages } from "@/lib/reglages/serveur";
import { getOrgId } from "@/lib/organisation/contexte";
import { ONGLET_PAR_DEFAUT } from "@/lib/reglages/onglets";
import { FenetreReglages } from "@/components/reglages/fenetre";

export const dynamic = "force-dynamic";

/**
 * Gabarit de la fenêtre Réglages (route interceptée). La fenêtre et son magasin « Enregistrer tout » vivent ICI et non
 * dans la page de l'onglet : la page sous [onglet] est remontée à chaque changement d'onglet (segment dynamique),
 * le gabarit reste monté → les changements non enregistrés des autres onglets sont gardés.
 * Onglets permis : ceux de « Mon compte » (visible par tous les rôles de l'app) ; la page revérifie l'onglet demandé.
 */
export default async function GabaritFenetreReglages({ children }: { children: React.ReactNode }) {
  const [{ user, onglets }, orgId] = await Promise.all([contexteReglages(ONGLET_PAR_DEFAUT), getOrgId()]);
  return (
    <FenetreReglages onglets={onglets.map(({ id, label, icone }) => ({ id, label, icone }))} espace={`${orgId}:${user.id}`}>
      {children}
    </FenetreReglages>
  );
}
