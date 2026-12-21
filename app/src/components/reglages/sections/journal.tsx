// Journal : même contenu que l'ancienne /admin/journal (redirigée ici avec sa requête). Les filtres restent dans
// /reglages/journal (navigation en `replace` dans la fenêtre : ✕ ferme toujours d'un seul retour).
import Page from "@/app/(app)/admin/journal/page";

export default function SectionJournal({ searchParams }: { searchParams: { entity?: string } }) {
  return <Page searchParams={searchParams} />;
}
