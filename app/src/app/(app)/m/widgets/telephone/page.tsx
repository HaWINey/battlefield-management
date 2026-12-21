import { VueTelephone } from "../../../widgets/telephone/vue";

export const dynamic = "force-dynamic";
export const metadata = { title: "Widgets sur le téléphone" };

/** Vague 18 : liens de widgets pour l'écran d'accueil du téléphone (Scriptable sur iPhone, KWGT sur Android). */
export default function PageMWidgetsTelephone() {
  return <VueTelephone retour="/m/widgets" />;
}
