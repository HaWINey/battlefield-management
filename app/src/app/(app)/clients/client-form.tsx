"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, Pencil } from "lucide-react";
import type { Client } from "@prisma/client";
import { createClient, updateClient } from "./actions";
import { clientTypeLabel } from "@/lib/labels";
import { ContactsEditor, type ContactRow } from "@/components/contacts-editor";
import { AddressAutocomplete } from "@/components/address-autocomplete";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Champ, useErreursChamps } from "@/components/ui/champ";
import { regles } from "@/components/ui/champ-logique";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogTrigger,
} from "@/components/ui/dialog";

/** L11-10 : vérifiés à la sortie du champ et avant l'envoi (le serveur garde sa validation zod). */
const REGLES = {
  name: regles.requis("Le nom est requis."),
  email: regles.courriel(),
  phone: regles.telephone(),
};

interface Props {
  /** Ouverture pilotée par un autre composant (ex. le bouton « Nouveau client ») : pas de bouton propre. */
  ouvert?: boolean;
  surChangementOuvert?: (ouvert: boolean) => void;
  /** Titre de la fenêtre, si différent du titre par défaut. */
  titre?: string;
  client?: Client;
  contacts?: ContactRow[];
}

export function ClientForm({ client, contacts, ouvert, surChangementOuvert, titre }: Props) {
  const [ouvertInterne, setOuvertInterne] = useState(false);
  const pilote = ouvert !== undefined;
  const open = pilote ? ouvert : ouvertInterne;
  const { erreurs, surSortie, verifierAvantEnvoi, formRef, viderErreurs } = useErreursChamps(REGLES);
  const setOpen = (o: boolean) => {
    if (!o) viderErreurs();
    if (pilote) surChangementOuvert?.(o);
    else setOuvertInterne(o);
  };
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const editing = !!client;

  function onSubmit(formData: FormData) {
    setError(null);
    if (!verifierAvantEnvoi(formData)) return;
    startTransition(async () => {
      const res = editing
        ? await updateClient(client!.id, formData)
        : await createClient(formData);
      if (res.ok) {
        toast.success(editing ? "Client mis à jour" : "Client créé");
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
            <Plus className="h-4 w-4" /> Nouveau client
          </Button>
        )}
      </DialogTrigger>
      )}
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{titre ?? (editing ? "Modifier le client" : "Nouveau client")}</DialogTitle>
        </DialogHeader>
        <form ref={formRef} noValidate action={onSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Champ id="client-nom" libelle="Nom" requis erreur={erreurs.name} className="space-y-2 sm:col-span-2">
              <Input name="name" autoComplete="name" defaultValue={client?.name ?? ""} required onBlur={surSortie} />
            </Champ>
            <div className="space-y-2">
              <Label htmlFor="type">Type</Label>
              <select
                id="type"
                name="type"
                defaultValue={client?.type ?? "RESIDENTIEL"}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              >
                {Object.entries(clientTypeLabel).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <Champ id="client-courriel" libelle="Courriel" erreur={erreurs.email} className="space-y-2">
              <Input name="email" type="email" inputMode="email" autoComplete="email" defaultValue={client?.email ?? ""} onBlur={surSortie} />
            </Champ>
            <Champ id="client-telephone" libelle="Téléphone" erreur={erreurs.phone} className="space-y-2">
              <Input name="phone" type="tel" inputMode="tel" autoComplete="tel" defaultValue={client?.phone ?? ""} onBlur={surSortie} />
            </Champ>
            <div className="sm:col-span-2">
              <AddressAutocomplete
                withCoords={false}
                defaults={{
                  address: client?.address ?? "",
                  city: client?.city ?? "",
                  postalCode: client?.postalCode ?? "",
                }}
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="notes">Notes</Label>
              <Textarea id="notes" name="notes" defaultValue={client?.notes ?? ""} />
            </div>
          </div>
          <ContactsEditor initial={contacts} />
          {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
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
