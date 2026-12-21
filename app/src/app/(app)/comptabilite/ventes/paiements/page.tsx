import { PageListe } from "@/app/(app)/comptabilite/page-liste";

export default function PaiementsRecusPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  return <PageListe liste="paiements-recus" basePath="/comptabilite/ventes/paiements" searchParams={searchParams} />;
}
