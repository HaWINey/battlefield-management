import Link from "next/link";
import { requireRole } from "@/lib/session";
import { exigerFonctionActive } from "@/lib/acces/droits";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/utils";
import { prismaOrg } from "@/lib/organisation/db";
import { LIBELLE_STATUT } from "./libelles";
import { NouveauConfigurateur } from "./nouveau";
import { listerGabarits } from "@/lib/configurateur-3d/serveur/service";

export const dynamic = "force-dynamic";

/** Tous les configurateurs 3D de l'entreprise. */
export default async function ConfigurateursPage() {
  await exigerFonctionActive("fiches");
  await requireRole("ADMIN", "OFFICE");
  const { db } = await prismaOrg();
  const liste = await db.configurateur.findMany({
    where: { statut: { not: "ARCHIVE" } }, orderBy: { updatedAt: "desc" }, take: 200,
    select: { id: true, titre: true, statut: true, version: true, updatedAt: true, lead: { select: { title: true } }, client: { select: { name: true } }, _count: { select: { notes: { where: { statut: "OUVERTE" } }, choix: { where: { traiteLe: null } } } } },
  });
  // « Nouveau » : n'importe quelle fiche de mesures récente (le configurateur prend le lead / client de la fiche).
  const [fiches, gabarits] = await Promise.all([
    db.fichePiece.findMany({ orderBy: { updatedAt: "desc" }, take: 60, select: { id: true, nom: true, lead: { select: { title: true } }, client: { select: { name: true } } } }),
    listerGabarits(),
  ]);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Configurateurs 3D"
        description="Pièces en 3D préparées pour les clients : disposition, finis, choix reçus. Dans un configurateur, l'onglet Mesures change chaque mesure et déplace chaque élément (cliquer dans la 3D ou glisser)."
      >
        <NouveauConfigurateur fiches={fiches.map((f) => ({ id: f.id, nom: `${f.nom} · ${f.client?.name ?? f.lead?.title ?? "sans dossier"}` }))} gabarits={gabarits.map((g) => ({ id: g.id, nom: g.nom }))} />
      </PageHeader>
      <Card>
        <CardContent className="p-0">
          {liste.length === 0 ? <p className="p-4 text-sm text-muted-foreground">Aucun configurateur pour l&apos;instant.</p> : (
            <ul className="divide-y">
              {liste.map((c) => (
                <li key={c.id}>
                  <Link href={`/configurateurs/${c.id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm hover:bg-muted/40">
                    <span><span className="font-medium">{c.titre}</span><span className="text-muted-foreground"> · {c.client?.name ?? c.lead?.title ?? "—"}</span></span>
                    <span className="flex items-center gap-2 text-xs text-muted-foreground tabular-nums">
                      <Badge variant={c.statut === "CHOIX_RECUS" ? "default" : "secondary"}>{LIBELLE_STATUT[c.statut] ?? c.statut}</Badge>
                      {c._count.notes > 0 && <span>{c._count.notes} note(s)</span>}
                      {c._count.choix > 0 && <span className="font-semibold text-primary">{c._count.choix} choix à traiter</span>}
                      v{c.version} · {formatDate(c.updatedAt)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
