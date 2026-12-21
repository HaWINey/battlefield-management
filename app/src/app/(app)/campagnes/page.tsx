import Link from "next/link";
import { Plus, Send } from "lucide-react";
import { prismaOrg } from "@/lib/organisation/db";
import { requireRole } from "@/lib/session";
import { formatDate } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const STATUT_LABEL: Record<string, string> = {
  BROUILLON: "Brouillon",
  PLANIFIEE: "Envoi planifié",
  EN_COURS: "Envoi en cours",
  RELANCE_PLANIFIEE: "Relance planifiée",
  TERMINEE: "Terminée",
};

export default async function CampagnesPage() {
  await requireRole("ADMIN", "OFFICE");

  const campagnes = await (await prismaOrg()).db.campagne.findMany({
    orderBy: { createdAt: "desc" },
    include: { destinataires: { select: { statut: true } } },
  });

  return (
    <div>
      <PageHeader
        title="Campagnes courriel"
        description="Envois en masse aux anciens clients ou sous-traitants, avec relance automatique."
      >
        <Button asChild>
          <Link href="/campagnes/nouvelle">
            <Plus className="h-4 w-4" /> Nouvelle campagne
          </Link>
        </Button>
      </PageHeader>

      <div className="rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Campagne</TableHead>
              <TableHead>Objectif</TableHead>
              <TableHead>Statut</TableHead>
              <TableHead>Envoyés</TableHead>
              <TableHead>Échecs</TableHead>
              <TableHead>Créée le</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {campagnes.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                  <Send className="mx-auto mb-2 h-8 w-8 opacity-40" />
                  Aucune campagne. Créez-en une pour recontacter vos anciens clients.
                </TableCell>
              </TableRow>
            ) : (
              campagnes.map((c) => {
                const envoyes = c.destinataires.filter((d) => d.statut === "ENVOYE").length;
                const echecs = c.destinataires.filter((d) => d.statut === "ECHEC").length;
                return (
                  <TableRow key={c.id}>
                    <TableCell className="font-medium">
                      <Link href={`/campagnes/${c.id}`} className="hover:underline">
                        {c.nom}
                      </Link>
                    </TableCell>
                    <TableCell className="max-w-[260px] truncate text-sm text-muted-foreground">
                      {c.objectif ?? "—"}
                    </TableCell>
                    <TableCell>
                      <Badge variant={c.statut === "TERMINEE" ? "secondary" : "default"}>
                        {STATUT_LABEL[c.statut]}
                      </Badge>
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {envoyes}/{c.destinataires.length}
                    </TableCell>
                    <TableCell className={echecs > 0 ? "font-medium text-destructive" : ""}>
                      {echecs}
                    </TableCell>
                    <TableCell>{formatDate(c.createdAt)}</TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
