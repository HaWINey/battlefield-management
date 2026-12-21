"use client";

import { useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { deposerSpecimenCheque, retirerSpecimenCheque } from "./actions";

/**
 * Spécimen de chèque (Réglages → Entreprise) : déposé ici, imprimé au bas des factures sous « Paiement par dépôt
 * direct ». Enregistré dès le dépôt (hors du bouton « Enregistrer tout »). `apercu` : vignette (data URL) ou null.
 */
export function SpecimenCheque({ apercu, depose }: { apercu: string | null; depose: boolean }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const champ = useRef<HTMLInputElement>(null);

  const deposer = (fichier: File) =>
    start(async () => {
      const fd = new FormData();
      fd.set("fichier", fichier);
      const r = await deposerSpecimenCheque(fd);
      if (r.ok) { toast.success("Spécimen enregistré : il paraît maintenant au bas des factures"); router.refresh(); } else toast.error(r.error ?? "Erreur");
      if (champ.current) champ.current.value = "";
    });

  const retirer = () =>
    start(async () => {
      const r = await retirerSpecimenCheque();
      if (r.ok) { toast.success("Spécimen retiré des factures"); router.refresh(); } else toast.error("Erreur : spécimen non retiré");
    });

  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-base font-medium">Spécimen de chèque</h2>
        <p className="text-sm text-muted-foreground">
          Imprimé au bas de chaque facture sous « Paiement par dépôt direct ». Image (PNG, JPEG, WebP) ou PDF, 10 Mo au plus.
        </p>
      </div>
      {depose && apercu && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={apercu} alt="Spécimen de chèque déposé" className="max-h-48 rounded-md border bg-white" />
      )}
      {depose && !apercu && <p className="text-sm text-destructive">Un spécimen est inscrit, mais son fichier est introuvable : déposez-le de nouveau.</p>}
      {!depose && <p className="text-sm text-muted-foreground">Aucun spécimen déposé : rien n&apos;est ajouté aux factures.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={champ}
          id="specimenCheque"
          type="file"
          accept="image/png,image/jpeg,image/webp,application/pdf"
          className="sr-only"
          aria-label="Fichier du spécimen de chèque"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) deposer(f); }}
        />
        <Button type="button" variant="outline" disabled={pending} onClick={() => champ.current?.click()}>
          {pending ? "Envoi…" : depose ? "Remplacer le spécimen" : "Déposer un spécimen"}
        </Button>
        {depose && (
          <Button type="button" variant="ghost" disabled={pending} onClick={retirer}>
            Retirer
          </Button>
        )}
      </div>
    </section>
  );
}
