"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Trash2, Pencil } from "lucide-react";
import type { TodoPriority, TodoStatus } from "@prisma/client";
import { todoPriorityLabel, todoPriorityVariant } from "@/lib/labels";
import { formatDateShort, cn } from "@/lib/utils";
import { setTodoStatus, deleteTodo, updateTodo } from "@/app/(app)/taches/actions";
import { avertirSansSuite } from "@/components/leads/sans-suite";
import { faireAvecAnnuler } from "@/components/ui/annuler";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { SelectOption } from "@/lib/queries";
import { ChoixPersonnes } from "./choix-personnes";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export interface TodoItem {
  id: string;
  titre: string;
  description: string | null;
  assignedToId: string | null;
  echeance: string | null;
  priorite: TodoPriority;
  statut: TodoStatus;
  assignedToName: string | null;
  /** Toutes les personnes assignées (le responsable principal d'abord). */
  assignes: { id: string; nom: string }[];
  contextLabel: string | null;
  contextHref: string | null;
}

/**
 * La date limite est un JOUR (enregistrée à minuit UTC). On compare donc des jours
 * « AAAA-MM-JJ », pas des instants : à Québec (UTC−4/−5), minuit UTC tombe la veille au
 * soir, et une tâche due demain s'affichait « Aujourd'hui » (et celle d'aujourd'hui « En retard »).
 */
function dueState(echeance: string | null, statut: TodoStatus): "overdue" | "today" | null {
  if (!echeance || statut === "FAIT") return null;
  const due = echeance.slice(0, 10);
  const n = new Date();
  const today = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
  if (due < today) return "overdue";
  if (due === today) return "today";
  return null;
}

const selectCls = "h-10 w-full rounded-md border border-input bg-background px-2 text-sm";

export function TodoList({
  todos,
  showContext = true,
  users,
  moiId,
}: {
  todos: TodoItem[];
  showContext?: boolean;
  moiId?: string;
  /** Collègues à qui réassigner dans la modification (absent = pas de changement d'assignation). */
  users?: SelectOption[];
}) {
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const [editing, setEditing] = useState<TodoItem | null>(null);

  function toggle(t: TodoItem) {
    const next: TodoStatus = t.statut === "FAIT" ? "A_FAIRE" : "FAIT";
    const avant = t.statut;
    // L11-13 : cocher / décocher se fait tout de suite, avec « Annuler » (remet le statut d'avant).
    startTransition(async () => {
      await faireAvecAnnuler({
        faire: () => setTodoStatus(t.id, next),
        defaire: () => setTodoStatus(t.id, avant),
        message: next === "FAIT" ? `« ${t.titre} » faite` : `« ${t.titre} » remise à faire`,
        apres: (r) => { avertirSansSuite(r, (href) => router.push(href)); router.refresh(); },
        surAnnule: () => router.refresh(),
      });
    });
  }

  function remove(id: string) {
    startTransition(async () => {
      const res = await deleteTodo(id);
      if (res.ok) {
        toast.success("Tâche supprimée");
        router.refresh();
      }
    });
  }

  function saveEdit(formData: FormData) {
    if (!editing) return;
    startTransition(async () => {
      const res = await updateTodo(editing.id, formData);
      if (res.ok) {
        toast.success("Tâche modifiée");
        setEditing(null);
        router.refresh();
      } else {
        toast.error(res.error ?? "Erreur");
      }
    });
  }

  return (
    <>
      {todos.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">Aucune tâche.</p>
      ) : (
        <ul className="divide-y">
          {todos.map((t) => {
            const due = dueState(t.echeance, t.statut);
            const done = t.statut === "FAIT";
            return (
              <li key={t.id} className="flex items-center gap-3 py-2">
                <Checkbox checked={done} onCheckedChange={() => toggle(t)} />
                <div className="min-w-0 flex-1">
                  <p className={cn("truncate text-sm font-medium", done && "text-muted-foreground line-through")}>
                    {t.titre}
                  </p>
                  {t.description && (
                    <p className={cn("line-clamp-2 whitespace-pre-line text-xs text-muted-foreground", done && "line-through")}>{t.description}</p>
                  )}
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    {t.echeance && (
                      <span
                        className={cn(
                          due === "overdue" && "font-semibold text-destructive",
                          due === "today" && "font-semibold text-warning",
                        )}
                      >
                        {due === "overdue" ? "En retard · " : due === "today" ? "Aujourd'hui · " : "Date limite · "}
                        {formatDateShort(t.echeance)}
                      </span>
                    )}
                        {t.assignes.length > 0 && <span>Assignée à {t.assignes.map((a) => a.nom).join(", ")}</span>}
                    {showContext && t.contextLabel && t.contextHref && (
                      <Link href={t.contextHref} className="hover:underline">
                        {t.contextLabel}
                      </Link>
                    )}
                  </div>
                </div>
                <Badge variant={todoPriorityVariant[t.priorite]}>{todoPriorityLabel[t.priorite]}</Badge>
                <Button variant="ghost" size="icon" onClick={() => setEditing(t)} title="Modifier">
                  <Pencil className="h-4 w-4 text-muted-foreground" />
                </Button>
                <Button variant="ghost" size="icon" onClick={() => remove(t.id)} title="Supprimer">
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      {/* Dialog de modification */}
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Modifier la tâche</DialogTitle>
          </DialogHeader>
          {editing && (
            <form action={saveEdit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="titre">Titre</Label>
                <Input id="titre" name="titre" defaultValue={editing.titre} required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="description">Description</Label>
                <Textarea id="description" name="description" rows={3} maxLength={2000} defaultValue={editing.description ?? ""} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="echeance">Date limite</Label>
                  <Input
                    id="echeance"
                    name="echeance"
                    type="date"
                    defaultValue={editing.echeance ? editing.echeance.slice(0, 10) : ""}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="priorite">Priorité</Label>
                  <select id="priorite" name="priorite" defaultValue={editing.priorite} className={selectCls}>
                    {Object.entries(todoPriorityLabel).map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {users && users.length > 0 && (
                <ChoixPersonnes users={users} moiId={moiId} initiaux={editing.assignes.map((a) => a.id)} libelle="Assignée à" />
              )}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setEditing(null)}>
                  Annuler
                </Button>
                <Button type="submit" disabled={pending}>
                  Enregistrer
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
