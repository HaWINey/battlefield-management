"use client";

/**
 * Bouton « Partager avec les sous-traitants » / « Retirer du partage » d'un document de la fiche du
 * projet, et pastille « Partagé ». Un clic, sans changer de page. Soumission ou facture : confirmation.
 */
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Share2, Undo2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { partagerAvecSousTraitants, retirerDuPartage } from "@/app/(app)/projets/partage-actions";
import { confirmer } from "@/components/ui/confirmation";

const A_CONFIRMER = new Set(["SOUMISSION", "FACTURE"]);

export function PastillePartage({ className }: { className?: string }) {
  return (
    <span
      className={cn("inline-flex items-center gap-1 rounded-full bg-success px-2 py-0.5 text-2xs font-semibold text-white shadow-sm", className)}
      data-pastille-partage
      title="Visible par les sous-traitants attitrés à ce projet"
    >
      <Share2 className="h-3 w-3" />
      Partagé
    </span>
  );
}

export function BoutonPartage({
  projectId,
  documentId,
  partage,
  categorie,
  compact,
}: {
  projectId: string;
  documentId: string;
  partage: boolean;
  categorie?: string | null;
  /** Icône seule (tuiles de photos). */
  compact?: boolean;
}) {
  const [enCours, startTransition] = useTransition();
  const router = useRouter();

  async function basculer(e: React.MouseEvent) {
    e.stopPropagation();
    e.preventDefault();
    if (!partage && categorie && A_CONFIRMER.has(categorie)) {
      const quoi = categorie === "FACTURE" ? "une facture" : "une soumission";
      if (!(await confirmer(`Ce document est ${quoi}. Le partager quand même avec les sous-traitants attitrés à ce projet ?`))) return;
    }
    startTransition(async () => {
      const r = partage
        ? await retirerDuPartage(projectId, documentId)
        : await partagerAvecSousTraitants(projectId, documentId, !!categorie && A_CONFIRMER.has(categorie));
      if (r.ok) {
        toast.success(partage ? "Retiré du partage" : "Partagé avec les sous-traitants");
        router.refresh();
      } else toast.error(r.error ?? "Erreur");
    });
  }

  const libelle = partage ? "Retirer du partage" : "Partager avec les sous-traitants";
  return (
    <button
      type="button"
      onClick={basculer}
      disabled={enCours}
      title={libelle}
      aria-label={libelle}
      data-bouton-partage={partage ? "retirer" : "partager"}
      data-document={documentId}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-md border text-xs font-medium transition disabled:opacity-50",
        compact ? "h-7 w-7 justify-center bg-background/90 shadow-sm" : "h-8 px-2.5",
        partage ? "border-success/40 text-success hover:bg-success-doux" : "hover:bg-muted",
      )}
    >
      {partage ? <Undo2 className="h-3.5 w-3.5" /> : <Share2 className="h-3.5 w-3.5" />}
      {!compact && (
        <>
          <span className="sm:hidden">{partage ? "Retirer" : "Partager"}</span>
          <span className="hidden sm:inline">{libelle}</span>
        </>
      )}
    </button>
  );
}
