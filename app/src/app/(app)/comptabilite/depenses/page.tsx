import Link from "next/link";
import { Plus, ScanLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageListe } from "../page-liste";

export default function DepensesPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  return (
    <PageListe liste="depenses" basePath="/comptabilite/depenses" searchParams={searchParams}>
      <Button asChild variant="outline" className="gap-2"><Link href="/scanner"><ScanLine className="h-4 w-4" /> Scanner un reçu (IA)</Link></Button>
      <Button asChild className="gap-2"><Link href="/comptabilite/depenses/nouvelle"><Plus className="h-4 w-4" /> Nouvelle dépense</Link></Button>
    </PageListe>
  );
}
