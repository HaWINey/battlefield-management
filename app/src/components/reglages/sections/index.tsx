import type { IdOnglet } from "@/lib/reglages/onglets";
import SectionCompte from "./compte";
import SectionMenu from "./menu";
import SectionEntreprise from "./entreprise";
import SectionMarque from "./marque";
import SectionUtilisateurs from "./utilisateurs";
import SectionCourriel from "./courriel";
import SectionIntegrations from "./integrations";
import SectionDisponibilites from "./disponibilites";
import SectionAbonnement from "./abonnement";
import SectionApprobations from "./approbations";
import SectionApi from "./api";
import SectionJournal from "./journal";
import SectionAvance from "./avance";
import SectionPorteAPorte from "./porte-a-porte";
import SectionTypesTravaux from "./types-travaux";
import SectionConfigurateur from "./configurateur";
import SectionProjets from "./projets";

export type ParametresSection = Record<string, string | undefined>;

/** Contenu d'un onglet (composant serveur), partagé par la fenêtre et la pleine page. */
export function SectionReglages({ id, searchParams }: { id: IdOnglet; searchParams: ParametresSection }) {
  switch (id) {
    case "compte": return <SectionCompte />;
    case "menu": return <SectionMenu />;
    case "entreprise": return <SectionEntreprise />;
    case "marque": return <SectionMarque />;
    case "utilisateurs": return <SectionUtilisateurs />;
    case "courriel": return <SectionCourriel searchParams={searchParams} />;
    case "disponibilites": return <SectionDisponibilites />;
    case "types-travaux": return <SectionTypesTravaux />;
    case "integrations": return <SectionIntegrations />;
    case "abonnement": return <SectionAbonnement />;
    case "approbations": return <SectionApprobations />;
    case "api": return <SectionApi />;
    case "journal": return <SectionJournal searchParams={searchParams} />;
    case "porte-a-porte": return <SectionPorteAPorte />;
    case "configurateur": return <SectionConfigurateur />;
    case "avance": return <SectionAvance />;
    case "projets": return <SectionProjets />;
  }
}
