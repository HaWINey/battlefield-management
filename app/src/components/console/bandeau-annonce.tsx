"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";

/** Annonce de la plateforme (module 13 §3.6) ; fermée par l'utilisateur = cachée sur cet appareil. */
export function BandeauAnnonce({ id, message, niveau }: { id: string; message: string; niveau: "INFO" | "ATTENTION" }) {
  const cle = `bf_annonce_fermee:${id}`;
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    try {
      setVisible(localStorage.getItem(cle) !== "1");
    } catch {
      setVisible(true);
    }
  }, [cle]);
  if (!visible) return null;
  return (
    <div
      role="status"
      data-annonce={id}
      className={
        niveau === "ATTENTION"
          ? "flex items-start justify-between gap-3 border-b border-warning-bord bg-warning-doux px-4 py-2 text-sm text-warning"
          : "flex items-start justify-between gap-3 border-b bg-muted px-4 py-2 text-sm"
      }
    >
      <span className="whitespace-pre-line">{message}</span>
      <button
        type="button"
        aria-label="Fermer l'annonce"
        className="shrink-0 rounded p-0.5 opacity-70 hover:opacity-100"
        onClick={() => {
          try {
            localStorage.setItem(cle, "1");
          } catch {
            /* stockage indisponible : fermée pour cette page seulement */
          }
          setVisible(false);
        }}
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
