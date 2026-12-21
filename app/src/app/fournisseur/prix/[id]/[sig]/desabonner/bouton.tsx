"use client";

import { useState, useTransition } from "react";
import { desabonnerFournisseur } from "@/app/fournisseur/actions";

export function BoutonDesabonner({ id, sig, couleur = "#b23a58" }: { id: string; sig: string; couleur?: string }) {
  const [fait, setFait] = useState(false);
  const [busy, start] = useTransition();
  if (fait) return <p className="text-sm">C&apos;est fait. Désolé du dérangement.</p>;
  return (
    <button type="button" disabled={busy} className="h-10 rounded-full px-6 text-sm font-semibold text-white" style={{ background: couleur }}
      onClick={() => start(async () => { const r = await desabonnerFournisseur(id, sig); if (r.ok) setFait(true); })}>
      Confirmer le désabonnement
    </button>
  );
}
