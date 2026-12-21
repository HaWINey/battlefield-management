"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { InvoiceStatut } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { sendAndPostInvoice, postInvoice, recordPaymentRecu, deleteInvoice, cancelInvoice } from "../../actions";
import { sendInvoiceToClient } from "@/lib/actions/send-invoice";
import { confirmer } from "@/components/ui/confirmation";
import { aujourdhuiQuebec } from "@/lib/fuseau-quebec";

const selectCls = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

export function InvoiceActions({
  invoiceId, statut, restant, banques,
}: {
  invoiceId: string;
  statut: InvoiceStatut;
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
  // Montant proposé = reste dû, remis à jour après chaque encaissement (router.refresh).
  useEffect(() => { setMontant(restant); }, [restant]);

  const send = () => {
    if (enCours.current) return;
    enCours.current = true;
    start(async () => {
      try {
        setError(null);
        const r = await sendAndPostInvoice(invoiceId);
        if (r.ok) { if (r.error) setError(r.error); router.refresh(); }
        else setError(r.error ?? "Erreur");
      } finally { enCours.current = false; }
    });
  };
  const postSeulement = () => start(async () => {
    setError(null);
    const r = await postInvoice(invoiceId);
    if (r.ok) router.refresh(); else setError(r.error ?? "Erreur");
  });
  const resend = () => start(async () => {
    setError(null);
    const r = await sendInvoiceToClient(invoiceId);
    if (r.ok) { if (r.error) setError(r.error); router.refresh(); }
    else setError(r.error ?? "Erreur");
  });
  const pay = () => {
    if (enCours.current) return;
    enCours.current = true;
    start(async () => {
      try {
        setError(null);
        const r = await recordPaymentRecu(invoiceId, montant, banqueId, date);
        if (r.ok) router.refresh(); else setError(r.error ?? "Erreur");
      } finally { enCours.current = false; }
    });
  };
  const remove = async () => {
    if (!(await confirmer("Supprimer ce brouillon de facture?"))) return;
    start(async () => {
      setError(null);
      const r = await deleteInvoice(invoiceId);
      if (r.ok) router.push("/comptabilite/factures"); else setError(r.error ?? "Erreur");
    });
  };
  const cancel = async () => {
    if (!(await confirmer("Annuler cette facture? Une écriture de contrepassation sera créée et la facture passera au statut Annulée."))) return;
    start(async () => {
      setError(null);
      const r = await cancelInvoice(invoiceId);
      if (r.ok) router.refresh(); else setError(r.error ?? "Erreur");
    });
  };

  return (
    <Card id="paiement" className="scroll-mt-20">
      <CardHeader><CardTitle>Actions</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {statut === "BROUILLON" && (
          <>
            <Button className="w-full" onClick={send} disabled={pending}>{pending ? "…" : "Envoyer & comptabiliser"}</Button>
            <Button variant="outline" className="w-full" onClick={postSeulement} disabled={pending}>
              {pending ? "…" : "Comptabiliser sans envoyer"}
            </Button>
            <Button asChild variant="outline" className="w-full">
              <Link href={`/comptabilite/factures/${invoiceId}/modifier`}>Modifier le brouillon</Link>
            </Button>
            <Button variant="outline" className="w-full text-destructive hover:text-destructive" onClick={remove} disabled={pending}>
              Supprimer le brouillon
            </Button>
          </>
        )}
        {statut !== "BROUILLON" && statut !== "ANNULEE" && (
          <Button variant="outline" className="w-full" onClick={resend} disabled={pending}>
            {pending ? "…" : "Renvoyer au client (courriel + texto)"}
          </Button>
        )}
        {statut !== "BROUILLON" && statut !== "ANNULEE" && statut !== "PAYEE" && Math.abs(restant) >= 0.01 && (
          <div className="space-y-2">
            {restant < 0 && (
              <p className="text-xs text-muted-foreground">
                Facture de remboursement : entrez un montant négatif (remboursement émis au client).
              </p>
            )}
            <div className="space-y-1"><Label>Montant encaissé</Label><Input type="number" step="0.01" value={montant} onChange={(e) => setMontant(Number(e.target.value))} /></div>
            <div className="space-y-1"><Label>Compte</Label>
              <select className={selectCls} value={banqueId} onChange={(e) => setBanqueId(e.target.value)}>
                {banques.map((b) => <option key={b.id} value={b.id}>{b.numero} · {b.nom}</option>)}
              </select>
            </div>
            <div className="space-y-1"><Label>Date</Label><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
            <Button className="w-full" onClick={pay} disabled={pending || !banqueId}>{pending ? "…" : "Enregistrer l'encaissement"}</Button>
          </div>
        )}
        {(statut === "ENVOYEE" || statut === "EN_RETARD") && (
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
