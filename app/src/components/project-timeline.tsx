"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  CalendarClock,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  FolderOpen,
  ImagePlus,
  MessageSquare,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { fichiersAvecChemins, type FichierAvecChemin } from "@/lib/upload-client";
import { useUploader } from "@/components/upload-manager";
import { updatePhotoDates } from "@/app/(app)/projets/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BoutonPartage, PastillePartage } from "@/components/partage-sous-traitants";
import { NotePhoto } from "@/components/note-photo";

export interface TimelineEvent {
  id: string;
  kind: "photo" | "document" | "note";
  /** ISO — sérialisé côté serveur */
  date: string;
  title: string;
  body?: string | null;
  userName?: string | null;
  /** Photo / document : dans le dossier attitré (visible par les sous-traitants attitrés). */
  partage?: boolean;
  categorie?: string | null;
  /** Photo : note de l'équipe (ce qu'il faut remarquer ou surveiller). */
  note?: string | null;
}

interface Props {
  projectId: string;
  events: TimelineEvent[];
  /** Permet la sélection de photos pour corriger leur date de prise de vue. */
  canEditDates?: boolean;
  /** Bouton « Partager avec les sous-traitants » sur chaque photo et document (bureau). */
  partageSt?: boolean;
}

function dayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function dayLabel(iso: string): string {
  const d = new Date(iso);
  const label = new Intl.DateTimeFormat("fr-CA", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(d);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function timeLabel(iso: string): string {
  return new Intl.DateTimeFormat("fr-CA", { hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}

/**
 * Chronologie du chantier : fil groupé par jour (photos, notes, documents)
 * + téléversement de photos ultra-simple (glisser-déposer, sélection, caméra mobile).
 */
export function ProjectTimeline({ projectId, events, canEditDates = false, partageSt = false }: Props) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const { enqueue } = useUploader();
  const [drag, setDrag] = useState(false);
  const [lightbox, setLightbox] = useState<number | null>(null);
  // Mode « corriger les dates » : sélection de photos puis choix d'un jour.
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [newDate, setNewDate] = useState("");
  const [saving, startSaving] = useTransition();

  // Toutes les photos dans l'ordre du fil (pour naviguer dans la visionneuse).
  const photos = useMemo(() => events.filter((e) => e.kind === "photo"), [events]);
  const photoIndex = useMemo(() => {
    const m = new Map<string, number>();
    photos.forEach((p, i) => m.set(p.id, i));
    return m;
  }, [photos]);

  const days = useMemo(() => {
    const map = new Map<string, TimelineEvent[]>();
    for (const e of events) {
      const k = dayKey(e.date);
      const arr = map.get(k) ?? [];
      arr.push(e);
      map.set(k, arr);
    }
    // Jours décroissants ; à l'intérieur d'un jour, plus récent en premier.
    return Array.from(map.entries())
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .map(([k, evts]) => ({
        key: k,
        label: dayLabel(evts[0].date),
        events: evts.sort((a, b) => (a.date < b.date ? 1 : -1)),
      }));
  }, [events]);

  function uploadFiles(files: FileList | File[] | FichierAvecChemin[] | null) {
    // File d'attente GLOBALE : l'envoi continue même si on quitte la page
    // (widget flottant de progression en bas à droite).
    enqueue(files, { projectId });
    if (fileRef.current) fileRef.current.value = "";
    if (folderRef.current) folderRef.current.value = "";
    if (cameraRef.current) cameraRef.current.value = "";
  }

  function toggleSelected(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function exitSelectMode() {
    setSelectMode(false);
    setSelected(new Set());
    setNewDate("");
  }

  function applyNewDate() {
    if (!newDate || selected.size === 0) return;
    const [y, m, d] = newDate.split("-").map(Number);
    // On garde l'heure de chaque photo, on ne change que le jour.
    const updates = photos
      .filter((p) => selected.has(p.id))
      .map((p) => {
        const dt = new Date(p.date);
        dt.setFullYear(y, m - 1, d);
        return { id: p.id, date: dt.toISOString() };
      });
    startSaving(async () => {
      const res = await updatePhotoDates(projectId, updates);
      if (res.ok) {
        toast.success(`Date de ${updates.length} photo(s) modifiée`);
        exitSelectMode();
        router.refresh();
      } else {
        toast.error(res.error ?? "Erreur lors de la modification");
      }
    });
  }

  // Navigation clavier dans la visionneuse.
  useEffect(() => {
    if (lightbox === null) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setLightbox(null);
      if (e.key === "ArrowLeft") setLightbox((i) => (i !== null && i > 0 ? i - 1 : i));
      if (e.key === "ArrowRight") setLightbox((i) => (i !== null && i < photos.length - 1 ? i + 1 : i));
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightbox, photos.length]);

  return (
    <div className="space-y-6">
      {/* Zone d'ajout — pensée pour le pouce sur mobile et le drag-drop au bureau */}
      <div
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={async (e) => {
          e.preventDefault();
          setDrag(false);
          // Dossiers glissés inclus (traversée récursive, arborescence recréée sur la fiche)
          uploadFiles(await fichiersAvecChemins(e.dataTransfer));
        }}
        className={cn(
          "flex flex-col items-center gap-3 rounded-lg border-2 border-dashed p-6 text-center transition sm:flex-row sm:justify-center",
          drag ? "border-primary bg-primary/5" : "border-muted-foreground/25",
        )}
      >
        <input
          ref={fileRef}
          type="file"
          multiple
          accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx"
          className="hidden"
          onChange={(e) => uploadFiles(e.target.files)}
        />
        <input
          ref={folderRef}
          type="file"
          multiple
          className="hidden"
          {...({ webkitdirectory: "" } as Record<string, string>)}
          onChange={(e) => uploadFiles(e.target.files)}
        />
        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => uploadFiles(e.target.files)}
        />
        <Button
          size="lg"
          onClick={() => cameraRef.current?.click()}
          className="w-full sm:w-auto"
        >
          <Camera className="h-5 w-5" />
          Prendre une photo
        </Button>
        <Button
          size="lg"
          variant="outline"
          onClick={() => fileRef.current?.click()}
          className="w-full sm:w-auto"
        >
          <ImagePlus className="h-5 w-5" />
          Ajouter photos / fichiers
        </Button>
        <Button
          size="lg"
          variant="outline"
          onClick={() => folderRef.current?.click()}
          className="w-full sm:w-auto"
        >
          <FolderOpen className="h-5 w-5" />
          Dossier au complet
        </Button>
        <p className="text-xs text-muted-foreground sm:ml-2">
          ou glissez photos / dossiers ici
        </p>
      </div>

      {/* Correction des dates de prise de vue (sélection multiple) */}
      {canEditDates && photos.length > 0 && !selectMode && (
        <div className="flex justify-end">
          <Button variant="outline" size="sm" onClick={() => setSelectMode(true)}>
            <CalendarClock className="h-4 w-4" />
            Modifier la date de photos
          </Button>
        </div>
      )}
      {selectMode && (
        <div className="sticky top-2 z-40 flex flex-col gap-3 rounded-lg border bg-card p-3 shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm font-medium">
            {selected.size === 0
              ? "Touchez les photos à déplacer"
              : `${selected.size} photo(s) sélectionnée(s)`}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={newDate}
              onChange={(e) => setNewDate(e.target.value)}
              className="h-9 rounded-md border bg-background px-3 text-sm"
              aria-label="Nouvelle date"
            />
            <Button
              size="sm"
              onClick={applyNewDate}
              disabled={saving || selected.size === 0 || !newDate}
            >
              {saving ? "Enregistrement…" : "Appliquer la date"}
            </Button>
            <Button size="sm" variant="ghost" onClick={exitSelectMode} disabled={saving}>
              Annuler
            </Button>
          </div>
        </div>
      )}

      {/* Fil chronologique */}
      {days.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Rien dans la chronologie pour l&apos;instant. Ajoutez une première photo du chantier!
          </CardContent>
        </Card>
      ) : (
        <ol className="relative space-y-8 border-l pl-6">
          {days.map((day) => {
            const dayPhotos = day.events.filter((e) => e.kind === "photo");
            const rest = day.events.filter((e) => e.kind !== "photo");
            return (
              <li key={day.key} className="relative">
                <span className="absolute -left-[31px] top-1 h-2.5 w-2.5 rounded-full bg-primary" />
                <div className="mb-3 flex items-center gap-3">
                  <h3 className="text-sm font-semibold">{day.label}</h3>
                  {selectMode && dayPhotos.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setSelected((prev) => {
                          const next = new Set(prev);
                          const allIn = dayPhotos.every((p) => next.has(p.id));
                          for (const p of dayPhotos) {
                            if (allIn) next.delete(p.id);
                            else next.add(p.id);
                          }
                          return next;
                        })
                      }
                      className="text-xs text-primary hover:underline"
                    >
                      {dayPhotos.every((p) => selected.has(p.id))
                        ? "Tout désélectionner"
                        : "Tout sélectionner"}
                    </button>
                  )}
                </div>

                {dayPhotos.length > 0 && (
                  <div className="mb-3 grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                    {dayPhotos.map((p) => {
                      const isSelected = selected.has(p.id);
                      return (
                        <div key={p.id} className="relative" data-photo-tuile={p.id}>
                        <button
                          type="button"
                          onClick={() =>
                            selectMode
                              ? toggleSelected(p.id)
                              : setLightbox(photoIndex.get(p.id) ?? 0)
                          }
                          className={cn(
                            "group relative aspect-square overflow-hidden rounded-md bg-muted focus:outline-none focus:ring-2 focus:ring-primary",
                            selectMode && isSelected && "ring-2 ring-primary",
                          )}
                          title={p.title}
                          aria-pressed={selectMode ? isSelected : undefined}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={`/api/files/${p.id}?w=480`}
                            alt={p.title}
                            loading="lazy"
                            className={cn(
                              "h-full w-full object-cover transition",
                              !selectMode && "group-hover:scale-105",
                              selectMode && isSelected && "opacity-80",
                            )}
                          />
                          {p.note && !selectMode && (
                            <span className="absolute inset-x-0 bottom-0 truncate bg-black/65 px-1.5 py-0.5 text-left text-xs text-white" title={p.note}>📝 {p.note}</span>
                          )}
                          {selectMode && (
                            <span
                              className={cn(
                                "absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-white shadow",
                                isSelected ? "bg-primary text-primary-foreground" : "bg-black/30",
                              )}
                            >
                              {isSelected && <Check className="h-3.5 w-3.5" />}
                            </span>
                          )}
                        </button>
                        {p.partage && <PastillePartage className="pointer-events-none absolute bottom-1.5 left-1.5" />}
                        {partageSt && !selectMode && (
                          <span className="absolute right-1.5 top-1.5">
                            <BoutonPartage projectId={projectId} documentId={p.id} partage={!!p.partage} categorie={p.categorie} compact />
                          </span>
                        )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {rest.length > 0 && (
                  <ul className="space-y-2">
                    {rest.map((e) => (
                      <li key={e.id} className="flex items-start gap-2.5 rounded-md border bg-card p-3 text-sm">
                        {e.kind === "note" ? (
                          <MessageSquare className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                        ) : (
                          <FileText className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                        )}
                        <div className="min-w-0 flex-1">
                          {e.kind === "document" ? (
                            <span className="flex flex-wrap items-center gap-2">
                              <a href={`/api/files/${e.id}`} target="_blank" rel="noreferrer" className="font-medium hover:underline">
                                {e.title}
                              </a>
                              {e.partage && <PastillePartage />}
                            </span>
                          ) : (
                            <p className="whitespace-pre-wrap">{e.body ?? e.title}</p>
                          )}
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {timeLabel(e.date)}
                            {e.userName ? ` · ${e.userName}` : ""}
                          </p>
                        </div>
                        {e.kind === "document" && partageSt && (
                          <BoutonPartage projectId={projectId} documentId={e.id} partage={!!e.partage} categorie={e.categorie} />
                        )}
                        {e.kind === "document" && (
                          <a href={`/api/files/${e.id}?download=1`}>
                            <Button variant="ghost" size="icon">
                              <Download className="h-4 w-4" />
                            </Button>
                          </a>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ol>
      )}

      {/* Visionneuse plein écran */}
      {lightbox !== null && photos[lightbox] && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90"
          onClick={() => setLightbox(null)}
          role="dialog"
          aria-modal="true"
        >
          <button
            type="button"
            className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20"
            onClick={() => setLightbox(null)}
            aria-label="Fermer"
          >
            <X className="h-5 w-5" />
          </button>
          {lightbox > 0 && (
            <button
              type="button"
              className="absolute left-2 rounded-full bg-white/10 p-2 text-white hover:bg-white/20 sm:left-4"
              onClick={(e) => { e.stopPropagation(); setLightbox(lightbox - 1); }}
              aria-label="Photo précédente"
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
          )}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`/api/files/${photos[lightbox].id}?w=1600`}
            alt={photos[lightbox].title}
            className="max-h-[90vh] max-w-[92vw] object-contain"
            onClick={(e) => e.stopPropagation()}
          />
          {lightbox < photos.length - 1 && (
            <button
              type="button"
              className="absolute right-2 rounded-full bg-white/10 p-2 text-white hover:bg-white/20 sm:right-4"
              onClick={(e) => { e.stopPropagation(); setLightbox(lightbox + 1); }}
              aria-label="Photo suivante"
            >
              <ChevronRight className="h-6 w-6" />
            </button>
          )}
          <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 flex-col items-center gap-1.5">
            <NotePhoto id={photos[lightbox].id} note={photos[lightbox].note} />
            <p className="text-xs text-white/80">
              {photos[lightbox].title} — {dayLabel(photos[lightbox].date)}
              {photos.length > 1 ? ` (${lightbox + 1}/${photos.length})` : ""}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
