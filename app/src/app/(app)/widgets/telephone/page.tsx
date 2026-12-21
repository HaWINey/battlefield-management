import { VueTelephone } from "./vue";

export const dynamic = "force-dynamic";
export const metadata = { title: "Widgets sur le téléphone" };

/** Vague 18 : liens de widgets pour l'écran d'accueil du téléphone (même vue que /m/widgets/telephone). */
export default function PageWidgetsTelephone() {
  return <VueTelephone retour="/widgets" />;
}
