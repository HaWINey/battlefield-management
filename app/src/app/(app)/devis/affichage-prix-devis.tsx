"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { modifierAffichagePrixDevis } from "./actions";
import { AFFICHAGES_PRIX, LIBELLE_AFFICHAGE_PRIX, type AffichagePrix } from "@/lib/soumission-affichage-prix";

/**
 * Prix des options sur la page de signature pour CE devis : par défaut le réglage de l'entreprise, remplaçable ici.
 * Enregistré au changement ; ne refait pas le PDF et ne touche ni au statut ni au lien.
 */
export function AffichagePrixDevis({ quoteId, valeur, entreprise }: { quoteId: string; valeur: AffichagePrix | null; entreprise: AffichagePrix }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" data-affichage-prix-devis>
      <label htmlFor="affichagePrixDevis" className="text-muted-foreground">Prix des options sur la page de signature :</label>
      <select
        id="affichagePrixDevis"
        value={valeur ?? ""}
        disabled={pending}
        className="h-8 rounded-md border border-input bg-background px-2 text-sm"
        onChange={(e) => {
          const v = e.target.value;
          start(async () => {
            const r = await modifierAffichagePrixDevis(quoteId, v || null);
            if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
            toast.success("Affichage du prix enregistré");
            router.refresh();
          });
        }}
      >
        <option value="">Utiliser le réglage de l&apos;entreprise ({LIBELLE_AFFICHAGE_PRIX[entreprise]})</option>
        {AFFICHAGES_PRIX.map((m) => <option key={m} value={m}>{LIBELLE_AFFICHAGE_PRIX[m]}</option>)}
      </select>
    </div>
  );
}
