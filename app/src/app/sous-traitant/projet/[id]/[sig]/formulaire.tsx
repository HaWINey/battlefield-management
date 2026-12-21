"use client";

import { useState } from "react";
import { CheckCircle2, Loader2, Paperclip } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

/** Formulaire « votre prix pour ce projet » (multipart : les PDF dépassent la limite des Server Actions). */
export function FormulairePrixProjet({ id, sig, reponse }: { id: string; sig: string; reponse: { statut: string; montant: number | null; delai: string | null } | null }) {
  const [busy, setBusy] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState<"prix" | "refus" | null>(null);
  const [fichiers, setFichiers] = useState<File[]>([]);

  if (fait) {
    return (
      <div data-prix-projet="envoye" className="flex items-start gap-3 rounded-xl border bg-card p-6 text-sm shadow-sm">
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
        <p>{fait === "prix" ? "Merci! Votre prix est bien reçu. Je vous reviens rapidement." : "Merci de m'avoir répondu, ce sera pour une prochaine fois!"}</p>
      </div>
    );
  }

  async function envoyer(disponible: boolean, form: HTMLFormElement) {
    setBusy(true);
    setErreur(null);
    const fd = new FormData(form);
    fd.delete("fichiers");
    for (const f of fichiers) fd.append("fichiers", f);
    fd.set("id", id);
    fd.set("sig", sig);
    fd.set("disponible", disponible ? "oui" : "non");
    try {
      const r = await fetch("/api/sous-traitant/prix-projet", { method: "POST", body: fd });
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (r.ok && j.ok) setFait(disponible ? "prix" : "refus");
      else setErreur(j.error ?? "Une erreur est survenue.");
    } catch {
      setErreur("Connexion impossible. Réessayez dans un instant.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); void envoyer(true, e.currentTarget); }} className="space-y-5 rounded-xl border bg-card p-6 shadow-sm" data-formulaire-prix-projet>
      <h2 className="font-semibold">Votre prix pour ce projet</h2>
      {reponse && (
        <p className="rounded-md bg-muted p-3 text-sm">
          {reponse.statut === "REFUSEE" ? "Vous avez indiqué ne pas être disponible." : `Prix déjà reçu${reponse.montant !== null ? ` : ${reponse.montant.toLocaleString("fr-CA")} $` : ""}${reponse.delai ? ` (${reponse.delai})` : ""}.`} Vous pouvez le mettre à jour ici.
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="montant">Prix total, avant taxes</Label>
          <div className="flex items-center gap-1">
            <Input id="montant" name="montant" inputMode="decimal" placeholder="0,00" />
            <span className="text-sm text-muted-foreground">$</span>
          </div>
        </div>
        <div className="space-y-1">
          <Label htmlFor="delai">Délai / disponibilité</Label>
          <Input id="delai" name="delai" placeholder="ex. disponible dans 2 semaines, 3 jours de travail" maxLength={200} />
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor="conditions">Conditions (inclus, exclu, matériaux fournis…)</Label>
        <Textarea id="conditions" name="conditions" rows={3} maxLength={1500} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="note">Questions ou commentaires</Label>
        <Textarea id="note" name="note" rows={2} maxLength={1500} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="fichiers" className="flex items-center gap-1"><Paperclip className="h-4 w-4" /> Votre soumission (PDF, photo, Excel — 15 Mo au plus)</Label>
        <Input id="fichiers" type="file" multiple accept=".pdf,image/*,.xlsx,.xls,.csv,.doc,.docx" onChange={(e) => setFichiers(Array.from(e.target.files ?? []).slice(0, 3))} />
      </div>
      {erreur && <p className="text-sm text-destructive" role="alert">{erreur}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>{busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Envoyer mon prix</Button>
        <Button type="button" variant="outline" disabled={busy} onClick={(e) => void envoyer(false, e.currentTarget.form!)}>Pas disponible pour ce projet</Button>
      </div>
    </form>
  );
}
