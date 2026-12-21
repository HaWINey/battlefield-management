"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, Pencil } from "lucide-react";
import type { Project } from "@prisma/client";
import { createProject, updateProject } from "./actions";
import { projectStatusLabel } from "@/lib/labels";
import { toDateInputValue } from "@/lib/utils";
import type { SelectOption, ClientOption } from "@/lib/queries";
import { AddressAutocomplete } from "@/components/address-autocomplete";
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
  project?: Project;
  clients: ClientOption[];
  users: SelectOption[];
  defaultClientId?: string;
  /** Pré-remplissage du chantier (ex. : adresse du client). */
  defaultAddress?: string;
  defaultCity?: string;
}

const selectCls = "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm";

export function ProjectForm({ project, clients, users, defaultClientId, defaultAddress, defaultCity }: Props) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const initialClientId = project?.clientId ?? defaultClientId ?? "";
  const [clientSel, setClientSel] = useState(initialClientId);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const editing = !!project;
  const nouveauClient = clientSel === "__nouveau__";

  // Client existant sélectionné → son adresse pré-remplit le chantier.
  const selClient = clients.find((c) => c.id === clientSel);
  const addrDefaults =
    clientSel !== initialClientId
      ? { address: selClient?.address ?? "", city: selClient?.city ?? "" }
      : {
          address: project?.address ?? defaultAddress ?? "",
          city: project?.city ?? defaultCity ?? "",
          lat: project?.lat ?? null,
          lng: project?.lng ?? null,
        };

  function onSubmit(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const res = editing
        ? await updateProject(project!.id, formData)
        : await createProject(formData);
      if (res.ok) {
        toast.success(editing ? (res.message ? `Projet mis à jour. ${res.message}` : "Projet mis à jour") : "Projet créé");
        setOpen(false);
        router.refresh();
      } else {
        setError(res.error ?? "Erreur");
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {editing ? (
          <Button variant="outline" size="sm">
            <Pencil className="h-4 w-4" /> Modifier
          </Button>
        ) : (
          <Button>
            <Plus className="h-4 w-4" /> Nouveau projet
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editing ? "Modifier le projet" : "Nouveau projet"}</DialogTitle>
        </DialogHeader>
        <form action={onSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="name">Nom du projet *</Label>
            <Input id="name" name="name" defaultValue={project?.name ?? ""} required />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="clientId">Client *</Label>
              <ListeCherchable
                id="clientId"
                name="clientId"
                value={clientSel}
                required
                onChange={setClientSel}
                vide="— Sélectionner —"
                options={[
                  ...(!editing ? [{ valeur: "__nouveau__", libelle: "➕ Nouveau client…" }] : []),
                  ...clients.map((c) => ({ valeur: c.id, libelle: c.label, recherche: c.recherche })),
                ]}
              />
            </div>
            {nouveauClient && (
              <div className="space-y-3 rounded-md border border-dashed p-3 sm:col-span-2">
                <p className="text-sm font-medium">Nouveau client</p>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-2">
                    <Label htmlFor="newClientName">Nom *</Label>
                    <Input id="newClientName" name="newClientName" required />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="newClientPhone">Téléphone</Label>
                    <Input id="newClientPhone" name="newClientPhone" type="tel" />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="newClientEmail">Courriel</Label>
                    <Input id="newClientEmail" name="newClientEmail" type="email" />
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">
                  L&apos;adresse du chantier ci-dessous servira aussi d&apos;adresse au client.
                </p>
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="status">Statut</Label>
              <select
                id="status"
                name="status"
                defaultValue={project?.status ?? "PLANIFIE"}
                className={selectCls}
              >
                {Object.entries(projectStatusLabel).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="dateDebut">Date de début</Label>
              <Input
                id="dateDebut"
                name="dateDebut"
                type="date"
                defaultValue={toDateInputValue(project?.dateDebut)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="dateFin">Date de fin prévue</Label>
              <Input
                id="dateFin"
                name="dateFin"
                type="date"
                defaultValue={toDateInputValue(project?.dateFin)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="budget">Budget ($)</Label>
              <Input
                id="budget"
                name="budget"
                type="number"
                step="0.01"
                defaultValue={project?.budget ? Number(project.budget) : ""}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="responsableId">Responsable</Label>
              <select
                id="responsableId"
                name="responsableId"
                defaultValue={project?.responsableId ?? ""}
                className={selectCls}
              >
                <option value="">—</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <AddressAutocomplete
                key={clientSel}
                label="Adresse du chantier"
                showPostalCode={false}
                defaults={addrDefaults}
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="description">Description</Label>
              <Textarea id="description" name="description" defaultValue={project?.description ?? ""} />
            </div>
            <div className="space-y-2 rounded-md border p-3 sm:col-span-2">
              <label className="flex cursor-pointer items-start gap-2.5 text-sm">
                <input
                  type="checkbox"
                  name="notifClient"
                  defaultChecked={project?.notifClient ?? true}
                  className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]"
                />
                <span>
                  <span className="font-medium">Aviser le client par texto</span>
                  <span className="block text-xs text-muted-foreground">
                    La veille de chaque journée travaillée, le client reçoit un texto
                    avec l&apos;heure d&apos;arrivée de l&apos;équipe.
                  </span>
                </span>
              </label>
              <div className="flex items-center gap-2 pl-6">
                <Label htmlFor="heureArrivee" className="text-xs text-muted-foreground">
                  Heure d&apos;arrivée annoncée
                </Label>
                <Input
                  id="heureArrivee"
                  name="heureArrivee"
                  type="time"
                  defaultValue={project?.heureArrivee ?? "07:00"}
                  className="h-8 w-28"
                />
              </div>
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
