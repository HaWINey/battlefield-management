// Approbations IA : même contenu que l'ancienne /securite/approbations (redirigée ici). Les décisions rafraîchissent
// l'onglet sur place (router.refresh + revalidatePath("/reglages/approbations")) : on reste dans la fenêtre.
import Page from "@/app/(app)/securite/approbations/page";

export default function SectionApprobations() {
  return (
    <div className="max-w-4xl">
      <Page />
    </div>
  );
}
