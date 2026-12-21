"use client";

import { useState, useTransition } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { syncAdsAction } from "./actions";

export function SyncButton({ disabled }: { disabled?: boolean }) {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);

  return (
    <div className="flex items-center gap-2">
      {message && (
        <span className={isError ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
          {message}
        </span>
      )}
      <Button
        size="sm"
        variant="outline"
        disabled={disabled || pending}
        onClick={() =>
          startTransition(async () => {
            const res = await syncAdsAction();
            setIsError(!res.ok);
            setMessage(res.ok ? res.message ?? "Synchronisé" : res.error ?? "Erreur");
          })
        }
      >
        {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
        Synchroniser
      </Button>
    </div>
  );
}
