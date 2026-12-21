"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, Pencil } from "lucide-react";
import type { SousTraitant } from "@prisma/client";
import { createSousTraitant, updateSousTraitant } from "./actions";
import { toDateInputValue } from "@/lib/utils";
import { SPECIALITES, normaliserSpecialite } from "@/lib/sous-traitants/specialites";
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
import { ListeCherchable } from "@/components/ui/liste-cherchable";
import { Champ, MessageErreurChamp, useErreursChamps } from "@/components/ui/champ";
import { idsChamp, regles } from "@/components/ui/champ-logique";

export const STATUT_LABEL: Record<string, string> = {
  NOUVEAU: "Nouveau",
  RENCONTRE: "Rencontré",
  ACTIF: "Actif",
  INACTIF: "Inactif",
};

const selectCls = "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm";

/** L11-10 : vérifiés à la sortie du champ et avant l'envoi (le serveur revérifie et renvoie `champs`). */
const REGLES = {
  nom: regles.requis("Le nom est requis."),
  phone: regles.telephone(),
  email: regles.courriel(),
};

/** `specialites` : ignoré depuis la liste fixe (lib/sous-traitants/specialites.ts), gardé pour les appelants. */
export function SousTraitantForm({
  sousTraitant,
}: {
  sousTraitant?: Pick<SousTraitant, "id" | "nom" | "contactNom" | "specialite" | "phone" | "email" | "website" | "facebook" | "instagram" | "linkedin" | "ville" | "statut" | "tarifs" | "notes" | "rappelContactAt">;
  specialites?: string[];
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const editing = !!sousTraitant;
  const { erreurs, surSortie, verifierAvantEnvoi, appliquerErreursServeur, formRef, viderErreurs } = useErreursChamps(REGLES);

  function onSubmit(formData: FormData) {
    setError(null);
    if (!verifierAvantEnvoi(formData)) return;
    start(async () => {
      const res = editing
        ? await updateSousTraitant(sousTraitant!.id, formData)
        : await createSousTraitant(formData);
      if (res.ok) {
        toast.success(editing ? "Sous-traitant mis à jour" : "Sous-traitant ajouté");
        setOpen(false);
        router.refresh();
      } else if (!appliquerErreursServeur(res.champs)) setError(res.error ?? "Erreur");
    });
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) { viderErreurs(); setError(null); } }}>
      <DialogTrigger asChild>
        {editing ? (
          <Button variant="ghost" size="icon" title="Modifier" aria-label={`Modifier ${sousTraitant!.nom}`}>
            <Pencil className="h-4 w-4" />
          </Button>
        ) : (
          <Button>
            <Plus className="h-4 w-4" /> Nouveau sous-traitant
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {editing ? `Modifier ${sousTraitant!.nom}` : "Nouveau sous-traitant / personne-ressource"}
          </DialogTitle>
        </DialogHeader>
        <form ref={formRef} noValidate action={onSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Champ id="st-nom" libelle="Compagnie / nom" requis erreur={erreurs.nom} className="space-y-2">
              <Input name="nom" autoComplete="organization" defaultValue={sousTraitant?.nom ?? ""} required onBlur={surSortie} />
            </Champ>
            <div className="space-y-2">
              <Label htmlFor="st-specialite">Spécialité *</Label>
              <ListeCherchable id="st-specialite" name="specialite" defaultValue={sousTraitant ? normaliserSpecialite(sousTraitant.specialite) : ""} required placeholder="Choisir…" options={SPECIALITES.map((s) => ({ valeur: s, libelle: s }))} />
              {erreurs.specialite && <MessageErreurChamp id={idsChamp("st-specialite").erreur}>{erreurs.specialite}</MessageErreurChamp>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="st-contact">Personne-contact</Label>
              <Input id="st-contact" name="contactNom" defaultValue={sousTraitant?.contactNom ?? ""} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="st-statut">Statut</Label>
              <select
                id="st-statut"
                name="statut"
                defaultValue={sousTraitant?.statut ?? "NOUVEAU"}
                className={selectCls}
              >
                {Object.entries(STATUT_LABEL).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
            <Champ id="st-phone" libelle="Téléphone" erreur={erreurs.phone} className="space-y-2">
              <Input name="phone" type="tel" inputMode="tel" autoComplete="tel" defaultValue={sousTraitant?.phone ?? ""} onBlur={surSortie} />
            </Champ>
            <Champ id="st-email" libelle="Courriel" erreur={erreurs.email} className="space-y-2">
              <Input name="email" type="email" inputMode="email" autoComplete="email" defaultValue={sousTraitant?.email ?? ""} onBlur={surSortie} />
            </Champ>
            <div className="space-y-2">
              <Label htmlFor="st-ville">Ville / secteur</Label>
              <Input id="st-ville" name="ville" defaultValue={sousTraitant?.ville ?? ""} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="st-website">Site web</Label>
              <Input id="st-website" name="website" type="url" placeholder="https://…" defaultValue={sousTraitant?.website ?? ""} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="st-facebook">Facebook</Label>
              <Input id="st-facebook" name="facebook" type="url" placeholder="https://facebook.com/…" defaultValue={sousTraitant?.facebook ?? ""} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="st-instagram">Instagram</Label>
              <Input id="st-instagram" name="instagram" type="url" placeholder="https://instagram.com/…" defaultValue={sousTraitant?.instagram ?? ""} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="st-linkedin">LinkedIn</Label>
              <Input id="st-linkedin" name="linkedin" type="url" placeholder="https://linkedin.com/company/…" defaultValue={sousTraitant?.linkedin ?? ""} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="st-rappel">Relance « garder le contact »</Label>
              <Input
                id="st-rappel"
                name="rappelContactAt"
                type="date"
                defaultValue={toDateInputValue(sousTraitant?.rappelContactAt)}
              />
              <p className="text-xs text-muted-foreground">Remonte dans « À faire » au dashboard.</p>
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="st-tarifs">Prix / tarifs discutés</Label>
              <Textarea
                id="st-tarifs"
                name="tarifs"
                placeholder="Ex. : 6,50 $/pi² pose céramique, 95 $/h plombier, minimum 500 $…"
                defaultValue={sousTraitant?.tarifs ?? ""}
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="st-notes">Notes (rencontres, impressions, références…)</Label>
              <Textarea id="st-notes" name="notes" defaultValue={sousTraitant?.notes ?? ""} />
            </div>
          </div>
          {error && <p className="text-sm font-medium text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending ? "Enregistrement…" : "Enregistrer"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
