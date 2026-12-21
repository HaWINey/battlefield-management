import Link from "next/link";
import { PageListe } from "@/app/(app)/comptabilite/page-liste";
import { Button } from "@/components/ui/button";

export default function JournalPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  return (
    <PageListe liste="journal" basePath="/comptabilite/journal" searchParams={searchParams}>
      <Button asChild size="sm"><Link href="/comptabilite/journal/nouvelle">Nouvelle écriture</Link></Button>
    </PageListe>
  );
}
