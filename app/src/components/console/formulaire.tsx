"use client";

import { useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { confirmer as demanderConfirmation } from "@/components/ui/confirmation";

/**
 * Formulaire générique de la console de la plateforme (module 13) : appelle une action serveur gardée
 * (roles: "plateforme"), affiche l'erreur ou le succès, rafraîchit la page.
 */
export function FormulaireConsole({
  action,
  children,
  bouton,
  succes = "Enregistré",
  variante = "default",
  className,
  confirmer,
  vider = false,
}: {
  action: (fd: FormData) => Promise<{ ok: boolean; error?: string }>;
  children?: React.ReactNode;
  bouton: string;
  succes?: string;
  variante?: "default" | "destructive" | "outline" | "secondary";
  className?: string;
  confirmer?: string;
  vider?: boolean;
}) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const ref = useRef<HTMLFormElement>(null);
  return (
    <form
      ref={ref}
      className={className ?? "space-y-3"}
      action={async (fd) => {
        if (confirmer && !(await demanderConfirmation(confirmer))) return;
        start(async () => {
          const r = await action(fd);
          if (r?.ok) {
            toast.success(succes);
            if (vider) ref.current?.reset();
            router.refresh();
          } else toast.error(r?.error ?? "Erreur");
        });
      }}
    >
      {children}
      <Button type="submit" size="sm" variant={variante} disabled={pending}>
        {bouton}
      </Button>
    </form>
  );
}
