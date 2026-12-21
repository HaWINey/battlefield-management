import type { ReactNode } from "react";
import { LienAdresse } from "@/components/liens-contact";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Globe, Facebook, Instagram, Linkedin, MapPin } from "lucide-react";
import type { LeadEntrepriseStatus } from "@prisma/client";
import { requireRole } from "@/lib/session";
import { prismaOrg } from "@/lib/organisation/db";
import { formatDateTime } from "@/lib/utils";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { metiersPourCodes } from "@/lib/scrapers/rbq-metiers";
import { LeadActions } from "./lead-actions";
import { telephoneAffiche } from "@/lib/telephone-affiche";

const STATUT_LABEL: Record<LeadEntrepriseStatus, string> = {
  NEW: "Nouveau",
  ENRICHED: "Enrichi",
  QUALIFIED: "Qualifié",
  CONTACTED: "Contacté",
  REJECTED: "Rejeté",
};
const STATUT_BADGE: Record<string, string> = {
  NEW: "bg-muted text-muted-foreground",
  ENRICHED: "bg-info-doux text-info",
  QUALIFIED: "bg-success-doux text-success",
  CONTACTED: "bg-violet-100 text-violet-800",
  REJECTED: "bg-destructive-doux text-destructive",
};

function scoreColor(s: number | null): string {
  if (s == null) return "text-muted-foreground";
  if (s >= 80) return "text-success";
  if (s >= 50) return "text-warning";
  return "text-muted-foreground";
}

/** Ligne libellé / valeur d'une fiche. */
function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 border-b py-2 last:border-0 sm:flex-row sm:items-baseline sm:gap-3">
      <span className="w-40 shrink-0 text-xs uppercase tracking-wide text-muted-foreground">{label}</span>
      <span className="text-sm">{children ?? "—"}</span>
    </div>
  );
}

export default async function LeadEntrepriseFichePage({ params }: { params: { id: string } }) {
  await requireRole("ADMIN");
  const le = await (await prismaOrg()).db.leadEntreprise.findUnique({ where: { id: params.id } });
  if (!le) notFound();

  const segments = await (await prismaOrg()).db.leadEntreprise.findMany({
    where: { aiSegment: { not: null } },
    select: { aiSegment: true },
    distinct: ["aiSegment"],
    orderBy: { aiSegment: "asc" },
  });
  const categories = segments.map((s) => s.aiSegment).filter((s): s is string => !!s);

  const reseaux: { href: string; label: string; icon: typeof Facebook }[] = [];
  if (le.facebook) reseaux.push({ href: le.facebook, label: "Facebook", icon: Facebook });
  if (le.instagram) reseaux.push({ href: le.instagram, label: "Instagram", icon: Instagram });
  if (le.linkedin) reseaux.push({ href: le.linkedin, label: "LinkedIn", icon: Linkedin });

  const adresse = [le.address, le.city, le.region, le.postalCode].filter(Boolean).join(", ");
  const metiers = metiersPourCodes(le.rbqSubcategories);

  return (
    <div>
      <Link href="/admin/leads" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Retour à la prospection
      </Link>
      <PageHeader title={le.companyName} description={le.legalName && le.legalName !== le.companyName ? le.legalName : undefined}>
        <span className={cn("rounded px-2 py-1 text-xs font-medium", STATUT_BADGE[le.status])}>{STATUT_LABEL[le.status]}</span>
        {le.aiScore != null && (
          <span className={cn("rounded border px-2 py-1 text-sm font-semibold tabular-nums", scoreColor(le.aiScore))}>
            Score {le.aiScore}
          </span>
        )}
      </PageHeader>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader><CardTitle>Coordonnées</CardTitle></CardHeader>
            <CardContent className="pt-0">
              <Info label="Téléphone">
                {le.phone ? <a href={`tel:${le.phone}`} className="text-primary hover:underline">{telephoneAffiche(le.phone)}</a> : "—"}
              </Info>
              <Info label="Courriel">
                {le.email ? <a href={`mailto:${le.email}`} className="text-primary hover:underline">{le.email}</a> : "—"}
              </Info>
              <Info label="Site web">
                {le.website ? (
                  <a href={le.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                    <Globe className="h-3.5 w-3.5" /> {le.website}
                  </a>
                ) : "—"}
              </Info>
              <Info label="Réseaux sociaux">
                {reseaux.length > 0 ? (
                  <span className="flex flex-wrap gap-3">
                    {reseaux.map((r) => (
                      <a key={r.label} href={r.href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                        <r.icon className="h-3.5 w-3.5" /> {r.label}
                      </a>
                    ))}
                  </span>
                ) : "—"}
              </Info>
              <Info label="Adresse">
                {adresse ? (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5 text-muted-foreground" /> <LienAdresse adresse={adresse} />
                  </span>
                ) : "—"}
              </Info>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Registre RBQ</CardTitle></CardHeader>
            <CardContent className="pt-0">
              <Info label="Licence RBQ">{le.rbqLicense ?? "—"}</Info>
              <Info label="NEQ">{le.neq ?? "—"}</Info>
              <Info label="Type d'entreprise">
                {metiers.length > 0 ? metiers.join(", ") : "—"}
              </Info>
              <Info label="Sous-catégories">
                {le.rbqSubcategories.length > 0 ? (
                  <span className="flex flex-wrap gap-1">
                    {le.rbqSubcategories.map((c) => (
                      <span key={c} className="rounded bg-muted px-1.5 py-0.5 text-xs tabular-nums">{c}</span>
                    ))}
                  </span>
                ) : "—"}
              </Info>
              <Info label="Source">{le.source}</Info>
              <Info label="Importé le">{formatDateTime(le.scrapedAt)}</Info>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Analyse IA</CardTitle></CardHeader>
            <CardContent className="pt-0">
              <Info label="Score de fit ICP">
                <span className={cn("font-semibold tabular-nums", scoreColor(le.aiScore))}>{le.aiScore ?? "—"}{le.aiScore != null ? " / 100" : ""}</span>
              </Info>
              <Info label="Segment">{le.aiSegment ?? "—"}</Info>
              <Info label="Notes">{le.aiNotes ?? "—"}</Info>
              <Info label="Enrichi (web) le">{le.webEnrichedAt ? formatDateTime(le.webEnrichedAt) : "jamais"}</Info>
            </CardContent>
          </Card>

          <p className="text-xs text-muted-foreground">
            Créé le {formatDateTime(le.createdAt)} · Modifié le {formatDateTime(le.updatedAt)}
          </p>
        </div>

        <div className="space-y-6">
          <LeadActions id={le.id} statut={le.status} categorie={le.aiSegment} categories={categories} />
        </div>
      </div>
    </div>
  );
}
