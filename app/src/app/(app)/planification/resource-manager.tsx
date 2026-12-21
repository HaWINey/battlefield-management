"use client";

import { useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import type { ResourceType } from "@prisma/client";
import { createResource } from "@/lib/actions/schedule";
import { resourceTypeLabel } from "@/lib/labels";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

interface Props {
  resources: { id: string; nom: string; type: ResourceType }[];
}

export function ResourceManager({ resources }: Props) {
  const [pending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);
  const router = useRouter();

  function onSubmit(formData: FormData) {
    startTransition(async () => {
      const res = await createResource(formData);
      if (res.ok) {
        formRef.current?.reset();
        toast.success("Ressource ajoutée");
        router.refresh();
      } else {
        toast.error(res.error ?? "Erreur");
      }
    });
  }

  return (
    <div className="space-y-3">
      <form ref={formRef} action={onSubmit} className="flex flex-wrap gap-2">
        <Input name="nom" placeholder="Nom (ex: Excavatrice CAT)" className="min-w-[160px] flex-1" required />
        <select
          name="type"
          defaultValue="EQUIPE"
          className="h-10 rounded-md border border-input bg-background px-2 text-sm"
        >
          {Object.entries(resourceTypeLabel).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <Button type="submit" disabled={pending}>
          <Plus className="h-4 w-4" /> Ajouter
        </Button>
      </form>
      <div className="flex flex-wrap gap-2">
        {resources.map((r) => (
          <Badge key={r.id} variant="outline">
            {r.nom} · {resourceTypeLabel[r.type]}
          </Badge>
        ))}
        {resources.length === 0 && (
          <p className="text-sm text-muted-foreground">Aucune ressource.</p>
        )}
      </div>
    </div>
  );
}
