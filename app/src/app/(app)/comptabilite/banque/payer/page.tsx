import Link from "next/link";
import { requireComptabilite } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { formatCAD, formatDateTime } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { ComptabiliteNav } from "../../comptabilite-nav";
import { beneficiairesBancaires } from "../operations-actions";
import { OUTIL_OPERATION } from "@/lib/compta-chrome/client";
import { PayerForm } from "./payer-form";
import { descriptionPayer, numeroComptePortail } from "@/lib/banque/numero-compte-portail";

export const dynamic = "force-dynamic";

const STATUT: Record<string, string> = { EN_ATTENTE: "À approuver", APPROUVEE: "Faite", REFUSEE: "Refusée", ECHOUEE: "Échouée", EXPIREE: "Expirée" };

/** Plan 20 phase 2c : virements Interac, paiements de factures et virements vers la Visa, approuvés par l'admin. */
export default async function PayerPage() {
  await requireComptabilite();
  const b = await beneficiairesBancaires();
  if (!b.ok) return (
    <div className="space-y-4">
      <PageHeader title="Payer et virer" description="Virements et paiements dans le portail bancaire, approuvés par vous." />
      <p className="py-10 text-center text-sm text-muted-foreground">{"error" in b ? b.error : "Portail bancaire illisible."}</p>
    </div>
  );
  const orgId = await getOrgId();
  const db = prismaPourOrg(prisma, orgId);
  const numero = await numeroComptePortail(orgId); // réglage de l'organisation (repli de l'opératrice), jamais en dur
  const [factures, operations] = await Promise.all([
    db.bill.findMany({ where: { statut: { in: ["A_PAYER", "EN_RETARD"] } }, select: { id: true, numero: true, total: true, dateEcheance: true, vendor: { select: { nom: true } } }, orderBy: { dateEcheance: "asc" }, take: 200 }),
    db.actionEnAttente.findMany({ where: { outil: OUTIL_OPERATION }, orderBy: { createdAt: "desc" }, take: 30 }),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Payer et virer"
        description={descriptionPayer(numero)}
        stats={[
          { label: "Destinataires Interac", valeur: b.interac.length },
          { label: "Factures fournisseurs à payer", valeur: factures.length },
          { label: "À approuver", valeur: operations.filter((o) => o.statut === "EN_ATTENTE").length, alerte: operations.some((o) => o.statut === "EN_ATTENTE") },
        ]}
      />
      <ComptabiliteNav />
      <p className="text-sm">
        <Link className="underline" href="/comptabilite/banque">← Comptes bancaires</Link>
        {" · "}<Link className="underline" href="/reglages/approbations">Approbations</Link>
      </p>
      <PayerForm
        interac={b.interac}
        fournisseurs={b.fournisseurs}
        virements={b.virements}
        factures={factures.map((f) => ({ valeur: f.id, libelle: `${f.numero} · ${f.vendor.nom} · ${formatCAD(Number(f.total))}` }))}
      />
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Opérations demandées</h2>
        {operations.length === 0 && <p className="text-sm text-muted-foreground">Aucune pour l&apos;instant.</p>}
        <ul className="divide-y rounded-lg border bg-card text-sm">
          {operations.map((o) => {
            const a = (o.arguments ?? {}) as Record<string, unknown>;
            const r = (o.resultat ?? {}) as Record<string, unknown>;
            const pour = String(a.destinataire ?? a.fournisseur ?? a.vers ?? "");
            return (
              <li key={o.id} className="flex flex-wrap items-center gap-3 p-3">
                <Badge variant={o.statut === "APPROUVEE" ? "success" : o.statut === "ECHOUEE" ? "destructive" : "secondary"}>{STATUT[o.statut] ?? o.statut}</Badge>
                <span className="font-medium">{String(a.type)} · {formatCAD(Number(a.montant))} → {pour}</span>
                <span className="text-muted-foreground">{formatDateTime(o.createdAt)}</span>
                {r.confirmation ? <span className="text-xs">Confirmation de la banque : {String(r.confirmation)}</span> : null}
                {o.erreur && <span className="w-full text-xs text-destructive">{o.erreur}</span>}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
