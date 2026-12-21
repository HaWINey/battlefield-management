"use client";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T7.3) — <QrVendeur slug> : QR de la carte d'affaires /v/<slug>, pour la fiche
 * du vendeur (chantier F) et l'impression des cartes et accroche-portes. Image servie par
 * GET /api/pap/motivation/qr/<slug> (PNG ; `porteId` → lien signé qui rattachera le lead à la porte).
 */
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface QrVendeurProps {
  slug: string;
  /** Porte de l'accroche-porte (facultatif) : le QR porte alors le paramètre signé ?p=. */
  porteId?: string | null;
  /** Taille affichée en px (défaut 192 ; l'image téléchargée fait 1024 px). */
  taille?: number;
  className?: string;
  /** Montre le lien public et les boutons Télécharger / Ouvrir (défaut vrai). */
  actions?: boolean;
}

export function QrVendeur({ slug, porteId = null, taille = 192, className, actions = true }: QrVendeurProps) {
  const base = `/api/pap/motivation/qr/${encodeURIComponent(slug)}`;
  const q = (extra: Record<string, string>) => `?${new URLSearchParams({ ...(porteId ? { porte: porteId } : {}), ...extra }).toString()}`;
  const page = `/v/${encodeURIComponent(slug)}`;
  return (
    <div className={cn("inline-flex flex-col items-center gap-2", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- image générée par l'API (PNG) */}
      <img src={`${base}${q({ taille: String(Math.max(256, taille * 2)) })}`} alt={`QR de la carte ${slug}`} width={taille} height={taille} className="rounded-md border bg-white p-1" />
      {actions && (
        <>
          <a href={page} target="_blank" rel="noreferrer" className="max-w-full truncate text-xs text-muted-foreground underline">{page}</a>
          <div className="flex gap-2">
            <Button asChild size="sm" variant="outline"><a href={`${base}${q({ taille: "1024" })}`} download={`qr-${slug}.png`}>Télécharger (PNG)</a></Button>
            <Button asChild size="sm" variant="outline"><a href={`${base}${q({ taille: "1024", format: "svg" })}`} download={`qr-${slug}.svg`}>SVG</a></Button>
          </div>
        </>
      )}
    </div>
  );
}
