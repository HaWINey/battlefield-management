import { PageListe } from "@/app/(app)/comptabilite/page-liste";

export default function FournisseursComptaPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  return <PageListe liste="fournisseurs" basePath="/comptabilite/achats/fournisseurs" searchParams={searchParams} />;
}
