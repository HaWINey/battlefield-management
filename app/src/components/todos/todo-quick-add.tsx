"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { createTodo } from "@/app/(app)/taches/actions";
import { todoPriorityLabel } from "@/lib/labels";
import type { SelectOption } from "@/lib/queries";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ChoixPersonnes } from "./choix-personnes";

interface Props {
  context?: { clientId?: string; leadId?: string; projectId?: string };
  /** Personnes à qui assigner, soi compris (absent = la tâche est pour soi). */
  users?: SelectOption[];
  /** Utilisateur connecté : affiché « Moi », coché par défaut. */
  moiId?: string;
}

const selectCls = "h-10 w-full rounded-md border border-input bg-background px-2 text-sm";

/**
 * Ajout d'une tâche : nom, description, DATE LIMITE (échéance), priorité, et à qui l'assigner.
 * Enregistrée tout de suite ; le formulaire se vide pour la suivante.
 */
export function TodoQuickAdd({ context, users, moiId }: Props) {
  const [pending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const [cle, setCle] = useState(0);

  function onSubmit(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const res = await createTodo(formData);
      if (res.ok) {
        formRef.current?.reset();
        const ids = formData.getAll("assignedToId").map(String);
        const noms = ids.map((id) => (id === moiId ? "vous" : users?.find((u) => u.id === id)?.label)).filter(Boolean);
        toast.success(ids.length > 1 || (ids.length === 1 && ids[0] !== moiId) ? `Tâche ajoutée — assignée à ${noms.join(", ")}` : "Tâche ajoutée");
        setCle((k) => k + 1); // remet le choix des personnes à « Moi »
        router.refresh();
      } else {
        setError(res.error ?? "Erreur");
      }
    });
  }

  return (
    <form ref={formRef} action={onSubmit} className="space-y-2 rounded-md border p-3">
      {context?.clientId && <input type="hidden" name="clientId" value={context.clientId} />}
      {context?.leadId && <input type="hidden" name="leadId" value={context.leadId} />}
      {context?.projectId && <input type="hidden" name="projectId" value={context.projectId} />}
      <Input name="titre" placeholder="Nom de la tâche" aria-label="Nom de la tâche" required maxLength={200} />
      <Textarea name="description" placeholder="Description (facultatif)" aria-label="Description" rows={2} maxLength={2000} />
      {users && users.length > 0 && <ChoixPersonnes key={cle} users={users} moiId={moiId} />}
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
        <div className="space-y-1">
          <Label htmlFor="todo-echeance" className="text-xs text-muted-foreground">Date limite</Label>
          <Input id="todo-echeance" name="echeance" type="date" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="todo-priorite" className="text-xs text-muted-foreground">Priorité</Label>
          <select id="todo-priorite" name="priorite" defaultValue="NORMALE" className={selectCls}>
            {Object.entries(todoPriorityLabel).map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </select>
        </div>
        <Button type="submit" disabled={pending}>
          <Plus className="h-4 w-4" /> Ajouter
        </Button>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </form>
  );
}
