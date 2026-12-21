import Link from "next/link";
import type { AuditEntity, AuditAction, Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { appelsIaDuJour, PLAFOND_APPELS_IA_PAR_JOUR } from "@/lib/ia-quota";
import { requireRole } from "@/lib/session";
import { formatDateTime, cn } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { LienReglages } from "./lien-reglages";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const ENTITY_LABEL: Record<AuditEntity, string> = {
  CLIENT: "Client",
  LEAD: "Lead",
  PROJECT: "Projet",
  QUOTE: "Devis",
  INVOICE: "Facture",
  TODO: "Tâche",
  SCHEDULE_TASK: "Échéancier",
  USER: "Utilisateur",
  TIME_CLOCK: "Pointage",
  SOUS_TRAITANT: "Sous-traitant",
  CAMPAGNE: "Campagne",
  VEHICULE: "Véhicule",
  REFERENCEMENT: "Référencement",
  FICHE_PIECE: "Fiche de pièce",
  FOURNISSEUR: "Fournisseur",
  PORTAIL_SOUS_TRAITANT: "Portail sous-traitant",
  ORGANISATION: "Entreprise",
  SESSION_SUPPORT: "Session support (plateforme)",
};

const ACTION_LABEL: Record<AuditAction, string> = {
  CREATE: "Création",
  UPDATE: "Modification",
  DELETE: "Suppression",
};

const ACTION_VARIANT: Record<AuditAction, "success" | "default" | "destructive"> = {
  CREATE: "success",
  UPDATE: "default",
  DELETE: "destructive",
};

function entityHref(type: AuditEntity, id: string): string | null {
  switch (type) {
    case "CLIENT":
      return `/clients/${id}`;
    case "LEAD":
      return `/leads/${id}`;
    case "PROJECT":
      return `/projets/${id}`;
    case "QUOTE":
      return `/devis/${id}`;
    case "USER":
      return `/reglages/utilisateurs`;
    case "FICHE_PIECE":
      return `/fiches/${id}`;
    case "FOURNISSEUR":
      return `/fournisseurs/${id}`;
    case "SOUS_TRAITANT":
      return `/sous-traitants/${id}`;
    default:
      return null;
  }
}

/** Adresse du journal : onglet des Réglages (l'ancienne /admin/journal y est redirigée avec sa requête, next.config.mjs). */
const CHEMIN = "/reglages/journal";

const FILTERS: { key: string; label: string }[] = [
  { key: "", label: "Tout" },
  ...Object.entries(ENTITY_LABEL).map(([key, label]) => ({ key, label })),
];

export default async function JournalPage({
  searchParams,
}: {
  searchParams: { entity?: string };
}) {
  await requireRole("ADMIN");

  const entity = searchParams.entity as AuditEntity | undefined;
  const where: Prisma.AuditLogWhereInput =
    entity && entity in ENTITY_LABEL ? { entityType: entity } : {};

  const [logs, appelsIa] = await Promise.all([
    (await prismaOrg()).db.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    appelsIaDuJour(),
  ]);

  return (
    <div>
      <PageHeader title="Journal des modifications" description="Qui a fait quoi, et quand" />

      {/* Compteur d'appels IA (lib/ia-quota.ts) : garde-fou contre une boucle, remis à zéro à minuit. */}
      <div className="mb-4 rounded-lg border bg-card px-4 py-3 text-sm" data-appels-ia>
        <p className="font-medium">
          Appels IA aujourd&apos;hui{" "}
          <span className="font-normal text-muted-foreground">
            — scans de reçus et de leads, analyses de photos de fiches · plafond {PLAFOND_APPELS_IA_PAR_JOUR} par utilisateur et par jour, remis à zéro à minuit
          </span>
        </p>
        {appelsIa.length === 0 ? (
          <p className="mt-1 text-muted-foreground">Aucun appel aujourd&apos;hui.</p>
        ) : (
          <ul className="mt-1 flex flex-wrap gap-x-6 gap-y-1">
            {appelsIa.map((a) => (
              <li key={a.userName}>
                {a.userName} :{" "}
                <span
                  className={cn(
                    "font-semibold tabular-nums",
                    a.appels >= PLAFOND_APPELS_IA_PAR_JOUR ? "text-destructive" : a.appels >= PLAFOND_APPELS_IA_PAR_JOUR * 0.8 ? "text-warning" : "",
                  )}
                >
                  {a.appels} / {PLAFOND_APPELS_IA_PAR_JOUR}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Filtres : dans /reglages/journal (fenêtre → `replace`, voir LienReglages). Bande défilante sur téléphone. */}
      <div className="-mx-1 mb-4 flex gap-2 overflow-x-auto px-1 pb-1 md:flex-wrap md:overflow-x-visible">
        {FILTERS.map((f) => {
          const active = (searchParams.entity ?? "") === f.key;
          return (
            <LienReglages
              key={f.key || "all"}
              href={f.key ? `${CHEMIN}?entity=${f.key}` : CHEMIN}
              aria-current={active ? "page" : undefined}
              className={cn(
                "shrink-0 whitespace-nowrap rounded-md border px-3 py-1 text-sm transition-colors",
                active ? "bg-primary text-primary-foreground" : "hover:bg-muted",
              )}
            >
              {f.label}
            </LienReglages>
          );
        })}
      </div>

      <div className="rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Utilisateur</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>Détail</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {logs.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="py-10 text-center text-muted-foreground">
                  Aucune modification enregistrée.
                </TableCell>
              </TableRow>
            ) : (
              logs.map((l) => {
                const href = entityHref(l.entityType, l.entityId);
                return (
                  <TableRow key={l.id}>
                    <TableCell className="whitespace-nowrap text-muted-foreground">
                      {formatDateTime(l.createdAt)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap font-medium">{l.userName}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{ENTITY_LABEL[l.entityType]}</Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant={ACTION_VARIANT[l.action]}>{ACTION_LABEL[l.action]}</Badge>
                    </TableCell>
                    <TableCell>
                      {href?.startsWith("/reglages/") ? (
                        <LienReglages href={href} className="hover:underline">
                          {l.summary}
                        </LienReglages>
                      ) : href ? (
                        <Link href={href} className="hover:underline">
                          {l.summary}
                        </Link>
                      ) : (
                        l.summary
                      )}
                    </TableCell>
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
