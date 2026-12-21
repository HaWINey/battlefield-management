import Link from "next/link";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageListe } from "../page-liste";

export default function FacturesFournisseursPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  return (
    <PageListe liste="factures-fournisseurs" basePath="/comptabilite/fournisseurs" searchParams={searchParams}>
      <Button asChild className="gap-2"><Link href="/comptabilite/fournisseurs/nouvelle"><Plus className="h-4 w-4" /> Nouvelle facture fournisseur</Link></Button>
    </PageListe>
  );
}
