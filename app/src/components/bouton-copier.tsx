"use client";

import { Copy } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { montrerACopier } from "@/components/ui/confirmation";

/** Petite icône « copier » à côté d'un courriel ou d'un numéro. */
export function BoutonCopier({ texte, quoi, className }: { texte: string; quoi: string; className?: string }) {
  async function copier(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(texte);
      toast.success(`${quoi} copié`);
    } catch {
      await montrerACopier(`Copier le ${quoi.toLowerCase()}`, texte);
    }
  }
  return (
    <button
      type="button"
      onClick={copier}
      title={`Copier le ${quoi.toLowerCase()}`}
      aria-label={`Copier le ${quoi.toLowerCase()}`}
      className={cn("ml-1 inline-flex align-middle text-muted-foreground hover:text-foreground", className)}
    >
      <Copy className="h-3.5 w-3.5" />
    </button>
  );
}
