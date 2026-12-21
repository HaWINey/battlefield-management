// Onglet « API » des Réglages : clés de l'API publique /api/v1 (ADMIN / SUPERADMIN) et adresse du connecteur MCP
// pour Claude, ChatGPT et Grok. Lecture par prismaOrg (organisation active seulement) ; la clé en clair n'est jamais relue.
import { requireRole } from "@/lib/session";
import { prismaOrg } from "@/lib/organisation/db";
import { prisma } from "@/lib/prisma";
import { baseUrl } from "@/lib/mcp/oauth";
import { LIMITE_PAR_CLE } from "@/lib/api-publique/limites";
import { GestionClesApi, type CleAffichee } from "./api-cles";

export default async function SectionApi() {
  await requireRole("SUPERADMIN", "ADMIN");
  const { db, orgId } = await prismaOrg();
  const lignes = await db.cleApi.findMany({
    where: { organizationId: orgId },
    orderBy: { createdAt: "desc" },
    select: { id: true, nom: true, prefixe: true, creeParId: true, createdAt: true, derniereUtilisation: true, revoqueeAt: true, expireAt: true },
    take: 200,
  });
  // Utilisateurs = table de la plateforme : seulement les créateurs de ces clés.
  const createurs = new Map(
    (await prisma.user.findMany({ where: { id: { in: [...new Set(lignes.map((l) => l.creeParId))] } }, select: { id: true, name: true, email: true } })).map((u) => [u.id, u.name ?? u.email]),
  );
  const cles: CleAffichee[] = lignes.map((l) => ({
    id: l.id,
    nom: l.nom,
    prefixe: l.prefixe,
    createur: createurs.get(l.creeParId) ?? "compte supprimé",
    creeeLe: l.createdAt.toISOString(),
    derniereUtilisation: l.derniereUtilisation?.toISOString() ?? null,
    revoqueeLe: l.revoqueeAt?.toISOString() ?? null,
    expireLe: l.expireAt?.toISOString() ?? null,
  }));
  const base = baseUrl();
  return (
    <div className="max-w-4xl space-y-6">
      <section className="space-y-2 rounded-lg border bg-card p-4">
        <h2 className="font-semibold">Connecteur pour assistants IA (Claude, ChatGPT, Grok)</h2>
        <p className="text-sm text-muted-foreground">
          Dans l&apos;assistant, ajouter un connecteur MCP avec l&apos;adresse ci-dessous ; la connexion se fait par OAuth (un administrateur
          autorise l&apos;accès à cette entreprise seulement). Les envois, l&apos;argent et les suppressions attendent l&apos;approbation dans Approbations IA.
        </p>
        <code className="block break-all rounded bg-muted px-2 py-1 text-sm">{base}/api/mcp</code>
      </section>
      <GestionClesApi cles={cles} base={base} limite={LIMITE_PAR_CLE} />
    </div>
  );
}
