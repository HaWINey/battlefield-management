"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { BillStatut } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { postBillAction, recordPaymentEmis, deleteBill, cancelBill } from "../../actions";
import { confirmer } from "@/components/ui/confirmation";
import { aujourdhuiQuebec } from "@/lib/fuseau-quebec";

const selectCls = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

export function BillActions({
  billId, statut, restant, banques,
}: {
  billId: string;
  statut: BillStatut;
  restant: number;
  banques: { id: string; numero: string; nom: string }[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [montant, setMontant] = useState(restant);
  const [banqueId, setBanqueId] = useState(banques[0]?.id ?? "");
  const [date, setDate] = useState(aujourdhuiQuebec());
  // L1-09 : un double clic part avant que « pending » ne désactive le bouton → verrou immédiat (le serveur refuse aussi).
  const enCours = useRef(false);
  // Montant proposé = reste dû, remis à jour après chaque paiement (router.refresh).
  useEffect(() => { setMontant(restant); }, [restant]);
  const unSeul = (fn: () => Promise<void>) => {
    if (enCours.current) return;
    enCours.current = true;
    start(async () => { try { await fn(); } finally { enCours.current = false; } });
  };

  const post = () => unSeul(async () => { setError(null); const r = await postBillAction(billId); if (r.ok) router.refresh(); else setError(r.error ?? "Erreur"); });
  const pay = () => unSeul(async () => { setError(null); const r = await recordPaymentEmis(billId, montant, banqueId, date); if (r.ok) router.refresh(); else setError(r.error ?? "Erreur"); });
  const remove = async () => {
    if (!(await confirmer("Supprimer ce brouillon de facture fournisseur?"))) return;
    start(async () => {
      setError(null);
      const r = await deleteBill(billId);
      if (r.ok) router.push("/comptabilite/fournisseurs"); else setError(r.error ?? "Erreur");
    });
  };
  const cancel = async () => {
    if (!(await confirmer("Annuler cette facture fournisseur? Une écriture de contrepassation sera créée."))) return;
    start(async () => {
      setError(null);
      const r = await cancelBill(billId);
      if (r.ok) router.refresh(); else setError(r.error ?? "Erreur");
    });
  };

  return (
    <Card id="paiement" className="scroll-mt-20">
      <CardHeader><CardTitle>Actions</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {statut === "BROUILLON" && (
          <>
            <Button className="w-full" onClick={post} disabled={pending}>{pending ? "…" : "Approuver & comptabiliser"}</Button>
            <Button asChild variant="outline" className="w-full">
              <Link href={`/comptabilite/fournisseurs/${billId}/modifier`}>Modifier le brouillon</Link>
            </Button>
            <Button variant="outline" className="w-full text-destructive hover:text-destructive" onClick={remove} disabled={pending}>
              Supprimer le brouillon
            </Button>
          </>
        )}
        {statut !== "BROUILLON" && statut !== "ANNULEE" && statut !== "PAYEE" && Math.abs(restant) >= 0.01 && (
          <div className="space-y-2">
            {restant < 0 && (
              <p className="text-xs text-muted-foreground">
                Note de crédit fournisseur : entrez un montant négatif (remboursement reçu).
              </p>
            )}
            <div className="space-y-1"><Label>Montant payé</Label><Input type="number" step="0.01" value={montant} onChange={(e) => setMontant(Number(e.target.value))} /></div>
            <div className="space-y-1"><Label>Compte</Label>
              <select className={selectCls} value={banqueId} onChange={(e) => setBanqueId(e.target.value)}>
                {banques.map((b) => <option key={b.id} value={b.id}>{b.numero} · {b.nom}</option>)}
              </select>
            </div>
            <div className="space-y-1"><Label>Date</Label><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
            <Button className="w-full" onClick={pay} disabled={pending || !banqueId}>{pending ? "…" : "Enregistrer le paiement"}</Button>
          </div>
        )}
        {(statut === "A_PAYER" || statut === "EN_RETARD") && (
          <Button variant="outline" className="w-full text-destructive hover:text-destructive" onClick={cancel} disabled={pending}>
            Annuler la facture (contrepassation)
          </Button>
        )}
        {statut === "PAYEE" && <p className="text-sm text-muted-foreground">Facture payée. ✅</p>}
        {statut === "ANNULEE" && <p className="text-sm text-muted-foreground">Facture annulée — écriture contrepassée.</p>}
        {error && <p className="text-sm text-destructive">{error}</p>}
      </CardContent>
    </Card>
  );
}
