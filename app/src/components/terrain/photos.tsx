"use client";

/**
 * Lot 6 — photos prises au téléphone (appareil photo ou galerie) pour un rapport, une déficience ou un imprévu.
 * Lot 5 (L5-03) : chaque photo est RÉDUITE sur l'appareil dès le choix (2048 px, JPEG 0,8, sans métadonnées) : 10 photos
 * partent en quelques secondes. À l'enregistrement, `mettrePhotosEnFile` les garde dans le téléphone (file hors ligne)
 * APRÈS l'élément auquel elles se joignent : une photo prise en sous-sol n'est jamais perdue, elle part au retour du
 * réseau (components/terrain/envois-terrain.ts).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, CloudOff, Loader2, X } from "lucide-react";
import { reduirePhotoTerrain } from "@/lib/images/reduire-client";
import { mettreEnFileTerrain, useFileTerrain } from "@/components/hors-ligne/use-file-terrain";
import { phraseAttente } from "@/lib/hors-ligne/file";
import { cn } from "@/lib/utils";
import type { CiblePhoto, ChargePhoto, PhotoLocale } from "./envois-terrain";

/** Photo réduite pour l'envoi (l'original part si le navigateur ne sait pas la lire : le serveur la garde telle quelle). */
async function reduire(f: File): Promise<File> {
  try {
    const j = await reduirePhotoTerrain(f);
    const nom = `${(f.name || "photo").replace(/\.[^.]*$/, "") || "photo"}.jpg`;
    return new File([j], nom, { type: "image/jpeg", lastModified: f.lastModified || Date.now() });
  } catch {
    return f;
  }
}

/** Photo du formulaire → forme gardée dans le téléphone (brouillon, file) : un Blob simple, jamais un objet File. */
const versPhotoLocale = (f: File): PhotoLocale => ({ blob: f.slice(0, f.size, f.type || "image/jpeg"), nom: f.name || "photo.jpg", type: f.type || "image/jpeg" });
export const versPhotosLocales = (fichiers: File[]): PhotoLocale[] => fichiers.map(versPhotoLocale);
/** Photos relues du téléphone → fichiers du formulaire. */
export const depuisPhotosLocales = (p: unknown): File[] =>
  Array.isArray(p) ? p.filter((x): x is PhotoLocale => !!x && (x as PhotoLocale).blob instanceof Blob).map((x) => new File([x.blob], x.nom || "photo.jpg", { type: x.type || "image/jpeg" })) : [];

/**
 * Garde les photos dans la file du téléphone, jointes à `cible` (après elle). Rend celles qui n'ont PAS pu être gardées
 * (téléphone plein, stockage refusé) : le formulaire les garde pour un nouvel essai.
 */
export async function mettrePhotosEnFile(fichiers: File[], projectId: string, cible?: CiblePhoto): Promise<{ gardees: number; refusees: File[] }> {
  const refusees: File[] = [];
  let gardees = 0;
  for (const f of fichiers) {
    const charge: ChargePhoto = { ...versPhotoLocale(f), projectId, ...(cible ? { cible } : {}), prisLe: f.lastModified || Date.now() };
    const r = await mettreEnFileTerrain({ genre: "photo", charge }).catch(() => ({ resultat: "pleine" as const }));
    if (r.resultat === "pleine") refusees.push(f);
    else gardees += 1;
  }
  return { gardees, refusees };
}

/** Phrase pour l'employé après une mise en file : envoyé tout de suite si le réseau est là, sinon gardé. */
export function phraseGarde(quoi: string): string {
  const enLigne = typeof navigator === "undefined" || navigator.onLine;
  return enLigne ? `${quoi} : envoi en cours.` : `${quoi} : gardé dans le téléphone, sera envoyé au retour du réseau.`;
}

/**
 * Message clair, sous le formulaire, tant que des envois de ces genres attendent dans le téléphone (et, si
 * `siHorsLigne`, quand il n'y a pas de réseau). `onTousPartis` : appelé quand ils sont tous partis (rafraîchir la
 * page). `cache` : rien d'affiché (écran du bureau), seulement le rappel.
 */
