"use client";

/**
 * SES photos envoyées sur ce chantier : vignettes, puis la photo en grand au clic (← → pour passer
 * d'une photo à l'autre, Échap ou un toucher en dehors pour fermer). Servies par /api/portail/envois/<id>,
 * qui ne rend que les photos envoyées par CE compte sur un chantier encore attitré.
 */
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";

export interface MaPhoto {
  id: string;
  nom: string;
  /** « 11 nov. 2026, 09 h 14 » — mise en forme côté serveur (heure de Québec). */
  quand: string;
}

export function MesPhotos({ photos }: { photos: MaPhoto[] }) {
  const [ouverte, setOuverte] = useState<number | null>(null);

  useEffect(() => {
    if (ouverte === null) return;
    const clavier = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOuverte(null);
      if (e.key === "ArrowRight") setOuverte((i) => (i !== null && i < photos.length - 1 ? i + 1 : i));
      if (e.key === "ArrowLeft") setOuverte((i) => (i !== null && i > 0 ? i - 1 : i));
    };
    window.addEventListener("keydown", clavier);
    return () => window.removeEventListener("keydown", clavier);
  }, [ouverte, photos.length]);

  if (photos.length === 0) return null;
  const p = ouverte !== null ? photos[ouverte] : null;
  return (
    <div className="mt-4">
      <p className="mb-2 text-xs font-medium text-muted-foreground">
        Vos photos envoyées ({photos.length}) — vous seul les voyez ici.
      </p>
      <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4" data-mes-photos>
        {photos.map((ph, i) => (
          <li key={ph.id}>
            <button
              type="button"
              onClick={() => setOuverte(i)}
              className="block aspect-square w-full overflow-hidden rounded-md bg-muted focus:outline-none focus:ring-2 focus:ring-primary"
              title={`${ph.nom} — ${ph.quand}`}
              data-ma-photo={ph.id}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/portail/envois/${ph.id}?vignette=1`} alt={ph.nom} loading="lazy" className="h-full w-full object-cover" />
            </button>
            <p className="mt-0.5 truncate text-[11px] text-muted-foreground">Envoyée le {ph.quand}</p>
          </li>
        ))}
      </ul>

      {p && ouverte !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90"
          onClick={() => setOuverte(null)}
          role="dialog"
          aria-modal="true"
          aria-label={p.nom}
          data-photo-en-grand={p.id}
        >
          <button type="button" className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20" onClick={() => setOuverte(null)} aria-label="Fermer">
            <X className="h-5 w-5" />
          </button>
          {ouverte > 0 && (
            <button type="button" className="absolute left-2 rounded-full bg-white/10 p-2 text-white hover:bg-white/20 sm:left-4" onClick={(e) => { e.stopPropagation(); setOuverte(ouverte - 1); }} aria-label="Photo précédente">
              <ChevronLeft className="h-6 w-6" />
            </button>
          )}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/portail/envois/${p.id}`} alt={p.nom} className="max-h-[88vh] max-w-[94vw] object-contain" onClick={(e) => e.stopPropagation()} />
          {ouverte < photos.length - 1 && (
            <button type="button" className="absolute right-2 rounded-full bg-white/10 p-2 text-white hover:bg-white/20 sm:right-4" onClick={(e) => { e.stopPropagation(); setOuverte(ouverte + 1); }} aria-label="Photo suivante">
              <ChevronRight className="h-6 w-6" />
            </button>
          )}
          <p className="absolute bottom-4 left-1/2 w-[90vw] -translate-x-1/2 truncate text-center text-xs text-white/80">
            {p.nom} — envoyée le {p.quand}{photos.length > 1 ? ` (${ouverte + 1}/${photos.length})` : ""}
          </p>
        </div>
      )}
    </div>
  );
}
