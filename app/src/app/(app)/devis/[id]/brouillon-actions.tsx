"use client";
/**
 * Soumission BROUILLON : « Regénérer le PDF » (même numéro, même lien de signature, depuis l'estimation ou le brouillon IA
 * et la date de validité du devis) et « Annuler le brouillon » (doublon jamais envoyé, sans toucher au lead ni aux relances).
 */
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Archive, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { annulerBrouillon, regenererSoumissionDevis } from "../actions";
import { confirmer } from "@/components/ui/confirmation";

export function BrouillonActions({ id, numero, refusRegeneration }: { id: string; numero: string; refusRegeneration: string | null }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <div className="flex flex-wrap gap-2" data-brouillon-actions>
      <Button size="sm" variant="outline" disabled={pending || !!refusRegeneration} title={refusRegeneration ?? "Refait le PDF et le DOCX (même numéro, même lien de signature) avec la date de validité du devis. Rien n'est envoyé."}
        onClick={() => start(async () => {
          const r = await regenererSoumissionDevis(id, {});
          if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
          for (const a of r.avertissements ?? []) toast.warning(a);
          toast.success(`${numero} régénérée : relisez le PDF.`);
          router.refresh();
        })}>
        <RefreshCw className="h-4 w-4" /> Regénérer le PDF
      </Button>
      <Button size="sm" variant="ghost" disabled={pending} title="Archive ce brouillon jamais envoyé (ex. doublon). L'étape du lead et ses relances ne changent pas."
        onClick={async () => (await confirmer(`Annuler le brouillon ${numero}? Il sera archivé (jamais envoyé) ; le lead et ses relances ne changent pas.`)) && start(async () => {
          const r = await annulerBrouillon(id);
          if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
          toast.success(`Brouillon ${numero} annulé.`);
          router.refresh();
        })}>
        <Archive className="h-4 w-4" /> Annuler le brouillon
      </Button>
    </div>
  );
}
