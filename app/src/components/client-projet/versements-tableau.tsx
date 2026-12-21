"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { FilePlus2, Loader2 } from "lucide-react";
import { libererRetenueAction, preparerFactureVersementAction, retenueProjetAction } from "@/app/(app)/projets/client-actions";
import type { FactureVersement, PlanVersements } from "@/lib/projects/versements";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TableauDonnees, type LigneTableau } from "@/components/ui/tableau-donnees";

const argent = (n: number) => new Intl.NumberFormat("fr-CA", { style: "currency", currency: "CAD" }).format(n);
const jour = (j: string | null) => (j ? new Date(`${j}T12:00:00Z`).toLocaleDateString("fr-CA", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "—");

const ETATS = {
  a_facturer: { libelle: "À facturer", variante: "outline" },
  facture: { libelle: "Facturé", variante: "secondary" },
  paye: { libelle: "Payé", variante: "success" },
} as const;

type Resultat = { ok: boolean; error?: string; message?: string };

/** Lien de la facture avec le prochain geste (fait dans la comptabilité) : Comptabiliser, Encaisser, ou rien. */
function GesteFacture({ f }: { f: FactureVersement }) {
  const reste = f.total - (f.encaisse ?? 0);
  const geste = f.statut === "BROUILLON" ? "Comptabiliser" : f.statut !== "PAYEE" && reste > 0.004 ? "Encaisser" : null;
  return (
    <Link href={`/comptabilite/factures/${f.id}`} className="whitespace-nowrap text-sm font-medium text-primary hover:underline">
      {geste ? `${geste} ${f.numero}` : f.numero}
    </Link>
  );
}

/**
 * Échéancier de facturation du projet (L6-07) : versements, avenants (compris dans le dernier versement ou à part),
 * retenue de garantie ; « Préparer » crée un BROUILLON, « Comptabiliser » et « Encaisser » se font sur la facture.
 */
export function TableauVersements({ projectId, plan }: { projectId: string; plan: PlanVersements }) {
  const router = useRouter();
  const [enCours, setEnCours] = useState<string | null>(null);
  const [retenue, setRetenue] = useState(String(plan.retenuePct));

  async function lancer(cle: string, fn: () => Promise<Resultat>) {
    setEnCours(cle);
    const r = await fn();
    setEnCours(null);
    if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
    toast.success(r.message ?? "Fait.");
    router.refresh();
  }

  const bouton = (cle: string, libelle: string, fn: () => Promise<Resultat>) => (
    <Button type="button" size="sm" variant="outline" disabled={enCours !== null} onClick={() => lancer(cle, fn)}>
      {enCours === cle ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <FilePlus2 className="mr-1 h-4 w-4" />} {libelle}
    </Button>
  );
  const etat = (e: keyof typeof ETATS, note?: string) => ({
    v: ETATS[e].libelle,
    aff: (
      <>
        <Badge variant={ETATS[e].variante}>{ETATS[e].libelle}</Badge>
        {note && <span className="ml-1 text-xs text-muted-foreground">{note}</span>}
      </>
    ),
  });

  const dernier = plan.versements.find((v) => v.quoteId === plan.quoteId && v.rangSoumission === v.sur);
  const retenueFigee = plan.versements.some((v) => v.facture) || plan.retenues.some((r) => r.facture);
  const enc = plan.encaissement;
  const pctBarre = (n: number) => `${enc.total > 0 ? Math.min(100, Math.max(0, (n / enc.total) * 100)) : 0}%`;

  const lignes: LigneTableau[] = [
    ...plan.versements.map((v) => ({
      id: `v${v.rang}`,
      cellules: {
        ligne: {
          v: `${v.rang}. ${v.libelle}`,
          aff: (
            <span data-versement={v.rang}>
              <span className="font-medium">{v.rang}. {v.libelle}</span> <span className="text-muted-foreground">({v.pourcentage} %)</span>
              {plan.soumissions.length > 1 && <span className="block text-xs text-muted-foreground">Soumission {v.numero}</span>}
              {v === dernier && plan.avenants.nombre > 0 && <span className="block text-xs text-muted-foreground">+ {plan.avenants.nombre} avenant{plan.avenants.nombre > 1 ? "s" : ""} ({argent(plan.avenants.montantHT)} avant taxes)</span>}
              {v.retenueHT > 0 && <span className="block text-xs text-muted-foreground">Retenue de garantie : {argent(v.retenueHT)} avant taxes</span>}
            </span>
          ),
        },
        prevu: { v: v.prevuLe, aff: <span className="whitespace-nowrap">{jour(v.prevuLe)}</span> },
        ht: v.aFacturerHT,
        ttc: v.aFacturerTTC,
        etat: etat(v.etat, v.payeSansFacture ? "sans facture" : undefined),
        actions: {
          v: null,
          aff: v.facture ? <GesteFacture f={v.facture} />
            : !plan.soumissions.find((x) => x.quoteId === v.quoteId)?.factureComplete && !v.payeSansFacture
              ? bouton(`v${v.rang}`, "Préparer la facture", () => preparerFactureVersementAction(projectId, v.rang))
              : null,
        },
      },
    })),
    ...plan.lignesAvenants.map((a) => ({
      id: `a${a.id}`,
      cellules: {
        ligne: {
          v: `Avenant ${a.numero}`,
          aff: (
            <span data-avenant={a.id}>
              <span className="font-medium">Avenant {a.numero}</span> <span className="text-muted-foreground">{a.description}</span>
              {a.mode === "dernier" && <span className="block text-xs text-muted-foreground">Compris dans le dernier versement</span>}
            </span>
          ),
        },
        prevu: { v: null, aff: <span>—</span> },
        // Compris dans le dernier versement : montré, jamais additionné deux fois.
        ht: a.mode === "a_part" ? a.montantHT : { v: null, aff: <span className="text-muted-foreground">({argent(a.montantHT)})</span> },
        ttc: a.mode === "a_part" ? a.montantTTC : { v: null, aff: <span className="text-muted-foreground">({argent(a.montantTTC)})</span> },
        etat: etat(a.etat),
        actions: {
          v: null,
          aff: a.facture ? <GesteFacture f={a.facture} />
            : a.montantHT > 0 && (a.mode === "a_part" || !dernier?.facture)
              ? bouton(`a${a.id}`, "Facturer à part", () => preparerFactureVersementAction(projectId, 0, a.id))
              : null,
        },
      },
    })),
    ...plan.retenues.filter((r) => r.ht > 0).map((r) => {
      const pret = plan.versements.filter((v) => v.quoteId === r.quoteId).every((v) => v.facture || v.payeSansFacture);
      return {
        id: `r${r.quoteId}`,
        cellules: {
          ligne: {
            v: "Retenue de garantie",
            aff: (
              <span data-retenue={r.quoteId}>
                <span className="font-medium">Retenue de garantie</span> <span className="text-muted-foreground">({String(r.pct).replace(".", ",")} %)</span>
                {plan.soumissions.length > 1 && <span className="block text-xs text-muted-foreground">Soumission {r.numero}</span>}
              </span>
            ),
          },
          prevu: { v: null, aff: <span className="whitespace-nowrap">À la réception</span> },
          ht: r.ht,
          ttc: r.ttc,
          etat: etat(r.etat),
          actions: {
            v: null,
            aff: r.facture ? <GesteFacture f={r.facture} />
              : pret ? bouton(`r${r.quoteId}`, "Préparer la libération", () => libererRetenueAction(projectId, r.quoteId))
                : <span className="text-xs text-muted-foreground">après les versements</span>,
          },
        },
      };
    }),
  ];

  return (
    <div className="space-y-3">
      {!plan.modalitesConnues && (
        <p className="rounded-md border border-warning/40 bg-warning/10 p-2 text-xs">La soumission ne porte pas de modalités de paiement : un seul versement (paiement complet) est proposé.</p>
      )}
      {plan.soumissions.filter((x) => x.factureComplete).map((x) => (
        <p key={x.quoteId} className="rounded-md border p-2 text-xs">
          La soumission{plan.soumissions.length > 1 ? ` ${x.numero}` : ""} est déjà facturée en entier : <Link className="font-medium underline" href={`/comptabilite/factures/${x.factureComplete!.id}`}>{x.factureComplete!.numero}</Link>. Les versements ne s&apos;y ajoutent pas.
        </p>
      ))}

      {/* Facturé / encaissé / reste : le seul « payé » du projet (déduit des factures et de leurs paiements). */}
      <div data-encaissement className="space-y-1">
        <div className="flex h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div className="bg-success" style={{ width: pctBarre(enc.encaisse + enc.horsComptabilite) }} />
          <div className="bg-warning" style={{ width: pctBarre(Math.max(0, enc.facture - enc.encaisse)) }} />
        </div>
        <p className="flex flex-wrap gap-x-4 text-xs text-muted-foreground">
          <span>Facturé {argent(enc.facture)}</span>
          <span>Encaissé {argent(enc.encaisse)}{enc.horsComptabilite > 0 ? ` (+ ${argent(enc.horsComptabilite)} hors comptabilité)` : ""}</span>
          <span className="font-medium text-foreground">{enc.paye ? "Payé au complet" : `Reste à encaisser ${argent(enc.reste)}`}</span>
          <span>sur {argent(enc.total)} taxes incl.</span>
        </p>
      </div>

      {/* Total = toutes les lignes (avenants compris au dernier versement non additionnés deux fois) = plan.totalHT / totalTTC. */}
      <TableauDonnees
        colonnes={[
          { cle: "ligne", titre: "Échéance" },
          { cle: "prevu", titre: "Prévu", type: "date" },
          { cle: "ht", titre: "Avant taxes", type: "montant", total: "somme" },
          { cle: "ttc", titre: "Taxes incl.", type: "montant", total: "somme" },
          { cle: "etat", titre: "État" },
          { cle: "actions", titre: "", triable: false, cherchable: false, csv: false, align: "droite" },
        ]}
        lignes={lignes}
      />

      <form
        className="flex flex-wrap items-center gap-2 text-sm"
        onSubmit={(e) => { e.preventDefault(); lancer("retenue", () => retenueProjetAction(projectId, Number(retenue.replace(",", ".")))); }}
      >
        <label htmlFor="retenue-pct" className="text-muted-foreground">Retenue de garantie</label>
        <Input id="retenue-pct" type="number" min={0} max={20} step={0.5} value={retenue} onChange={(e) => setRetenue(e.target.value)} disabled={retenueFigee || enCours !== null} className="h-8 w-20" />
        <span>%</span>
        {!retenueFigee && <Button type="submit" size="sm" variant="ghost" disabled={enCours !== null || Number(retenue.replace(",", ".")) === plan.retenuePct}>Enregistrer</Button>}
        {retenueFigee && <span className="text-xs text-muted-foreground">figée : l&apos;échéancier a déjà des factures</span>}
      </form>
      <p className="text-xs text-muted-foreground">« Préparer » crée un BROUILLON (FAC-…) : rien n&apos;est comptabilisé ni envoyé. Comptabilise-le puis encaisse-le sur la facture.</p>
    </div>
  );
}
