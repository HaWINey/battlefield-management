// Réglages → Configurateur 3D : options offertes d'office dans les NOUVEAUX configurateurs (styles, valeurs, défauts,
// visibilité client, finis par rôle) et règles « de goût » désactivées. Réservé à l'ADMIN (et au SUPERADMIN).
import { requireRole } from "@/lib/session";
import { etatReglagesOptions } from "@/lib/configurateur-3d/serveur/reglages-options";
import { catalogueOrg } from "@/lib/configurateur-3d/serveur/service";
import { CLES_STYLES, STYLES } from "@/lib/configurateur-3d/scene/styles";
import { LIBELLES_ROLES, ROLES_FINIS } from "@/lib/configurateur-3d/scene/schema";
import { FAMILLE_DU_ROLE } from "@/lib/configurateur-3d/materials/catalogue";
import { reglageStyleAffiche } from "@/lib/configurateur-3d/reglages-options";
import { ReglagesConfigurateur } from "@/components/configurateur/reglages-options";
import { AMENAGEMENTS } from "@/lib/configurateur-3d/scene/amenagements";

export default async function SectionConfigurateur() {
  await requireRole("SUPERADMIN", "ADMIN");
  const [{ reglages, regles }, catalogue] = await Promise.all([etatReglagesOptions(), catalogueOrg()]);
  const styles = CLES_STYLES.map((k) => ({ cle: k, titre: STYLES[k].titre, valeurs: STYLES[k].valeurs.map((v) => ({ cle: v.cle, nom: v.nom })), reglage: reglageStyleAffiche(reglages, k) }));
  const roles = ROLES_FINIS.map((r) => ({
    role: r, titre: LIBELLES_ROLES[r], reglage: reglages.finis[r] ?? {},
    finis: catalogue.filter((c) => c.famille === FAMILLE_DU_ROLE[r]).map((c) => ({ cle: c.cle, nom: c.nom })),
  }));
  return (
    <div className="max-w-3xl">
      <ReglagesConfigurateur styles={styles} roles={roles} regles={regles} reglesDesactivees={reglages.reglesDesactivees}
        amenagements={AMENAGEMENTS.map((a) => ({ cle: a.cle, nom: a.nom }))} amenagementsReglage={reglages.amenagements ?? null} />
    </div>
  );
}
