"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from "@/components/ui/dialog";

interface Props {
  action: () => Promise<{ ok: boolean; error?: string; id?: string }>;
  undoAction?: (id: string) => Promise<{ ok: boolean; error?: string }>;
  redirectTo?: string;
  label?: string;
  description?: string;
  size?: "sm" | "default" | "icon";
}

export function ConfirmDeleteButton({
  action,
  undoAction,
  redirectTo,
  label = "Supprimer",
  description = "Cette action est irréversible.",
  size = "sm",
}: Props) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function onConfirm() {
    startTransition(async () => {
      const res = await action();
      if (res.ok) {
        setOpen(false);
        if (undoAction && res.id) {
          const deletedId = res.id;
          toast.success("Supprimé", {
            action: {
              label: "Annuler",
              onClick: async () => {
                const r = await undoAction(deletedId);
                if (r.ok) {
                  toast.success("Restauré");
                  router.refresh();
                }
              },
            },
            duration: 10000,
          });
        } else {
          toast.success("Supprimé");
        }
        if (redirectTo) router.push(redirectTo);
        else router.refresh();
      } else {
        toast.error(res.error ?? "Erreur");
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="destructive" size={size}>
          <Trash2 className="h-4 w-4" />
          {size !== "icon" && label}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Confirmer la suppression</DialogTitle>
          <DialogDescription>
            {undoAction ? "Vous aurez 10 secondes pour annuler." : description}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Annuler
          </Button>
          <Button variant="destructive" onClick={onConfirm} disabled={pending}>
            {pending ? "Suppression…" : "Supprimer"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
