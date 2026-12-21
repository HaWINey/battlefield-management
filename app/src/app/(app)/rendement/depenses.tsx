"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { confirmer } from "@/components/ui/confirmation";
import { TableauDonnees } from "@/components/ui/tableau-donnees";
import { formatCAD } from "@/lib/utils";
import { depenseAjouter, depenseModifier, depenseSupprimer } from "./actions";

/**
 * L7-08 — Dépenses saisies à la main (pancartes, salon, Kijiji, imprimés…) : fenêtre d'ajout / de modification et liste
 * de la période. Elles comptent dans le coût de leur source. Ce n'est PAS une écriture comptable.
 */

export interface DepenseAffichee {
  id: string;
  source: string;
  montant: number;
  date: string;
  note: string | null;
}

const AUTRE = "__autre";
const PREFIXE_AUTRE = "Autre : ";
const selectCls = "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm";

function FenetreDepense({ sources, aujourdhui, depense }: { sources: readonly string[]; aujourdhui: string; depense?: DepenseAffichee }) {
  const router = useRouter();
  const [ouvert, setOuvert] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const estAutre = !!depense && !sources.includes(depense.source);
  const [choix, setChoix] = useState<string>(depense ? (estAutre ? AUTRE : depense.source) : sources[0] ?? AUTRE);

  function envoyer(f: FormData) {
    setErreur(null);
    const source = choix === AUTRE ? `${PREFIXE_AUTRE}${String(f.get("autre") ?? "").trim()}` : choix;
    const entree = { source, montant: String(f.get("montant") ?? ""), date: String(f.get("date") ?? ""), note: String(f.get("note") ?? "") };
    demarrer(async () => {
      const r = depense ? await depenseModifier(depense.id, entree) : await depenseAjouter(entree);
      if (r.ok) {
        toast.success(depense ? "Dépense modifiée" : "Dépense ajoutée");
        setOuvert(false);
        router.refresh();
      } else setErreur(r.error ?? "Erreur");
    });
  }

  return (
    <Dialog open={ouvert} onOpenChange={setOuvert}>
      <DialogTrigger asChild>
        {depense ? (
          <Button variant="ghost" size="icon" title="Modifier" aria-label={`Modifier la dépense ${depense.source}`}>
            <Pencil className="h-4 w-4" />
          </Button>
        ) : (
          <Button variant="outline" size="sm">
            <Plus className="h-4 w-4" /> Ajouter une dépense (pancartes, salon…)
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{depense ? "Modifier la dépense" : "Ajouter une dépense"}</DialogTitle>
          <DialogDescription>
            Compte dans le coût par lead, par RDV et par contrat de sa source. Ce n&apos;est pas une écriture comptable : la
            comptabilité reste l&apos;endroit des dépenses réelles.
          </DialogDescription>
        </DialogHeader>
        <form action={envoyer} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="d-source">Source</Label>
            <select id="d-source" className={selectCls} value={choix} onChange={(e) => setChoix(e.target.value)}>
              {sources.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
              <option value={AUTRE}>Autre : …</option>
            </select>
          </div>
          {choix === AUTRE && (
            <div className="space-y-2">
              <Label htmlFor="d-autre">Autre source</Label>
              <Input id="d-autre" name="autre" placeholder="Salon de l'habitation, Kijiji, imprimés…" defaultValue={estAutre ? depense!.source.replace(/^Autre\s*:\s*/, "") : ""} required />
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="d-montant">Montant avant taxes ($)</Label>
              <Input id="d-montant" name="montant" inputMode="decimal" placeholder="100" defaultValue={depense ? String(depense.montant) : ""} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="d-date">Date</Label>
              <Input id="d-date" name="date" type="date" max={aujourdhui} defaultValue={depense?.date ?? aujourdhui} required />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="d-note">Note</Label>
            <Textarea id="d-note" name="note" rows={2} placeholder="200 pancartes, salon du 12 au 14…" defaultValue={depense?.note ?? ""} />
          </div>
          {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
          <DialogFooter>
            <Button type="submit" disabled={enCours}>{enCours ? "Enregistrement…" : "Enregistrer"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Bouton « Ajouter une dépense » (fenêtre). */
export function BoutonDepense({ sources, aujourdhui }: { sources: readonly string[]; aujourdhui: string }) {
  return <FenetreDepense sources={sources} aujourdhui={aujourdhui} />;
}

function BoutonSupprimer({ depense }: { depense: DepenseAffichee }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  return (
    <Button
      variant="ghost"
      size="icon"
      title="Supprimer"
      aria-label={`Supprimer la dépense ${depense.source}`}
      disabled={enCours}
      onClick={async () => {
        if (!(await confirmer(`Supprimer la dépense « ${depense.source} » de ${formatCAD(depense.montant)} ? Elle ne comptera plus dans le coût de sa source.`))) return;
        demarrer(async () => {
          const r = await depenseSupprimer(depense.id);
          if (r.ok) {
            toast.success("Dépense supprimée");
            router.refresh();
          } else toast.error(r.error ?? "Erreur");
        });
      }}
    >
      <Trash2 className="h-4 w-4" />
    </Button>
  );
}

/** Liste des dépenses saisies à la main de la période, modifiables et supprimables (corbeille douce). */
export function ListeDepenses({ depenses, sources, aujourdhui }: { depenses: DepenseAffichee[]; sources: readonly string[]; aujourdhui: string }) {
  return (
    <TableauDonnees
      data-tableau="depenses-manuelles"
      colonnes={[
        { cle: "date", titre: "Date", type: "date" },
        { cle: "source", titre: "Source" },
        { cle: "montant", titre: "Montant avant taxes", type: "montant", total: "somme" },
        { cle: "note", titre: "Note", secondaire: true },
        { cle: "actions", titre: "", triable: false, cherchable: false, csv: false },
      ]}
      lignes={depenses.map((d) => ({
        id: d.id,
        cellules: {
          date: d.date,
          source: d.source,
          montant: d.montant,
          note: d.note,
          actions: {
            v: null,
            aff: (
              <span className="flex justify-end gap-1">
                <FenetreDepense sources={sources} aujourdhui={aujourdhui} depense={d} />
                <BoutonSupprimer depense={d} />
              </span>
            ),
          },
        },
      }))}
      vide="Aucune dépense saisie à la main sur cette période."
      exportCsv="depenses-marketing"
      dense
    />
  );
}
