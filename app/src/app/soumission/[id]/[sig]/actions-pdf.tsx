"use client";

import { useRef, useState } from "react";
import { Download, Loader2, Printer } from "lucide-react";

/**
 * Télécharger ou imprimer la soumission, en un geste. Imprimer : le PDF est chargé dans un cadre caché puis la fenêtre
 * d'impression s'ouvre ; sur téléphone ou tablette (ou si le navigateur refuse), le PDF s'ouvre dans un nouvel onglet,
 * d'où il s'imprime ou se partage.
 */
export function ActionsPdf({ pdfUrl, telechargerUrl, numero }: { pdfUrl: string; telechargerUrl: string; numero: string }) {
  const cadre = useRef<HTMLIFrameElement | null>(null);
  const [charge, setCharge] = useState(false);

  function ouvrir() {
    window.open(pdfUrl, "_blank", "noopener");
  }

  function imprimer() {
    const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
    if (mobile) { ouvrir(); return; }
    setCharge(true);
    cadre.current?.remove();
    const f = document.createElement("iframe");
    f.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
    f.setAttribute("aria-hidden", "true");
    f.title = `Impression de la soumission ${numero}`;
    const secours = window.setTimeout(() => { setCharge(false); ouvrir(); }, 15_000);
    f.onload = () => {
      window.clearTimeout(secours);
      setCharge(false);
      try {
        f.contentWindow!.focus();
        f.contentWindow!.print();
      } catch {
        ouvrir();
      }
    };
    f.src = pdfUrl;
    document.body.appendChild(f);
    cadre.current = f;
  }

  const bouton = "inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-md border border-primary/40 bg-background px-4 text-sm font-semibold text-primary transition-colors hover:bg-primary/5 sm:flex-none";
  return (
    <div className="flex flex-wrap items-center justify-center gap-3" data-actions-pdf>
      <a href={telechargerUrl} download className={bouton}>
        <Download className="h-4 w-4" /> Télécharger le PDF
      </a>
      <button type="button" onClick={imprimer} disabled={charge} className={`${bouton} disabled:opacity-60`}>
        {charge ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />} Imprimer
      </button>
    </div>
  );
}
