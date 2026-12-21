import { PageListe } from "@/app/(app)/comptabilite/page-liste";

export default function ClientsComptaPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  return <PageListe liste="clients" basePath="/comptabilite/ventes/clients" searchParams={searchParams} />;
}