export function MessageAttente({ genres, onTousPartis, grand = true, siHorsLigne = true, cache = false }: { genres: string[]; onTousPartis?: () => void; grand?: boolean; siHorsLigne?: boolean; cache?: boolean }) {
  const file = useFileTerrain();
  const parGenre = useMemo(() => Object.fromEntries(genres.map((g) => [g, file.parGenre[g] ?? 0]).filter(([, n]) => (n as number) > 0)) as Record<string, number>, [genres, file.parGenre]);
  const total = Object.values(parGenre).reduce((a, n) => a + n, 0);
  const avant = useRef(total);
  const rappel = useRef(onTousPartis);
  rappel.current = onTousPartis;
  useEffect(() => {
    if (avant.current > 0 && total === 0) rappel.current?.();
    avant.current = total;
  }, [total]);
  if (cache || (total === 0 && (file.enLigne || !siHorsLigne))) return null;
  return (
    <div role="status" className={cn("flex items-start gap-3 rounded-md border border-warning bg-warning-doux p-3 text-warning", grand ? "text-base" : "text-sm")}>
      <CloudOff className="mt-0.5 h-5 w-5 shrink-0" />
      <p>
        {total > 0
          ? `${phraseAttente(parGenre)} : gardé${total > 1 ? "s" : ""} dans le téléphone, ${file.enLigne ? "envoi en cours" : "sera envoyé au retour du réseau"}.`
          : "Pas de réseau : ce que tu enregistres est gardé dans le téléphone et sera envoyé au retour du réseau."}
      </p>
    </div>
  );
}

export function ChoixPhotos({ fichiers, onChange, multiple = true, grand = false, libelle = "Photos" }: { fichiers: File[]; onChange: (f: File[]) => void; multiple?: boolean; grand?: boolean; libelle?: string }) {
  const entree = useRef<HTMLInputElement>(null);
  const [prepare, setPrepare] = useState(0);
  const apercus = useMemo(() => fichiers.map((f) => ({ f, url: URL.createObjectURL(f) })), [fichiers]);
  useEffect(() => () => apercus.forEach((a) => URL.revokeObjectURL(a.url)), [apercus]);
  // Dernière liste connue : les photos choisies pendant une réduction s'ajoutent à la liste à jour.
  const courant = useRef(fichiers);
  courant.current = fichiers;
  return (
    <div className="space-y-2">
      <input
        ref={entree}
        type="file"
        accept="image/*"
        multiple={multiple}
        className="hidden"
        onChange={(e) => {
          const choisis = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (!choisis.length) return;
          setPrepare((n) => n + choisis.length);
          void Promise.all(choisis.map(reduire)).then((reduites) => {
            setPrepare((n) => Math.max(0, n - choisis.length));
            onChange(multiple ? [...courant.current, ...reduites] : reduites.slice(0, 1));
          });
        }}
      />
      <button
        type="button"
        onClick={() => entree.current?.click()}
        disabled={prepare > 0}
        className={cn("flex w-full items-center justify-center gap-2 rounded-md border border-dashed font-medium hover:bg-muted disabled:opacity-60", grand ? "min-h-14 text-base" : "min-h-10 text-sm")}
      >
        {prepare > 0 ? <Loader2 className={cn("animate-spin", grand ? "h-5 w-5" : "h-4 w-4")} /> : <Camera className={grand ? "h-5 w-5" : "h-4 w-4"} />}
        {prepare > 0 ? "Préparation des photos…" : `${libelle}${fichiers.length ? ` (${fichiers.length})` : ""}`}
      </button>
      {apercus.length > 0 && (
        <ul className="flex flex-wrap gap-3">
          {apercus.map((a, i) => (
            <li key={a.url} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={a.url} alt={a.f.name} className={cn("rounded-md object-cover", grand ? "h-20 w-20" : "h-14 w-14")} />
              <button type="button" aria-label="Retirer la photo" onClick={() => onChange(fichiers.filter((_, j) => j !== i))} className={cn("absolute -right-2 -top-2 flex items-center justify-center rounded-full bg-background shadow ring-1 ring-border", grand ? "h-10 w-10" : "h-7 w-7")}>
                <X className={grand ? "h-5 w-5" : "h-4 w-4"} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
