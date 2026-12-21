"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, Pencil } from "lucide-react";
import type { Referrer } from "@prisma/client";
import { createReferrer, updateReferrer } from "./actions";
import { toDateInputValue } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

export const STATUT_LABEL: Record<string, string> = {
  NOUVEAU: "Nouveau",
  CONTACTE: "Contacté",
  INTERESSE: "Intéressé",
  ACTIF: "Actif",
  INACTIF: "Pas intéressé",
};

const selectCls = "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm";

export function ReferrerForm({ referrer, types }: { referrer?: Pick<Referrer, "id" | "nom" | "agence" | "type" | "phone" | "email" | "ville" | "statut" | "commission" | "nbReferences" | "notes" | "rappelContactAt">; types: string[] }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const editing = !!referrer;

  function onSubmit(formData: FormData) {
    setError(null);
    start(async () => {
      const res = editing ? await updateReferrer(referrer!.id, formData) : await createReferrer(formData);
      if (res.ok) {
        toast.success(editing ? "Référenceur mis à jour" : "Référenceur ajouté");
        setOpen(false);
        router.refresh();
      } else setError(res.error ?? "Erreur");
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {editing ? (
          <Button variant="ghost" size="icon" title="Modifier">
            <Pencil className="h-4 w-4" />
          </Button>
        ) : (
          <Button>
            <Plus className="h-4 w-4" /> Nouveau référenceur
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? `Modifier ${referrer!.nom}` : "Nouveau partenaire de référencement"}</DialogTitle>
        </DialogHeader>
        <form action={onSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="r-nom">Nom *</Label>
              <Input id="r-nom" name="nom" placeholder="Jean Tremblay" defaultValue={referrer?.nom ?? ""} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="r-agence">Agence / bannière</Label>
              <Input id="r-agence" name="agence" placeholder="RE/MAX, Sutton, Via Capitale…" defaultValue={referrer?.agence ?? ""} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="r-type">Type</Label>
              <Input id="r-type" name="type" list="r-types" placeholder="Courtier immobilier" defaultValue={referrer?.type ?? "Courtier immobilier"} />
              <datalist id="r-types">
                {types.map((t) => <option key={t} value={t} />)}
                <option value="Courtier immobilier" />
                <option value="Designer d'intérieur" />
                <option value="Architecte" />
                <option value="Notaire" />
                <option value="Entrepreneur général" />
              </datalist>
            </div>
            <div className="space-y-2">
              <Label htmlFor="r-statut">Statut</Label>
              <select id="r-statut" name="statut" defaultValue={referrer?.statut ?? "NOUVEAU"} className={selectCls}>
                {Object.entries(STATUT_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="r-phone">Téléphone</Label>
              <Input id="r-phone" name="phone" type="tel" defaultValue={referrer?.phone ?? ""} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="r-email">Courriel</Label>
              <Input id="r-email" name="email" type="email" defaultValue={referrer?.email ?? ""} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="r-ville">Ville / secteur</Label>
              <Input id="r-ville" name="ville" defaultValue={referrer?.ville ?? ""} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="r-nbref">Clients référés</Label>
              <Input id="r-nbref" name="nbReferences" type="number" min={0} defaultValue={referrer?.nbReferences ?? 0} />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="r-commission">Entente de référence (commission)</Label>
              <Input id="r-commission" name="commission" placeholder="Ex. : 5 % du contrat, ou 500 $ par client référé" defaultValue={referrer?.commission ?? ""} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="r-rappel">Relance « garder le contact »</Label>
              <Input id="r-rappel" name="rappelContactAt" type="date" defaultValue={toDateInputValue(referrer?.rappelContactAt)} />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="r-notes">Notes</Label>
              <Textarea id="r-notes" name="notes" defaultValue={referrer?.notes ?? ""} />
            </div>
          </div>
          {error && <p className="text-sm font-medium text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="submit" disabled={pending}>{pending ? "Enregistrement…" : "Enregistrer"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
