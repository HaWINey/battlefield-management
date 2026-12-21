"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Send } from "lucide-react";
import type { QuoteStatus } from "@prisma/client";
import { setQuoteStatus } from "../actions";
import { sendQuoteToClient } from "@/lib/actions/send-quote";
import { Button } from "@/components/ui/button";
import { confirmer } from "@/components/ui/confirmation";
import { SigneeSurPapier } from "./signee-papier";

const TRANSITIONS: { status: QuoteStatus; label: string; variant: "default" | "outline" | "destructive" }[] = [
  { status: "ENVOYE", label: "Marquer envoyé", variant: "outline" },
  { status: "REFUSE", label: "Refuser", variant: "destructive" },
];

export function QuoteStatusActions({ id, current, textosActifs = true, pdfPerime = false, numero, total }: { id: string; current: QuoteStatus; textosActifs?: boolean; pdfPerime?: boolean; numero?: string; total?: number }) {
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  async function change(status: QuoteStatus) {
    // Lot 1 (L1-03) : « Refuser » a des effets (relances arrêtées, lead perdu, commission annulée) : confirmation d'abord.
    if (status === "REFUSE" && !(await confirmer({ titre: "Refuser cette soumission ?", message: "Ses relances s'arrêtent et le lead est marqué perdu s'il n'a pas d'autre soumission en cours.", action: "Refuser", destructif: true }))) return;
    startTransition(async () => {
      const res = await setQuoteStatus(id, status);
      if (res.ok) {
        toast.success("Statut mis à jour");
        router.refresh();
      } else {
        toast.error(res.error ?? "Erreur");
      }
    });
  }

  async function envoyer() {
    // L4-10 : plus de départ au clic sans confirmation (le panneau « Prêt à envoyer » nomme le client et les adresses).
    const canaux = textosActifs ? "courriel + texto" : "courriel";
    if (!(await confirmer({ titre: current === "ENVOYE" ? "Renvoyer la soumission au client ?" : "Envoyer la soumission au client ?", message: `Par ${canaux}, avec le lien de signature ; aucun prix dans le message.`, action: current === "ENVOYE" ? "Renvoyer" : "Envoyer" }))) return;
    startTransition(async () => {
      const res = await sendQuoteToClient(id, { viaEmail: true, viaSms: textosActifs });
      if (res.ok) {
        const canaux = [res.emailSent && "courriel", res.smsSent && "texto"].filter(Boolean).join(" + ");
        toast.success(`Soumission envoyée au client (${canaux})`);
        if (res.error) toast.warning(res.error);
        router.refresh();
      } else {
        toast.error(res.error ?? "Erreur d'envoi");
      }
    });
  }

  return (
    <div className="flex flex-wrap gap-2">
      {pdfPerime && (
        <p className="w-full rounded-md border border-warning-bord bg-warning-doux px-3 py-2 text-sm text-warning" role="status" data-pdf-perime>
          Le PDF ne correspond plus aux lignes du devis : Regénérer avant de l&apos;envoyer.
        </p>
      )}
      {(current === "BROUILLON" || current === "ENVOYE") && (
        <Button size="sm" variant={current === "BROUILLON" ? "outline" : "default"} disabled={pending} onClick={envoyer} className="gap-2">
          <Send className="h-4 w-4" />
          {pending ? "Envoi…" : `Envoyer au client (${textosActifs ? "courriel + texto" : "courriel"})`}
        </Button>
      )}
      {current !== "ACCEPTE" && <SigneeSurPapier id={id} numero={numero} total={total} />}
      {TRANSITIONS.filter((t) => t.status !== current).map((t) => (
        <Button
          key={t.status}
          variant={t.variant}
          size="sm"
          disabled={pending}
          onClick={() => change(t.status)}
        >
          {t.label}
        </Button>
      ))}
    </div>
  );
}
