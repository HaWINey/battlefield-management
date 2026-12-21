"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { ListeCherchable } from "@/components/ui/liste-cherchable";
import { marquerIntercompagnie } from "./actions";

interface Compte { id: string; numero: string; nom: string; type: string; intercompagnie: boolean }

/** Comptes intercompagnies d'UNE organisation : liste des comptes marqués + ajout par liste cherchable. */
export function MarquageIntercompagnie({ organizationId, nom, comptes, ecriture }: { organizationId: string; nom: string; comptes: Compte[]; ecriture: boolean }) {
  const [choix, setChoix] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const marques = comptes.filter((c) => c.intercompagnie);
  const changer = (accountId: string, valeur: boolean) =>
    demarrer(async () => {
      setErreur(null);
      const r = await marquerIntercompagnie(organizationId, accountId, valeur);
      if (!r.ok) setErreur(r.error ?? "Erreur");
      else setChoix("");
    });
  return (
    <div className="space-y-2">
      <h4 className="font-medium">{nom}</h4>
      {marques.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aucun compte intercompagnie.</p>
      ) : (
        <ul className="text-sm">
          {marques.map((c) => (
            <li key={c.id} className="flex items-center justify-between py-0.5">
              <span>{c.numero} · {c.nom}</span>
              {ecriture && <Button type="button" variant="ghost" size="sm" disabled={enCours} onClick={() => changer(c.id, false)}>Retirer</Button>}
            </li>
          ))}
        </ul>
      )}
      {ecriture && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-[16rem] flex-1">
            <ListeCherchable
              options={comptes.filter((c) => !c.intercompagnie).map((c) => ({ valeur: c.id, libelle: `${c.numero} · ${c.nom}`, detail: c.type }))}
              value={choix}
              onChange={setChoix}
              placeholder="Choisir un compte…"
              aria-label={`Compte intercompagnie de ${nom}`}
            />
          </div>
          <Button type="button" size="sm" variant="outline" disabled={!choix || enCours} onClick={() => changer(choix, true)}>Marquer intercompagnie</Button>
        </div>
      )}
      {erreur && <p className="text-sm text-destructive">{erreur}</p>}
    </div>
  );
}
