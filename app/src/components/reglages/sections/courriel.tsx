// Onglet Courriel : page /admin/gmail (qui redirige ici). Le retour du OAuth Google arrive sur /reglages/courriel?success|error.
import Page from "@/app/(app)/admin/gmail/page";

export default function SectionCourriel({ searchParams }: { searchParams: { success?: string; error?: string } }) {
  return <Page searchParams={Promise.resolve(searchParams)} />;
}
