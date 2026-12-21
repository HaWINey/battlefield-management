"use client";

/**
 * Bouton « Modifier le prévu » de la carte « Prévu vs réel » : budget INTERNE du projet par poste (ce que l'entreprise
 * pense réellement dépenser), séparé du prix de vente de la soumission. Champ vide = poste retiré (la ligne remontre la
 * soumission). Matériaux : montant fixe, ou la liste d'achat du projet + un ajustement.
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Pencil } from "lucide-react";
import type { BudgetLecture } from "@/lib/projects/budget";
import type { PosteAEcrire } from "@/lib/projects/budget";
import { modifierBudgetProjet } from "@/app/(app)/projets/budget-actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatCAD } from "@/lib/utils";

const nombre = (t: string): number | null => {
  const x = t.trim().replace(/\s/g, "").replace(",", ".");
  return x && Number.isFinite(Number(x)) && Number(x) >= 0 ? Number(x) : null;
};
const texte = (v: number | null | undefined) => (v == null ? "" : String(v).replace(".", ","));

export function ModifierPrevu({ budget }: { budget: BudgetLecture }) {
  const [ouvert, setOuvert] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setOuvert(true)}>
        <Pencil className="h-3.5 w-3.5" /> Modifier le prévu
      </Button>
      {ouvert && <Formulaire budget={budget} onClose={() => setOuvert(false)} />}
    </>
  );
}

function Formulaire({ budget, onClose }: { budget: BudgetLecture; onClose: () => void }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const mat = budget.lignes.find((l) => l.poste === "MATERIAUX");
  const [valeurs, setValeurs] = useState<Record<string, string>>(() => Object.fromEntries(budget.lignes.map((l) => [l.poste, l.materiauxDepuisListeAchat ? "" : texte(l.interne)])));
  const [liste, setListe] = useState(!!mat?.materiauxDepuisListeAchat);
  const [ajustement, setAjustement] = useState(texte(mat?.ajustement ?? null));
  const [erreur, setErreur] = useState<string | null>(null);

  function enregistrer() {
    setErreur(null);
    const postes: PosteAEcrire[] = [];
    for (const l of budget.lignes) {
      const note = l.note ?? null;
      if (l.poste === "MATERIAUX" && liste) {
        const aj = ajustement.trim() ? Number(ajustement.trim().replace(/\s/g, "").replace(",", ".")) : 0;
        if (!Number.isFinite(aj)) return setErreur("Ajustement des matériaux invalide.");
        postes.push({ poste: l.poste, materiauxDepuisListeAchat: true, ajustement: aj, note });
        continue;
      }
      const brut = valeurs[l.poste] ?? "";
      if (!brut.trim()) continue; // vide = poste retiré (remplacer : true)
      const v = nombre(brut);
      if (v == null) return setErreur(`${l.libelle} : nombre invalide.`);
      postes.push(l.poste === "HEURES" ? { poste: l.poste, heures: v, note } : { poste: l.poste, montant: v, note });
    }
    demarrer(async () => {
      const r = await modifierBudgetProjet(budget.projectId, postes, true);
      if (!r.ok) return setErreur(("error" in r && r.error) || "Erreur");
      toast.success("Prévu enregistré");
      router.refresh();
      onClose();
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Modifier le prévu</DialogTitle>
          <DialogDescription>
            Budget interne : ce que tu penses réellement dépenser, poste par poste (avant taxes). Un champ vide laisse la ligne sur la soumission
            {budget.soumission ? ` ${budget.soumission}` : ""}. Le prix de vente ne change pas.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          {budget.lignes.map((l) => {
            const heures = l.poste === "HEURES";
            const rep = l.soumission != null && l.soumission > 0 ? (heures ? `${l.soumission} h` : formatCAD(l.soumission)) : null;
            const matLie = l.poste === "MATERIAUX" && liste;
            return (
              <div key={l.poste} className="rounded-md border p-2">
                <div className="flex items-center gap-3">
                  <label htmlFor={`b-${l.poste}`} className="min-w-0 flex-1 text-sm">
                    {l.libelle}
                    <span className="block text-xs text-muted-foreground">{rep ? `Soumission : ${rep}` : "Rien dans la soumission"}</span>
                  </label>
                  {matLie ? (
                    <span className="text-sm tabular-nums">{formatCAD((l.totalListeAchat ?? 0) + (nombre(ajustement) ?? 0))}</span>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <Input id={`b-${l.poste}`} inputMode="decimal" className="h-9 w-32 text-right" placeholder="—" value={valeurs[l.poste] ?? ""} onChange={(e) => setValeurs((v) => ({ ...v, [l.poste]: e.target.value }))} />
                      <span className="w-4 text-sm text-muted-foreground">{heures ? "h" : "$"}</span>
                    </div>
                  )}
                </div>
                {heures && <p className="mt-1 text-xs text-muted-foreground">Sans montant de main-d&apos;œuvre, elle se calcule : heures × taux horaire coût.</p>}
                {l.poste === "MATERIAUX" && (
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
                    <label className="flex items-center gap-2">
                      <input type="checkbox" className="h-4 w-4" checked={liste} onChange={(e) => setListe(e.target.checked)} />
                      Matériaux = liste d&apos;achat du projet
                    </label>
                    {liste && (
                      <span className="flex items-center gap-1.5">
                        + ajustement
                        <Input inputMode="decimal" className="h-8 w-24 text-right" placeholder="0" value={ajustement} onChange={(e) => setAjustement(e.target.value)} />$
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          {erreur && <p className="text-sm text-destructive">{erreur}</p>}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={enCours}>Annuler</Button>
          <Button type="button" onClick={enregistrer} disabled={enCours}>
            {enCours && <Loader2 className="h-4 w-4 animate-spin" />} Enregistrer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
