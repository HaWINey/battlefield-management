"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Timer } from "lucide-react";
import { reglerRabaisSignatureDevis } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export interface EtatRabaisDevis {
  etat: string;
  resume: string;
  choix: { actif: boolean | null; heures: number | null; type: string | null; valeur: number | null };
  enVigueur: { actif: boolean; heures: number; type: string; valeur: number };
  entreprise: { actif: boolean; heures: number; type: string; valeur: number };
}

/**
 * Rabais de signature rapide de CE devis : réglage de l'entreprise par défaut, propre rabais ou aucun. Après l'envoi,
 * le délai se change encore et le décompte peut repartir. Rien n'est envoyé au client d'ici.
 */
export function RabaisDevis({ quoteId, etat, signee }: { quoteId: string; etat: EtatRabaisDevis; signee: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [mode, setMode] = useState(etat.choix.actif === null ? "entreprise" : etat.choix.actif ? "oui" : "non");
  const [valeur, setValeur] = useState(String(etat.choix.valeur ?? etat.enVigueur.valeur ?? ""));
  const [type, setType] = useState(etat.choix.type ?? etat.enVigueur.type);
  const [heures, setHeures] = useState(String(etat.choix.heures ?? etat.enVigueur.heures));
  const envoyee = etat.etat === "EN_COURS" || etat.etat === "TERMINE";

  function enregistrer(relancer = false) {
    start(async () => {
      const r = await reglerRabaisSignatureDevis(quoteId, mode === "oui"
        ? { actif: true, valeur: Number(valeur.replace(",", ".")), type, heures: Number(heures), relancer }
        : { actif: mode === "non" ? false : null, valeur: null, type: null, heures: null, relancer });
      if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
      toast.success(`Rabais : ${r.resume ?? "enregistré"}`);
      router.refresh();
    });
  }

  return (
    <div className="space-y-2 rounded-md border p-3 text-sm" data-rabais-devis>
      <p className="flex items-center gap-2 font-medium"><Timer className="h-4 w-4 text-primary" /> Rabais de signature rapide : <span className="font-normal">{etat.resume}</span></p>
      {!signee && (
        <div className="flex flex-wrap items-end gap-2">
          <select aria-label="Rabais de cette soumission" value={mode} onChange={(e) => setMode(e.target.value)} className="h-8 rounded-md border border-input bg-background px-2 text-sm">
            <option value="entreprise">Utiliser le réglage de l&apos;entreprise ({etat.entreprise.actif ? `${etat.entreprise.valeur}${etat.entreprise.type === "MONTANT" ? " $" : " %"}, ${etat.entreprise.heures} h` : "désactivé"})</option>
            <option value="oui">Rabais propre à cette soumission</option>
            <option value="non">Aucun rabais pour cette soumission</option>
          </select>
          {mode === "oui" && (
            <>
              <Input aria-label="Valeur du rabais" inputMode="decimal" className="h-8 w-20" value={valeur} onChange={(e) => setValeur(e.target.value)} />
              <select aria-label="Type de rabais" value={type} onChange={(e) => setType(e.target.value)} className="h-8 rounded-md border border-input bg-background px-2 text-sm">
                <option value="POURCENTAGE">%</option>
                <option value="MONTANT">$ avant taxes</option>
              </select>
              <span className="text-muted-foreground">pendant</span>
              <Input aria-label="Délai en heures" inputMode="numeric" className="h-8 w-20" value={heures} onChange={(e) => setHeures(e.target.value)} />
              <span className="text-muted-foreground">heures</span>
            </>
          )}
          <Button type="button" size="sm" className="h-8" disabled={pending} onClick={() => enregistrer(false)}>Enregistrer</Button>
          {envoyee && mode !== "non" && (
            <Button type="button" size="sm" variant="outline" className="h-8" disabled={pending} onClick={() => enregistrer(true)}>Repartir le décompte maintenant</Button>
          )}
        </div>
      )}
      {!signee && <p className="text-xs text-muted-foreground">Le décompte part à l&apos;envoi de la soumission au client. Le rabais est déduit seulement si le client signe dans le délai.</p>}
    </div>
  );
}
