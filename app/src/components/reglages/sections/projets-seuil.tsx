"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Champ } from "@/components/ui/champ";
import { seuilEcartMarge } from "@/app/(app)/projets/projection-actions";
import { erreurSeuil } from "./projets-seuil-logique";

/** Champ du seuil d'alerte d'écart de marge (réglage `projets:seuil-ecart-marge`, par organisation). */
export function ReglageSeuilEcart({ initial, min, max, defaut }: { initial: number; min: number; max: number; defaut: number }) {
  const [valeur, setValeur] = useState(String(initial).replace(".", ","));
  const [enregistre, setEnregistre] = useState(initial);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();

  function enregistrer() {
    const e = erreurSeuil(valeur, min, max);
    setErreur(e);
    if (e) return;
    const points = Number(valeur.replace(",", ".").trim());
    demarrer(async () => {
      const r = (await seuilEcartMarge(points)) as { ok: boolean; error?: string; seuilPoints?: number };
      if (!r.ok) { setErreur(r.error ?? "Seuil invalide."); return; }
      const s = r.seuilPoints ?? points;
      setEnregistre(s);
      setValeur(String(s).replace(".", ","));
      toast.success(`Seuil d'écart de marge : ${String(s).replace(".", ",")} points`);
    });
  }

  const modifie = valeur.replace(",", ".").trim() !== String(enregistre);
  return (
    <section className="space-y-3 rounded-lg border bg-card p-4" data-reglage-seuil-ecart>
      <div>
        <h2 className="font-semibold">Alerte d&apos;écart de marge</h2>
        <p className="text-sm text-muted-foreground">
          Le cockpit d&apos;un projet passe en alerte quand la marge finale projetée descend de plus de ce nombre de points
          sous la marge prévue à la soumission. Affichage seulement : aucun message n&apos;est envoyé. Défaut : {defaut} points.
        </p>
      </div>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); enregistrer(); }}>
        <Champ id="seuil-ecart-marge" libelle="Seuil (points de marge)" erreur={erreur} aide={`De ${min} à ${max} points.`} className="w-48">
          <Input inputMode="decimal" value={valeur} onChange={(e) => { setValeur(e.target.value); setErreur(null); }} />
        </Champ>
        <Button type="submit" size="sm" disabled={enCours || !modifie} className="mb-6">
          {enCours ? "Enregistrement…" : "Enregistrer"}
        </Button>
      </form>
    </section>
  );
}
