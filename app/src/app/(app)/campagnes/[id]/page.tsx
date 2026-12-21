import { notFound } from "next/navigation";
import Link from "next/link";
import { Target, Pencil } from "lucide-react";
import { prismaOrg } from "@/lib/organisation/db";
import { requireRole } from "@/lib/session";
import { formatDate, formatDateTime } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { LancerButton, SupprimerButton, ExclureButton, PlanificationBanner } from "./campagne-actions";
import { CampagneAnalyse, type AnalyseAffichee } from "./campagne-analyse";
import { TestEmailForm } from "../test-email-form";

const STATUT_LABEL: Record<string, string> = {
  BROUILLON: "Brouillon",
  PLANIFIEE: "Envoi planifié",
  EN_COURS: "Envoi en cours",
  RELANCE_PLANIFIEE: "Relance planifiée",
  TERMINEE: "Terminée",
};

const DEST_LABEL: Record<string, string> = {
  EN_ATTENTE: "En attente",
  ENVOYE: "Envoyé",
  ECHEC: "Échec",
  EXCLU: "Exclu",
};

const DEST_BADGE: Record<string, string> = {
  EN_ATTENTE: "bg-muted text-muted-foreground",
  ENVOYE: "bg-success-doux text-success",
  ECHEC: "bg-destructive-doux text-destructive",
  EXCLU: "bg-warning-doux text-warning",
};

