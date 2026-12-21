"use client";

import { useRef, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Bell, Plus, Trash2 } from "lucide-react";
import { createReminder, deleteReminder } from "@/app/(app)/taches/actions";
import { formatDate, cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export interface ReminderItem {
  id: string;
  rappelAt: string;
  message: string | null;
  contextLabel: string | null;
  contextHref: string | null;
}

interface Props {
  reminders: ReminderItem[];
  /** Contexte optionnel pour pré-lier le rappel créé. */
  context?: { projectId?: string; leadId?: string; todoId?: string; quoteId?: string };
  allowCreate?: boolean;
}

export function RemindersPanel({ reminders, context, allowCreate = true }: Props) {
  const [pending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);
  const router = useRouter();

  function onCreate(formData: FormData) {
    startTransition(async () => {
      const res = await createReminder(formData);
      if (res.ok) {
        formRef.current?.reset();
        toast.success("Rappel créé");
        router.refresh();
      } else {
        toast.error(res.error ?? "Erreur");
      }
    });
  }

  function remove(id: string) {
    startTransition(async () => {
      await deleteReminder(id);
      router.refresh();
    });
  }

  function isDue(d: string) {
    return new Date(d) <= new Date();
  }

  return (
    <div className="space-y-3">
      {allowCreate && (
        <form ref={formRef} action={onCreate} className="flex flex-wrap gap-2">
          {context?.projectId && <input type="hidden" name="projectId" value={context.projectId} />}
          {context?.leadId && <input type="hidden" name="leadId" value={context.leadId} />}
          {context?.todoId && <input type="hidden" name="todoId" value={context.todoId} />}
          {context?.quoteId && <input type="hidden" name="quoteId" value={context.quoteId} />}
          <Input name="rappelAt" type="datetime-local" className="w-auto" required />
          <Input name="message" placeholder="Message du rappel…" className="min-w-[160px] flex-1" />
          <Button type="submit" disabled={pending}>
            <Plus className="h-4 w-4" /> Rappel
          </Button>
        </form>
      )}

      {reminders.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted-foreground">Aucun rappel.</p>
      ) : (
        <ul className="divide-y">
          {reminders.map((r) => (
            <li key={r.id} className="flex items-center gap-3 py-2">
              <Bell
                className={cn(
                  "h-4 w-4 shrink-0",
                  isDue(r.rappelAt) ? "text-destructive" : "text-muted-foreground",
                )}
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm">{r.message ?? "Rappel"}</p>
                <p className="text-xs text-muted-foreground">
                  {formatDate(r.rappelAt)}
                  {r.contextLabel && r.contextHref && (
                    <>
                      {" · "}
                      <Link href={r.contextHref} className="hover:underline">
                        {r.contextLabel}
                      </Link>
                    </>
                  )}
                </p>
              </div>
              <Button variant="ghost" size="icon" onClick={() => remove(r.id)}>
                <Trash2 className="h-4 w-4 text-destructive" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
