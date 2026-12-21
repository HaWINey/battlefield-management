"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, Pencil } from "lucide-react";
import type { Lead } from "@prisma/client";
import { createLead, updateLead } from "./actions";
import { leadStageLabel, leadSourceLabel } from "@/lib/labels";
import { ContactsEditor, type ContactRow } from "@/components/contacts-editor";
import { AddressAutocomplete } from "@/components/address-autocomplete";
import { DateTimePicker } from "@/components/datetime-picker";
import { toDateTimeLocalInput } from "@/lib/utils";
import type { SelectOption } from "@/lib/queries";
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

interface Props {
  /** Ouverture pilotée par un autre composant (ex. le bouton « Nouveau client ») : pas de bouton propre. */
  ouvert?: boolean;
  surChangementOuvert?: (ouvert: boolean) => void;
  /** Titre de la fenêtre, si différent du titre par défaut. */
  titre?: string;
  lead?: Lead;
  clients: SelectOption[];
  users: SelectOption[];
  contacts?: ContactRow[];
}

const ETAPES_A_LA_CREATION = ["NOUVEAU", "CONTACTE"] as const;

const selectCls =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm";

export function LeadForm({ lead, clients, users, contacts, ouvert, surChangementOuvert, titre }: Props) {
  const [ouvertInterne, setOuvertInterne] = useState(false);
  const pilote = ouvert !== undefined;
  const open = pilote ? ouvert : ouvertInterne;
  const setOpen = (o: boolean) => (pilote ? surChangementOuvert?.(o) : setOuvertInterne(o));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const editing = !!lead;

  function onSubmit(formData: FormData) {
    setError(null);
    // Convertir rdvAt de l'heure locale du navigateur en ISO UTC
    const rdvRaw = formData.get("rdvAt") as string;
    if (rdvRaw) formData.set("rdvAt", new Date(rdvRaw).toISOString());
    startTransition(async () => {
      const res = editing
        ? await updateLead(lead!.id, formData)
        : await createLead(formData);
      if (res.ok) {
        toast.success(editing ? "Lead mis à jour" : "Lead créé");
        setOpen(false);
        router.refresh();
      } else {
        setError(res.error ?? "Erreur");
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {!pilote && (
      <DialogTrigger asChild>
        {editing ? (
          <Button variant="outline" size="sm">
            <Pencil className="h-4 w-4" /> Modifier
          </Button>
        ) : (
          <Button>
            <Plus className="h-4 w-4" /> Nouveau lead
          </Button>
        )}
      </DialogTrigger>
      )}
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{titre ?? (editing ? "Modifier le lead" : "Nouveau lead")}</DialogTitle>
        </DialogHeader>
        <form action={onSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[7rem_1fr]">
            <div className="space-y-2">
              <Label htmlFor="civilite">Civilité</Label>
              <select id="civilite" name="civilite" defaultValue={lead?.civilite ?? ""} className={selectCls}>
                <option value="">—</option>
                <option value="M.">M.</option>
                <option value="Mme">Mme</option>
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="title">Titre *</Label>
              <Input id="title" name="title" defaultValue={lead?.title ?? ""} required />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="clientId">Client existant</Label>
              <ListeCherchable id="clientId" name="clientId" defaultValue={lead?.clientId ?? ""} vide="— Aucun / nouveau —" options={clients.map((c) => ({ valeur: c.id, libelle: c.label, recherche: c.recherche }))} />
            </div>
            {/* L2A-02 : l'étape se change sur la fiche ou le tableau (avec ses règles), jamais par « Modifier ».
                À la création : Nouveau ou Contacté seulement. */}
            {!editing && (
              <div className="space-y-2">
                <Label htmlFor="stage">Étape</Label>
                <select id="stage" name="stage" defaultValue="NOUVEAU" className={selectCls}>
                  {ETAPES_A_LA_CREATION.map((v) => (
                    <option key={v} value={v}>
                      {leadStageLabel[v]}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="source">Source</Label>
              <select id="source" name="source" defaultValue={lead?.source ?? ""} className={selectCls}>
                <option value="">—</option>
                {Object.entries(leadSourceLabel).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="valeurEstimee">Valeur estimée ($)</Label>
              <Input
                id="valeurEstimee"
                name="valeurEstimee"
                type="number"
                step="0.01"
                defaultValue={lead?.valeurEstimee ? Number(lead.valeurEstimee) : ""}
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="assignedToId">Assigné à</Label>
              <select id="assignedToId" name="assignedToId" defaultValue={lead?.assignedToId ?? ""} className={selectCls}>
                <option value="">—</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label>Rendez-vous (date et heure)</Label>
              <DateTimePicker name="rdvAt" value={toDateTimeLocalInput(lead?.rdvAt) ?? ""} />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="description">Description</Label>
              <Textarea id="description" name="description" defaultValue={lead?.description ?? ""} />
            </div>
          </div>
          <AddressAutocomplete
            defaults={{
              address: lead?.address,
              city: lead?.city,
              postalCode: lead?.postalCode,
              lat: lead?.lat,
              lng: lead?.lng,
            }}
            label="Adresse du prospect"
          />
          <ContactsEditor initial={contacts} />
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
