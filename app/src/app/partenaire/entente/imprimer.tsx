"use client";

import { Printer } from "lucide-react";

/** Bouton « Imprimer / enregistrer en PDF » : imprime le contenu de l'iframe seulement. */
export function BoutonImprimer({ iframeId }: { iframeId: string }) {
  function imprimer() {
    const f = document.getElementById(iframeId) as HTMLIFrameElement | null;
    const w = f?.contentWindow;
    if (!w) return;
    w.focus();
    w.print();
  }
  return (
    <button
      type="button"
      onClick={imprimer}
      className="inline-flex h-11 items-center justify-center gap-2 rounded-md border bg-card px-4 text-sm font-semibold shadow-sm transition-colors hover:bg-muted"
    >
      <Printer className="h-4 w-4" /> Imprimer / enregistrer en PDF
    </button>
  );
}