export default async function CampagneDetailPage({ params }: { params: { id: string } }) {
  await requireRole("ADMIN", "OFFICE");

  const campagne = await (await prismaOrg()).db.campagne.findUnique({
    where: { id: params.id },
    include: { destinataires: { orderBy: { nom: "asc" } }, createdBy: { select: { name: true } } },
  });
  if (!campagne) notFound();

  let analyse: AnalyseAffichee | null = null;
  if (campagne.analyseIa) {
    try {
      analyse = JSON.parse(campagne.analyseIa) as AnalyseAffichee;
    } catch {
      analyse = null;
    }
  }
  const relancePartie = campagne.destinataires.some((d) => d.relanceEnvoyeAt);

  const stats = {
    total: campagne.destinataires.length,
    envoyes: campagne.destinataires.filter((d) => d.statut === "ENVOYE").length,
    echecs: campagne.destinataires.filter((d) => d.statut === "ECHEC").length,
    exclus: campagne.destinataires.filter((d) => d.statut === "EXCLU").length,
    relances: campagne.destinataires.filter((d) => d.relanceEnvoyeAt).length,
  };

  return (
    <div>
      <PageHeader title={campagne.nom} description={`Campagne courriel · ${STATUT_LABEL[campagne.statut]}`}>
        <Badge variant={campagne.statut === "TERMINEE" ? "secondary" : "default"}>
          {STATUT_LABEL[campagne.statut]}
        </Badge>
        {campagne.statut === "BROUILLON" && (
          <Button asChild variant="outline">
            <Link href={`/campagnes/${campagne.id}/modifier`}>
              <Pencil className="h-4 w-4" /> Modifier
            </Link>
          </Button>
        )}
        {campagne.statut === "BROUILLON" && (
          <LancerButton id={campagne.id} nbDestinataires={stats.total} />
        )}
        {(campagne.statut === "BROUILLON" || campagne.statut === "TERMINEE") && (
          <SupprimerButton id={campagne.id} />
        )}
      </PageHeader>

      {campagne.statut === "PLANIFIEE" && campagne.envoiPlanifieAt && (
        <div className="mb-6">
          <PlanificationBanner id={campagne.id} envoiAtIso={campagne.envoiPlanifieAt.toISOString()} />
        </div>
      )}

      {(campagne.statut === "BROUILLON" || campagne.statut === "PLANIFIEE") && (
        <Card className="mb-6">
          <CardContent className="space-y-2 pt-6">
            <p className="text-sm font-medium">Envoyer un test</p>
            <p className="text-xs text-muted-foreground">
              Recevez ce courriel tel qu&apos;il partira (destinataire exemple, pied de désabonnement inclus)
              avant de l&apos;envoyer à toute la liste.
            </p>
            <TestEmailForm sujet={campagne.sujet} corps={campagne.corps} estHtml={campagne.estHtml} />
          </CardContent>
        </Card>
      )}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="pt-6">
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <Target className="h-4 w-4 text-primary/70" /> Objectif
            </p>
            <p className="mt-1 text-sm font-medium">{campagne.objectif ?? "—"}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <p className="text-xs text-muted-foreground">Envoyés</p>
            <p className="text-2xl font-bold tabular-nums">
              {stats.envoyes}/{stats.total}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <p className="text-xs text-muted-foreground">Relances envoyées</p>
            <p className="text-2xl font-bold tabular-nums">{stats.relances}</p>
            {campagne.relanceJours && (
              <p className="text-xs text-muted-foreground">à J+{campagne.relanceJours}</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <p className="text-xs text-muted-foreground">Échecs / exclus</p>
            <p className="text-2xl font-bold tabular-nums">
              {stats.echecs} / {stats.exclus}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card className="mb-6">
        <CardHeader><CardTitle>Message</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p><span className="text-muted-foreground">Sujet :</span> <strong>{campagne.sujet}</strong></p>
          <p className="whitespace-pre-wrap rounded-md border bg-muted/30 p-3">{campagne.corps}</p>
          {campagne.relanceJours && (
            <p className="text-xs text-muted-foreground">
              Relance automatique à J+{campagne.relanceJours} pour ceux qui ne sont ni exclus ni désabonnés
              {campagne.relanceSujet ? ` · sujet : « ${campagne.relanceSujet} »` : " (même sujet)"}.
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Créée le {formatDate(campagne.createdAt)}
            {campagne.createdBy ? ` par ${campagne.createdBy.name}` : ""}
            {campagne.lanceeAt ? ` · lancée le ${formatDateTime(campagne.lanceeAt)}` : ""}
          </p>
        </CardContent>
      </Card>

      {campagne.lanceeAt && (
        <CampagneAnalyse
          campagneId={campagne.id}
          analyse={analyse}
          analyseAt={campagne.analyseIaAt ? formatDateTime(campagne.analyseIaAt) : null}
          relanceModifiable={!relancePartie}
        />
      )}

      <Card>
        <CardHeader>
          <CardTitle>Destinataires ({stats.total})</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nom</TableHead>
                <TableHead>Courriel</TableHead>
                <TableHead>Statut</TableHead>
                <TableHead>Envoyé le</TableHead>
                <TableHead>Relance</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {campagne.destinataires.map((d) => (
                <TableRow key={d.id}>
                  <TableCell className="font-medium">
                    {d.clientId ? (
                      <Link href={`/clients/${d.clientId}`} className="hover:underline">{d.nom}</Link>
                    ) : d.sousTraitantId ? (
                      <Link href="/sous-traitants" className="hover:underline">{d.nom}</Link>
                    ) : (
                      d.nom
                    )}
                  </TableCell>
                  <TableCell className="text-sm">{d.email}</TableCell>
                  <TableCell>
                    <span className={`rounded px-2 py-0.5 text-xs font-medium ${DEST_BADGE[d.statut]}`}>
                      {DEST_LABEL[d.statut]}
                    </span>
                    {d.erreur && (
                      <span className="block max-w-[220px] truncate text-xs text-destructive" title={d.erreur}>
                        {d.erreur}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-sm">
                    {d.envoyeAt ? formatDateTime(d.envoyeAt) : "—"}
                  </TableCell>
                  <TableCell className="text-sm">
                    {d.relanceEnvoyeAt ? formatDateTime(d.relanceEnvoyeAt) : "—"}
                  </TableCell>
                  <TableCell className="text-right">
                    {d.statut !== "EXCLU" && <ExclureButton destinataireId={d.id} nom={d.nom} />}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
