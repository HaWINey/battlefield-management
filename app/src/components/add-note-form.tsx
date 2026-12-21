"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Send } from "lucide-react";
import type { ActivityType } from "@prisma/client";
import { activityTypeLabel } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

interface Props {
  action: (formData: FormData) => Promise<{ ok: boolean; error?: string }>;
  /** Type choisi au départ (ex. APPEL sur la fiche client). */
  defaultType?: ActivityType;
}

// Appel en premier : c'est la note la plus fréquente (L'admin, 2026-11-20).
const TYPES: ActivityType[] = ["APPEL", "NOTE", "COURRIEL", "REUNION", "AUTRE"];

const placeholders: Partial<Record<ActivityType, string>> = {
  APPEL: "Résumé de l'appel : ce qui a été dit, la suite à donner…",
  NOTE: "Ajouter une note…",
  COURRIEL: "Résumé du courriel…",
  REUNION: "Résumé de la rencontre…",
};

export function AddNoteForm({ action, defaultType = "NOTE" }: Props) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [type, setType] = useState<ActivityType>(defaultType);
  const formRef = useRef<HTMLFormElement>(null);
  const router = useRouter();

  function onSubmit(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const res = await action(formData);
      if (res.ok) {
        formRef.current?.reset();
        toast.success(`${activityTypeLabel[type]} ajouté${type === "NOTE" ? "e" : ""}`);
        router.refresh();
      } else {
        setError(res.error ?? "Erreur");
      }
    });
  }

  return (
    <form ref={formRef} action={onSubmit} className="space-y-2">
      <input type="hidden" name="type" value={type} />
      <div className="flex flex-wrap gap-1.5">
        {TYPES.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setType(t)}
            className={cn(
              "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
              t === type ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted",
            )}
          >
            {activityTypeLabel[t]}
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <Textarea
          name="contenu"
          placeholder={placeholders[type] ?? "Ajouter une note…"}
          className="min-h-[60px] flex-1"
          required
          onKeyDown={(e) => {
            // Ctrl/Cmd + Entrée = enregistrer.
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              formRef.current?.requestSubmit();
            }
          }}
        />
        <Button type="submit" size="icon" disabled={pending} className="h-10 w-10 shrink-0" aria-label="Enregistrer">
          <Send className="h-4 w-4" />
        </Button>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </form>
  );
}
