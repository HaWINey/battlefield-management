import { PageListe } from "@/app/(app)/comptabilite/page-liste";

export default function PaiementsEmisPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  return <PageListe liste="paiements-emis" basePath="/comptabilite/achats/paiements" searchParams={searchParams} />;
}
