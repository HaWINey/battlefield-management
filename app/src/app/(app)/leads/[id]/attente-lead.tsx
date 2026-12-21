"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Hourglass } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { setAttenteLead } from "../actions";

type De = "CLIENT" | "FOURNISSEUR" | null;
const CHOIX: { de: De; lib: string; actif: string }[] = [
  { de: null, lib: "Rien", actif: "bg-muted text-foreground ring-2 ring-primary" },
  { de: "CLIENT", lib: "Client", actif: "bg-info text-white ring-2 ring-info" },
  { de: "FOURNISSEUR", lib: "Fournisseur", actif: "bg-warning text-white ring-2 ring-warning" },
];

const jours = (d: Date) => Math.max(0, Math.floor((Date.now() - d.getTime()) / 86_400_000));

/** « En attente de : Rien / Client / Fournisseur » + note, sur la fiche lead (L'admin, 2026-11-17). */
export function AttenteLead({ leadId, de, note, depuis }: { leadId: string; de: De; note: string | null; depuis: Date | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [texte, setTexte] = useState(note ?? "");

  function enregistrer(nouveau: De, n: string) {
    start(async () => {
      const r = await setAttenteLead(leadId, nouveau, n || null);
      if (!r.ok) toast.error(r.error ?? "Erreur");
      else router.refresh();
    });
  }

  return (
    <div>
      <p className="mb-2 flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
        <Hourglass className="h-3.5 w-3.5" /> En attente de
        {de && depuis && <span className="normal-case tracking-normal">· depuis {jours(depuis) === 0 ? "aujourd'hui" : `${jours(depuis)} j`}</span>}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {CHOIX.map((c) => (
          <button
            key={c.lib}
            type="button"
            disabled={pending}
            onClick={() => c.de !== de && enregistrer(c.de, c.de ? texte : "")}
            className={cn("rounded-full px-3 py-1 text-xs font-medium transition-all", c.de === de ? c.actif : "bg-muted/60 opacity-70 hover:opacity-100")}
          >
            {c.de ? `⏳ ${c.lib}` : c.lib}
          </button>
        ))}
      </div>
      {de && (
        <Input
          className="mt-2 h-8 text-xs"
          placeholder={de === "FOURNISSEUR" ? "Quoi ? ex. prix armoires Patrick Morin" : "Quoi ? ex. choix de la céramique"}
          value={texte}
          maxLength={300}
          disabled={pending}
          onChange={(e) => setTexte(e.target.value)}
          onBlur={() => texte.trim() !== (note ?? "") && enregistrer(de, texte.trim())}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        />
      )}
    </div>
  );
}
