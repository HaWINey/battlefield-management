"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Pencil } from "lucide-react";
import { modifierTitreDevis } from "./actions";
import { MAX_TITRE_DEVIS } from "@/lib/devis-titre";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * Titre libre INTERNE d'un devis, modifiable sans régénération.
 * Repère pour l'équipe seulement : il n'apparaît dans aucun document client.
 */
export function TitreDevis({ quoteId, titre }: { quoteId: string; titre: string | null }) {
  const router = useRouter();
  const [edition, setEdition] = useState(false);
  const [valeur, setValeur] = useState(titre ?? "");
  const [erreur, setErreur] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function enregistrer() {
    setErreur(null);
    startTransition(async () => {
      const res = await modifierTitreDevis(quoteId, valeur);
      if (!res.ok) { setErreur(res.error ?? "Erreur"); return; }
      toast.success("Titre enregistré");
      setEdition(false);
      router.refresh();
    });
  }

  if (!edition) {
    return (
      <div className="flex items-center gap-2 text-sm" data-titre-devis>
        <span className="text-muted-foreground">Titre interne :</span>
        <span className={titre ? "font-medium" : "italic text-muted-foreground"}>{titre ?? "aucun"}</span>
        <Button type="button" variant="ghost" size="sm" className="h-7 px-2"
          onClick={() => { setValeur(titre ?? ""); setEdition(true); }}>
          <Pencil className="h-3.5 w-3.5" /> {titre ? "Modifier" : "Ajouter un titre"}
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-1" data-titre-devis>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label="Titre interne du devis"
          value={valeur}
          maxLength={MAX_TITRE_DEVIS}
          autoFocus
          placeholder="ex. Option A, Cuisine option B, Bain-douche seulement"
          className="h-8 max-w-sm"
          onChange={(e) => setValeur(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") enregistrer();
            if (e.key === "Escape") setEdition(false);
          }}
        />
        <Button type="button" size="sm" onClick={enregistrer} disabled={pending}>Enregistrer</Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setEdition(false)} disabled={pending}>Annuler</Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Repère interne seulement : n&apos;apparaît ni dans le PDF, ni dans les courriels, ni sur la page de signature. Vide = numéro seul.
      </p>
      {erreur && <p className="text-xs font-medium text-destructive">{erreur}</p>}
    </div>
  );
}
