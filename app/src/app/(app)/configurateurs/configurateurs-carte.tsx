import Link from "next/link";
import { Box } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/utils";
import { prismaOrg } from "@/lib/organisation/db";
import { listerGabarits } from "@/lib/configurateur-3d/serveur/service";
import { LIBELLE_STATUT } from "./libelles";
import { NouveauConfigurateur } from "./nouveau";

/** Configurateurs 3D d'un lead, d'un client ou d'un projet (onglet Matériaux). */
export async function ConfigurateursCarte({ leadId, clientId, projectId }: { leadId?: string; clientId?: string; projectId?: string }) {
  const { db } = await prismaOrg();
  const ou = leadId ? { leadId } : clientId ? { clientId } : { projectId };
  const [liste, fiches] = await Promise.all([
    db.configurateur.findMany({ where: ou, orderBy: { updatedAt: "desc" }, select: { id: true, titre: true, statut: true, version: true, updatedAt: true, _count: { select: { notes: { where: { statut: "OUVERTE" } }, choix: { where: { traiteLe: null } } } } } }),
    db.fichePiece.findMany({ where: leadId ? { leadId } : clientId ? { clientId } : { projectId }, orderBy: { updatedAt: "desc" }, select: { id: true, nom: true }, take: 30 }),
  ]);
  const gabarits = (await listerGabarits()).map((g) => ({ id: g.id, nom: g.nom }));
  return (
    <Card className="mt-4">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
        <CardTitle className="flex items-center gap-2 text-base"><Box className="h-4 w-4 text-primary" /> Configurateur 3D</CardTitle>
        <NouveauConfigurateur leadId={leadId} clientId={clientId} projectId={projectId} fiches={fiches} gabarits={gabarits} />
      </CardHeader>
      <CardContent>
        {liste.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Aucun configurateur. À partir de la fiche de mesures, Claude prépare la pièce en 3D ; le client y choisit sa disposition et ses finis, et ses choix reviennent ici.
          </p>
        ) : (
          <ul className="divide-y">
            {liste.map((c) => (
              <li key={c.id}>
                <Link href={`/configurateurs/${c.id}`} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm hover:text-primary">
                  <span className="font-medium">{c.titre}</span>
                  <span className="flex items-center gap-2 text-xs text-muted-foreground tabular-nums">
                    <Badge variant={c.statut === "CHOIX_RECUS" ? "default" : "secondary"}>{LIBELLE_STATUT[c.statut] ?? c.statut}</Badge>
                    {c._count.notes > 0 && <span>{c._count.notes} note{c._count.notes > 1 ? "s" : ""}</span>}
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
  );
}
