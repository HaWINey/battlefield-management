import { redirect } from "next/navigation";
import { cheminOnglet, ONGLET_PAR_DEFAUT } from "@/lib/reglages/onglets";

export default function Reglages() {
  redirect(cheminOnglet(ONGLET_PAR_DEFAUT));
}
