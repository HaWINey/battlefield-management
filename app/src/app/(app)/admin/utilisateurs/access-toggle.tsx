"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { UserCheck, UserX } from "lucide-react";
import { toggleUserActive } from "./actions";
import { Button } from "@/components/ui/button";

export function AccessToggle({
  id,
  active,
  disabled,
}: {
  id: string;
  active: boolean;
  disabled?: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function onClick() {
    startTransition(async () => {
      const res = await toggleUserActive(id, !active);
      if (res.ok) {
        toast.success(active ? "Accès désactivé" : "Accès activé");
        router.refresh();
      } else {
        toast.error(res.error ?? "Erreur");
      }
    });
  }

  return (
    <Button
      variant={active ? "outline" : "default"}
      size="sm"
      onClick={onClick}
      disabled={pending || disabled}
    >
      {active ? <UserX className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />}
      {active ? "Désactiver" : "Activer"}
    </Button>
  );
}
