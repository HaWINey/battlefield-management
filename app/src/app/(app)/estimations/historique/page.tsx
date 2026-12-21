import Link from "next/link";
import { AlertTriangle, ClipboardCheck, FileStack, Gauge, Wallet, Wand2 } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { requireRole } from "@/lib/session";
import { enveloppesHistorique } from "@/lib/acces/quotas";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { TableauDonnees } from "@/components/ui/tableau-donnees";
import { creerLot } from "./actions";
import { STATUT_LOT } from "./libelles";
import { compteursRevision, modeHistorique } from "@/lib/historique/revision-donnees";
import { SupprimerToutHistorique } from "./revision/boutons";
import { nombreARevoir } from "@/lib/historique/suivi";

export const dynamic = "force-dynamic";

/** Import de l'historique (fonction import_historique) : lots d'import et enveloppes. */
export default async function HistoriquePage() {
  const user = await requireRole("ADMIN", "OFFICE");
  const orgId = await getOrgId();
  const [lots, env, mode, rev, aRevoir] = await Promise.all([
    prismaPourOrg(prisma, orgId).importHistorique.findMany({ where: { organizationId: orgId }, orderBy: { createdAt: "desc" }, take: 100 }),
    enveloppesHistorique(orgId),
    modeHistorique(orgId),
    compteursRevision(orgId),
    nombreARevoir(orgId),
  ]);
  const admin = user.role === "ADMIN" || user.role === "SUPERADMIN";
  async function nouveau(fd: FormData) {
    "use server";
    await creerLot(fd);
  }
  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Estimations"
        title="Historique et calibration"
        description="Téléversez vos anciennes soumissions, factures fournisseurs, rapports de chantier et listes de prix. Rien n'entre dans votre catalogue sans votre validation."
        stats={[
          { label: "Lots", valeur: lots.length, icone: <FileStack /> },
          { label: "Pages analysées", valeur: env.pagesUtilisees, icone: <Gauge />, detail: env.pagesLimite === null ? "aucune limite" : `sur ${env.pagesLimite}` },
          { label: "Enveloppe IA ($ US)", valeur: Math.round(env.coutUtiliseUsd * 100) / 100, icone: <Wallet />, detail: env.budgetUsd === null ? "aucune limite" : `sur ${env.budgetUsd} $` },
        ]}
      >
        <Link href="/clients?tab=estimations" className="rounded-md border px-3 py-2 text-sm hover:bg-muted">Estimations</Link>
      </PageHeader>
      {mode === "permis" && (
        <form action={nouveau} className="flex flex-wrap gap-2 rounded-lg border bg-card p-3">
          <input name="nom" placeholder="Nom du lot (ex. Soumissions 2023-2025)" className="h-10 min-w-0 flex-1 basis-56 rounded-md border border-input bg-background px-3 text-sm" />
          <Button type="submit">Nouveau lot</Button>
        </form>
      )}
      {(rev.aReviser + rev.valides + rev.rejetes > 0) && (
        <section className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-3 text-sm" data-resume-revision>
          <ClipboardCheck className="size-5 shrink-0 text-muted-foreground" />
          <p className="min-w-0 flex-1">
            <strong>{rev.aReviser}</strong> document(s) à réviser{rev.avecAlertes ? <> (dont {rev.avecAlertes} avec alertes)</> : null}, <strong>{rev.valides}</strong> validé(s), {rev.rejetes} rejeté(s).
            <span className="block text-xs text-muted-foreground">Seules les données validées serviront à votre estimateur.</span>
          </p>
          <Link href="/estimations/historique/revision" className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90">Réviser</Link>
        </section>
      )}
      {aRevoir > 0 && (
        <Link href="/estimations/historique/a-revoir" className="flex items-center gap-2 rounded-lg border border-warning/50 bg-warning-doux p-3 text-sm text-warning hover:bg-warning-doux" data-bandeau-a-revoir>
          <AlertTriangle className="size-4 shrink-0" /> {aRevoir} valeur(s) de votre catalogue à revoir : un document source a changé.
        </Link>
      )}
      {rev.valides > 0 && (
        <section className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-3 text-sm" data-lien-estimateur>
          <Wand2 className="size-5 shrink-0 text-muted-foreground" />
          <p className="min-w-0 flex-1">
            <strong>Votre estimateur d&apos;après votre historique</strong>
            <span className="block text-xs text-muted-foreground">Postes, prix habituels, coûts et marges déduits de vos documents validés, recalcul de vos anciennes soumissions ; vous acceptez en bloc ou poste par poste.</span>
          </p>
          <Link href="/estimations/historique/estimateur" className="inline-flex h-10 items-center rounded-md border px-4 text-sm font-medium hover:bg-muted">Ouvrir</Link>
        </section>
      )}
      <TableauDonnees
        data-tableau="lots-historique"
        exportCsv="lots-historique"
        recherche={lots.length > 15}
        vide="Aucun lot : créez-en un, puis déposez vos fichiers ou vos dossiers."
        colonnes={[
          { cle: "lot", titre: "Lot" },
          { cle: "statut", titre: "Statut" },
          { cle: "fichiers", titre: "Fichiers", type: "nombre", total: "somme" },
          { cle: "doublons", titre: "Doublons", type: "nombre", total: "somme", secondaire: true },
          { cle: "pages", titre: "Pages (IA)", type: "nombre", secondaire: true },
          { cle: "cout", titre: "Coût estimé", type: "nombre", suffixe: "$ US", total: "somme", secondaire: true },
          { cle: "cree", titre: "Créé", type: "date" },
        ]}
        lignes={lots.map((l) => ({
          id: l.id,
          href: `/estimations/historique/${l.id}`,
          cellules: {
            lot: l.nom,
            statut: STATUT_LOT[l.statut],
            fichiers: l.nbFichiers,
            doublons: l.nbDoublons,
            pages: { v: l.pagesTotal, aff: `${l.pagesTotal} (${l.pagesIa})` },
            cout: l.coutEstimeUsd ? { v: Number(l.coutEstimeUsd), aff: `${Number(l.coutEstimeUsd).toFixed(2)} $ US` } : null,
            cree: l.createdAt.toISOString(),
          },
        }))}
      />
      {lots.length > 0 && (
        <section className="space-y-2 rounded-lg border bg-card p-3 text-sm" data-vos-donnees>
          <h2 className="font-semibold">Vos données</h2>
          <p className="text-xs text-muted-foreground">Elles restent dans votre espace et ne servent qu&apos;à votre entreprise. Export des données validées (Excel, CSV) :</p>
          <div className="flex flex-wrap gap-2">
            <a href="/api/historique/export?quoi=lignes" className="rounded-md border px-3 py-2 text-sm hover:bg-muted">Lignes</a>
            <a href="/api/historique/export?quoi=pieces" className="rounded-md border px-3 py-2 text-sm hover:bg-muted">En-têtes des documents</a>
            <a href="/api/historique/export?quoi=observations" className="rounded-md border px-3 py-2 text-sm hover:bg-muted">Observations (rapports)</a>
          </div>
          {admin && <div className="pt-1"><SupprimerToutHistorique /></div>}
        </section>
      )}
    </div>
  );
}
