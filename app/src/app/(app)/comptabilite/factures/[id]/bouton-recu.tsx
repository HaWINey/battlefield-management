"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Mail } from "lucide-react";
import { envoyerRecuPaiement } from "@/lib/actions/send-invoice";

/** Envoie au client le reçu d'un encaissement (courriel avec le montant reçu et le solde restant). */
export function BoutonRecu({ paymentId, envoyeLe }: { paymentId: string; envoyeLe: string | null }) {
  const router = useRouter();
  const [enCours, lancer] = useTransition();
  const envoyer = () =>
    lancer(async () => {
      const r = await envoyerRecuPaiement(paymentId);
      if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
      toast.success(`Reçu envoyé à ${r.a}.`);
      router.refresh();
    });
  return (
    <button type="button" onClick={envoyer} disabled={enCours} className="inline-flex items-center gap-1 text-xs text-primary hover:underline disabled:opacity-50">
      {enCours ? <Loader2 className="h-3 w-3 animate-spin" /> : <Mail className="h-3 w-3" />}
      {envoyeLe ? `Reçu envoyé le ${envoyeLe} · renvoyer` : "Envoyer le reçu au client"}
    </button>
  );
}
