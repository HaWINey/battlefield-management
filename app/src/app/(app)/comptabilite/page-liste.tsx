import { requireFinance } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { PageHeader } from "@/components/page-header";
import { LISTES } from "@/lib/accounting/listes";
import { ComptabiliteNav } from "./comptabilite-nav";
import { TableauCompta } from "./tableau-compta";

type Db = Parameters<(typeof LISTES)[string]["charger"]>[0];

/** Gabarit commun des listes du module : bandeau, navigation des centres, boutons, liste filtrable. */
export async function PageListe({
  liste,
  basePath,
  searchParams,
  titre,
  children,
}: {
  liste: string;
  basePath: string;
  searchParams: Record<string, string | string[] | undefined>;
  titre?: string;
  /** Boutons d'action (à droite du bandeau). */
  children?: React.ReactNode;
}) {
  await requireFinance();
  const db = prismaPourOrg(prisma, await getOrgId()) as unknown as Db;
  const def = LISTES[liste];
  return (
    <div>
      <PageHeader title={titre ?? def.titre} description={def.description}>{children}</PageHeader>
      <ComptabiliteNav />
      <TableauCompta liste={liste} db={db} searchParams={searchParams} basePath={basePath} />
    </div>
  );
}
