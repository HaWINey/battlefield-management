"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { testerAssemblage } from "./actions";

export function Tester({ code }: { code: string }) {
  const [r, setR] = useState<{ ok: boolean; texte: string } | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button size="sm" variant="outline" className="h-7" disabled={busy} onClick={async () => { setBusy(true); try { setR(await testerAssemblage(code)); } finally { setBusy(false); } }}>
        {busy && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}Tester
      </Button>
      {r && <span className={r.ok ? "text-xs text-success" : "text-xs text-destructive"}>{r.texte}</span>}
    </span>
  );
}
