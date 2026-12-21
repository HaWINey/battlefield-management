"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { confirmer } from "@/components/ui/confirmation";
import { classerRefuseesLeadsPerdus } from "@/app/(app)/devis/a-signer/actions";

/** Ménage : soumissions « envoyées » de leads perdus → « Refusée ». Rien n'est envoyé au client. */
export function BoutonClasserRefusees({ nombre }: { nombre: number }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Button size="sm" variant="outline" disabled={pending || nombre === 0} data-classer-refusees
      onClick={async () => {
        if (!(await confirmer({ titre: `Classer ${nombre} soumission${nombre > 1 ? "s" : ""} comme refusée${nombre > 1 ? "s" : ""} ?`, message: "Leurs leads sont déjà perdus. Les relances de ces soumissions s'arrêtent et les chiffres (taux de signature) deviennent justes. Rien n'est envoyé aux clients.", action: "Classer refusées", destructif: false }))) return;
        start(async () => {
          const r = await classerRefuseesLeadsPerdus();
          if (r.ok) { toast.success(`${r.classees} soumission${r.classees > 1 ? "s" : ""} classée${r.classees > 1 ? "s" : ""} refusée${r.classees > 1 ? "s" : ""}`); router.refresh(); }
          else toast.error("Erreur");
        });
      }}>
      {pending ? "Classement…" : "Classer comme refusées"}
    </Button>
  );
}
