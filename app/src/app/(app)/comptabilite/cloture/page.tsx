import Link from "next/link";
import { requireComptabilite } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { cn, formatDate } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { accesBanqueCourant } from "@/lib/finances-privees/verrou";
import { bornesMois, controlesClotureMois, moisAFermer, type StatutControle } from "@/lib/accounting/cloture-mois";
import { ComptabiliteNav } from "../comptabilite-nav";
import { ClotureForm } from "./cloture-form";

type Db = Parameters<typeof controlesClotureMois>[0];

const STATUT: Record<StatutControle, { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  ok: { label: "OK", variant: "outline" },
  bloquant: { label: "À régler", variant: "destructive" },
  attention: { label: "À vérifier", variant: "secondary" },
  reserve: { label: "Réservé", variant: "outline" },
};

/** Clôture de période + assistant « Fermer le mois » (L6-10, contrôles en lecture seule : rien n'est comptabilisé ici). */
export default async function CloturePage({ searchParams }: { searchParams: { mois?: string } }) {
  const user = await requireComptabilite();
  const db = prismaPourOrg(prisma, await getOrgId());
  const proposeParDefaut = moisAFermer();
  let mois = proposeParDefaut;
  try { if (searchParams.mois) mois = bornesMois(searchParams.mois).mois; } catch { /* mois invalide : mois proposé */ }
  const precedent = new Date(Date.UTC(Number(mois.slice(0, 4)), Number(mois.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7);
  const suivant = new Date(Date.UTC(Number(mois.slice(0, 4)), Number(mois.slice(5, 7)), 1)).toISOString().slice(0, 7);

  const [closings, verif] = await Promise.all([
    db.periodClosing.findMany({ orderBy: { dateCloture: "desc" }, include: { closedBy: { select: { name: true } } }, take: 20 }),
    accesBanqueCourant().then((banque) => controlesClotureMois(db as unknown as Db, mois, { banque })),
  ]);
  const courante = closings[0] ?? null;
  const peutRouvrir = user.role === "SUPERADMIN" || user.role === "ADMIN";
  const aRegler = verif.controles.filter((c) => c.statut === "bloquant").length;

  return (
    <div>
      <PageHeader title="Clôture de période" description="Fermer le mois : vérifier ce qui reste à régler, puis verrouiller les écritures jusqu'à une date" />
      <ComptabiliteNav />

      <Card className="mb-6">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base">Fermer {verif.label}</CardTitle>
            <div className="flex items-center gap-1 text-sm">
              <Link href={`/comptabilite/cloture?mois=${precedent}`} className="rounded-full bg-muted px-3 py-1 hover:text-foreground">← Mois précédent</Link>
              {suivant <= proposeParDefaut && <Link href={`/comptabilite/cloture?mois=${suivant}`} className="rounded-full bg-muted px-3 py-1 hover:text-foreground">Mois suivant →</Link>}
            </div>
          </div>
          <p className="text-sm text-muted-foreground">
            {verif.dejaFerme
              ? `Ce mois est déjà fermé (clôture au ${verif.derniereCloture}).`
              : aRegler === 0
                ? "Rien de bloquant : vous pouvez fermer le mois."
                : `${aRegler} point${aRegler > 1 ? "s" : ""} à régler avant de fermer.`}
            {" "}Cette liste ne fait que lire : rien n&apos;est comptabilisé ni fermé tant que vous n&apos;appuyez pas sur « Fermer la période ».
          </p>
        </CardHeader>
        <CardContent>
          <ul className="divide-y text-sm">
            {verif.controles.map((c) => (
              <li key={c.cle} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className={cn(c.statut === "ok" && "text-muted-foreground")}>
                    <Badge variant={STATUT[c.statut].variant} className="mr-2">{STATUT[c.statut].label}</Badge>
                    {c.label}
                    {c.nombre !== null && c.nombre > 0 && <span className="ml-2 font-semibold tabular-nums">{c.nombre}</span>}
                  </p>
                  {c.aide && <p className="mt-0.5 text-xs text-muted-foreground">{c.aide}</p>}
                </div>
                {c.statut !== "ok" && c.statut !== "reserve" && (
                  <Link href={c.href} className="whitespace-nowrap text-primary hover:underline">{c.action} →</Link>
                )}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <ClotureForm
          clotureCourante={courante ? courante.dateCloture.toISOString().slice(0, 10) : null}
          peutRouvrir={peutRouvrir}
          dateProposee={verif.dejaFerme ? undefined : verif.au}
        />
        <Card>
          <CardHeader><CardTitle>Historique des clôtures</CardTitle></CardHeader>
          <CardContent>
            {closings.length === 0 ? (
              <p className="text-sm text-muted-foreground">Aucune période fermée.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {closings.map((c) => (
                  <li key={c.id} className="flex justify-between border-b pb-1 last:border-0">
                    <span>Jusqu'au <strong>{formatDate(c.dateCloture)}</strong>{c.note ? ` — ${c.note}` : ""}</span>
                    <span className="text-muted-foreground">{c.closedBy?.name ?? "—"} · {formatDate(c.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
