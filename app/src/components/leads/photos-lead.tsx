"use client";

// Photos d'un lead dans sa fiche : vignettes (carte « Photos » et fil des textos) + agrandissement plein écran.
// ← / → = photo voisine, Échap = fermer. Lecture seule ; les fichiers eux-mêmes se gèrent dans Fichiers.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Download, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PhotoLead } from "@/lib/leads/photos-fiche";
import { NotePhoto } from "@/components/note-photo";

export function PhotosLead({ photos, montrer, variante = "grille" }: {
  /** Toutes les photos du lead (ordre de navigation de l'agrandissement). */
  photos: PhotoLead[];
  /** Photos à montrer en vignettes (défaut : toutes). */
  montrer?: string[];
  variante?: "grille" | "bulle";
}) {
  const [ouverte, setOuverte] = useState<number | null>(null);
  const vignettes = montrer ? photos.filter((p) => montrer.includes(p.id)) : photos;

  useEffect(() => {
    if (ouverte === null) return;
    const touche = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOuverte(null);
      if (e.key === "ArrowLeft") setOuverte((i) => (i !== null && i > 0 ? i - 1 : i));
      if (e.key === "ArrowRight") setOuverte((i) => (i !== null && i < photos.length - 1 ? i + 1 : i));
    };
    const avant = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", touche);
    return () => {
      document.body.style.overflow = avant;
      window.removeEventListener("keydown", touche);
    };
  }, [ouverte, photos.length]);

  if (vignettes.length === 0) return null;
  const p = ouverte !== null ? photos[ouverte] : null;

  return (
    <>
      <div className={cn(variante === "grille" ? "grid grid-cols-3 gap-2" : "mt-1 flex flex-wrap gap-1.5")}>
        {vignettes.map((v) => (
          <button
            key={v.id}
            type="button"
            onClick={() => setOuverte(photos.findIndex((x) => x.id === v.id))}
            className={cn(
              "relative overflow-hidden rounded-md border bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              variante === "grille" ? "aspect-square" : "h-28 w-28",
            )}
            title={v.nom}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/api/files/${v.id}?w=480`} alt={v.nom} loading="lazy" className="h-full w-full object-cover" />
            {v.note && <span className="absolute inset-x-0 bottom-0 truncate bg-black/65 px-1.5 py-0.5 text-left text-xs text-white" title={v.note}>📝 {v.note}</span>}
          </button>
        ))}
      </div>
      {p && ouverte !== null &&
        createPortal(
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/90" role="dialog" aria-modal="true" aria-label={p.nom} onClick={() => setOuverte(null)}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/api/files/${p.id}`} alt={p.nom} className="max-h-[90vh] max-w-[94vw] object-contain" onClick={(e) => e.stopPropagation()} />
            <div className="absolute right-3 top-3 flex gap-2" onClick={(e) => e.stopPropagation()}>
              <a href={`/api/files/${p.id}?download=1`} className="rounded-full bg-white/15 p-2 text-white hover:bg-white/25" aria-label="Télécharger">
                <Download className="h-5 w-5" />
              </a>
              <button type="button" autoFocus onClick={() => setOuverte(null)} className="rounded-full bg-white/15 p-2 text-white hover:bg-white/25" aria-label="Fermer">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 flex-col items-center gap-1.5">
              <NotePhoto id={p.id} note={p.note} />
              <p className="text-center text-xs text-white/80">
                {ouverte + 1} / {photos.length} · {p.nom}
              </p>
            </div>
            {ouverte > 0 && (
              <button type="button" onClick={(e) => { e.stopPropagation(); setOuverte(ouverte - 1); }} className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-white/15 p-2 text-white hover:bg-white/25" aria-label="Photo précédente">
                <ChevronLeft className="h-6 w-6" />
              </button>
            )}
            {ouverte < photos.length - 1 && (
              <button type="button" onClick={(e) => { e.stopPropagation(); setOuverte(ouverte + 1); }} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-white/15 p-2 text-white hover:bg-white/25" aria-label="Photo suivante">
                <ChevronRight className="h-6 w-6" />
              </button>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
