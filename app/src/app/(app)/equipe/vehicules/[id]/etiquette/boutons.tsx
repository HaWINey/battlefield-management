"use client";

/** Boutons de l'étiquette QR (L9-05) : créer / remplacer le jeton, imprimer. */
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { confirmer } from "@/components/ui/confirmation";
import { preparerJetonQr } from "@/app/(app)/m/machine/actions";

export function BoutonsEtiquette({ vehicleId, aUnQr }: { vehicleId: string; aUnQr: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();

  async function preparer(remplacer: boolean) {
    if (remplacer && !(await confirmer({ titre: "Remplacer le QR ?", message: "L'autocollant déjà collé sur la machine ne mènera plus nulle part : il faudra coller la nouvelle étiquette.", action: "Remplacer", destructif: true }))) return;
    start(async () => {
      const r = await preparerJetonQr(vehicleId, remplacer);
      if (!r.ok) return void toast.error(r.error ?? "Erreur");
      toast.success(remplacer ? "Nouveau QR créé" : "QR créé");
      router.refresh();
    });
  }

  if (!aUnQr) return <Button disabled={pending} onClick={() => preparer(false)}>Créer le QR de cette machine</Button>;
  return (
    <div className="flex flex-wrap gap-2 print:hidden">
      <Button onClick={() => window.print()}><Printer className="mr-1 h-4 w-4" /> Imprimer</Button>
      <Button variant="outline" disabled={pending} onClick={() => preparer(true)}>Remplacer le QR</Button>
    </div>
  );
}
