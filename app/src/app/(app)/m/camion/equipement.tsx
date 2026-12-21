"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ETATS_EQUIPEMENT, LIBELLE_ETAT, type ElementEquipement, type EtatEquipement } from "@/lib/flotte/equipement";
import { changerEtatEquipement, modifierEquipement } from "./equipement-actions";

const COULEUR: Record<EtatEquipement, string> = {
  PRESENT: "border-success-bord bg-success-doux text-success",
  MANQUANT: "border-destructive-bord bg-destructive-doux text-destructive",
  A_REMPLACER: "border-warning-bord bg-warning-doux text-warning",
};

/**
 * Équipement standard d'un véhicule. Téléphone (employé) : un toucher change l'état, enregistré tout de suite.
 * Bureau (`bureau`) : états + notes + éléments propres au véhicule, enregistrés d'un coup.
 */
export function EquipementListe({ vehicleId, elements, bureau = false }: { vehicleId: string; elements: ElementEquipement[]; bureau?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [liste, setListe] = useState(elements);
  const [nouveau, setNouveau] = useState("");

  function changer(cle: string, etat: EtatEquipement) {
    setListe((l) => l.map((e) => (e.cle === cle ? { ...e, etat } : e)));
    if (bureau) return;
    start(async () => {
      const r = await changerEtatEquipement(vehicleId, cle, etat);
      if (!r.ok) {
        toast.error(r.error ?? "Erreur");
        setListe(elements);
      } else router.refresh();
    });
  }

  function enregistrer() {
    start(async () => {
      const r = await modifierEquipement(vehicleId, liste.map((e) => ({ cle: e.cle, libelle: e.libelle, etat: e.etat, note: e.note })));
      if (r.ok) {
        toast.success("Équipement enregistré");
        router.refresh();
      } else toast.error(r.error ?? "Erreur");
    });
  }

  return (
    <div className="space-y-3">
      <ul className="space-y-2">
        {liste.map((e) => (
          <li key={e.cle} className="rounded-lg border bg-card p-3">
            <p className="font-medium leading-tight">{e.libelle}</p>
            {!bureau && e.note && <p className="mt-0.5 text-xs text-muted-foreground">{e.note}</p>}
            <div className="mt-2 grid grid-cols-3 gap-2">
              {ETATS_EQUIPEMENT.map((etat) => (
                <button
                  key={etat}
                  type="button"
                  disabled={pending && !bureau}
                  onClick={() => changer(e.cle, etat)}
                  className={cn(
                    "min-h-12 rounded-md border px-2 text-sm font-medium",
                    e.etat === etat ? COULEUR[etat] : "bg-background text-muted-foreground hover:bg-muted",
                  )}
                  aria-pressed={e.etat === etat}
                >
                  {LIBELLE_ETAT[etat]}
                </button>
              ))}
            </div>
            {bureau && (
              <Input
                className="mt-2"
                placeholder="Note (facultatif)"
                value={e.note ?? ""}
                onChange={(ev) => setListe((l) => l.map((x) => (x.cle === e.cle ? { ...x, note: ev.target.value || null } : x)))}
              />
            )}
          </li>
        ))}
      </ul>
      {bureau && (
        <div className="space-y-3">
          <div className="flex gap-2">
            <Input placeholder="Ajouter un élément propre à ce véhicule" value={nouveau} onChange={(ev) => setNouveau(ev.target.value)} />
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                const libelle = nouveau.trim();
                if (!libelle) return;
                setListe((l) => [...l, { cle: libelle, libelle, etat: null, note: null }]);
                setNouveau("");
              }}
            >
              Ajouter
            </Button>
          </div>
          <Button type="button" onClick={enregistrer} disabled={pending}>{pending ? "Enregistrement…" : "Enregistrer l'équipement"}</Button>
        </div>
      )}
    </div>
  );
}
