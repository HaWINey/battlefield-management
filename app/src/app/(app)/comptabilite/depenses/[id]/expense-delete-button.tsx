"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { deleteExpense } from "../../actions";
import { confirmer } from "@/components/ui/confirmation";

export function ExpenseDeleteButton({ expenseId }: { expenseId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    if (!(await confirmer("Supprimer cette dépense? Son écriture comptabilisée sera contrepassée automatiquement."))) return;
    start(async () => {
      setError(null);
      const r = await deleteExpense(expenseId);
      if (r.ok) router.push("/comptabilite/depenses");
      else setError(r.error ?? "Erreur");
    });
  }

  return (
    <div className="flex items-center gap-2">
      {error && <span className="text-sm text-destructive">{error}</span>}
      <Button variant="outline" size="sm" className="text-destructive hover:text-destructive" onClick={remove} disabled={pending}>
        <Trash2 className="h-4 w-4" />
        {pending ? "Suppression…" : "Supprimer"}
      </Button>
    </div>
  );
}
