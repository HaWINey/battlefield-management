import { PageListe } from "@/app/(app)/comptabilite/page-liste";

export default function PlanComptablePage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  return <PageListe liste="plan-comptable" basePath="/comptabilite/plan-comptable" searchParams={searchParams} />;
}
