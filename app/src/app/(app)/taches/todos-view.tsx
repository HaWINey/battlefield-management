"use client";

import { useMemo, useState } from "react";
import { TodoList, type TodoItem } from "@/components/todos/todo-list";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface Props {
  todos: (TodoItem & { assignedToId: string | null })[];
  currentUserId: string;
}

const FILTERS = [
  { key: "actives", label: "Actives" },
  { key: "A_FAIRE", label: "À faire" },
  { key: "EN_COURS", label: "En cours" },
  { key: "FAIT", label: "Fait" },
  { key: "toutes", label: "Toutes" },
] as const;

export function TodosView({ todos, currentUserId }: Props) {
  const [filter, setFilter] = useState<string>("actives");
  const [mine, setMine] = useState(false);

  const filtered = useMemo(() => {
    return todos.filter((t) => {
      if (mine && t.assignedToId !== currentUserId && !t.assignes?.some((a) => a.id === currentUserId)) return false;
      if (filter === "actives") return t.statut !== "FAIT";
      if (filter === "toutes") return true;
      return t.statut === filter;
    });
  }, [todos, filter, mine, currentUserId]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map((f) => (
          <Button
            key={f.key}
            size="sm"
            variant={filter === f.key ? "default" : "outline"}
            onClick={() => setFilter(f.key)}
          >
            {f.label}
          </Button>
        ))}
        <Button
          size="sm"
          variant={mine ? "default" : "outline"}
          onClick={() => setMine((m) => !m)}
          className={cn("ml-auto")}
        >
          Mes tâches
        </Button>
      </div>
      <TodoList todos={filtered} />
    </div>
  );
}
