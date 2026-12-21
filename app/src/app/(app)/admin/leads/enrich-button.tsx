"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Sparkles, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { relancerEnrichissement } from "./actions";

export function EnrichButton({ restants }: { restants: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await relancerEnrichissement();
          if (r.ok) {
            toast.success("Enrichissement IA relancé");
            router.refresh();
          } else toast.error(r.error ?? "Erreur");
        })
      }
    >
      {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
      Enrichir ({restants})
    </Button>
  );
}
