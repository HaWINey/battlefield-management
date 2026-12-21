"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronLeft, ChevronRight, Download, ExternalLink, FileQuestion, Loader2, Share2, X, ZoomIn, ZoomOut } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ElementFichier, ElementSoumission } from "@/lib/fichiers/explorateur";
import { envoyerAPostiz } from "./postiz-actions";

/**
 * Visionneuse plein écran de Fichiers : photos (zoom), PDF, vidéos, audio, texte, Word et Excel
 * (aperçu converti par /api/fichiers/apercu/[id], affiché dans une iframe SANS script).
 * ← / → ou balayage = fichier précédent / suivant du dossier ; Échap = fermer.
 * Lecture seule : rien n'est modifié ici. Bureau (`postiz`) : bouton « Envoyer à Postiz » sur une photo ou
 * une vidéo → la copie apparaît dans la bibliothèque de médias de Postiz (Marketing → Publier).
 */

type Fichierish = ElementFichier | ElementSoumission;
const TEXTE_MAX = 2_000_000;

export function vueDe(f: Fichierish) {
  return f.genre === "soumission" ? "pdf" : f.apercu;
}

export function Visionneuse({ fichiers, index, onChanger, onFermer, postiz = false }: {
  fichiers: Fichierish[];
  postiz?: boolean;
  index: number;
  onChanger: (i: number) => void;
  onFermer: () => void;
}) {
  const f = fichiers[index];
  const vue = f ? vueDe(f) : null;
  const [zoom, setZoom] = useState(false);
  const [texte, setTexte] = useState<string | null>(null);
  const fermer = useRef<HTMLButtonElement>(null);
  const toucher = useRef<{ x: number; y: number } | null>(null);
  const precedent = index > 0 ? () => onChanger(index - 1) : undefined;
  const suivant = index < fichiers.length - 1 ? () => onChanger(index + 1) : undefined;

  useEffect(() => { fermer.current?.focus(); }, []);
  // Le document derrière ne défile plus tant que la visionneuse est ouverte.
  useEffect(() => {
    const avant = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = avant; };
  }, []);
  const [envoi, setEnvoi] = useState<{ id: string; etat: "envoi" | "ok" | "erreur"; message?: string } | null>(null);
  useEffect(() => { setZoom(false); }, [index]);
  async function versPostiz(id: string) {
    setEnvoi({ id, etat: "envoi" });
    const r = await envoyerAPostiz(id);
    setEnvoi(r.ok
      ? { id, etat: "ok", message: r.deja ? "Déjà dans Postiz" : "Ajouté aux médias de Postiz" }
      : { id, etat: "erreur", message: r.error ?? "Échec" });
  }

  useEffect(() => {
    setTexte(null);
    if (!f || f.genre !== "fichier" || vue !== "texte") return;
    if ((f.taille ?? 0) > TEXTE_MAX) { setTexte("Fichier trop long pour l'aperçu — téléchargez-le."); return; }
    let annule = false;
    fetch(f.url).then((r) => (r.ok ? r.text() : "Lecture impossible.")).then((t) => { if (!annule) setTexte(t); })
      .catch(() => { if (!annule) setTexte("Connexion perdue."); });
    return () => { annule = true; };
  }, [f, vue]);

  // Photos voisines préchargées : passer à la suivante est instantané.
  useEffect(() => {
    for (const v of [fichiers[index - 1], fichiers[index + 1]]) {
      if (v?.genre === "fichier" && v.apercu === "image") { const i = new Image(); i.src = srcImage(v, false); }
    }
  }, [fichiers, index]);

  useEffect(() => {
    const k = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); onFermer(); }
      else if (ev.key === "ArrowLeft" && precedent) { ev.preventDefault(); precedent(); }
      else if (ev.key === "ArrowRight" && suivant) { ev.preventDefault(); suivant(); }
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  });

  if (!f) return null;
  const telecharger = `${f.url}?download=1`;

  // Portail vers <body> : un parent animé (transform) ferait sinon de `fixed` une boîte réduite.
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`Visionneuse — ${f.nom}`} data-visionneuse
      className="fixed inset-0 z-[60] flex flex-col bg-zinc-950 text-white">
      <header className="flex items-center gap-2 px-3 py-2">
        <p className="min-w-0 flex-1 truncate text-sm font-medium" title={f.nom}>{f.nom}</p>
        {fichiers.length > 1 && <span className="shrink-0 text-xs tabular-nums text-white/60" data-compteur>{index + 1} / {fichiers.length}</span>}
        {vue === "image" && (
          <BoutonIcone label={zoom ? "Ajuster à l'écran" : "Taille réelle"} onClick={() => setZoom((z) => !z)}>
            {zoom ? <ZoomOut className="h-5 w-5" /> : <ZoomIn className="h-5 w-5" />}
          </BoutonIcone>
        )}
        {postiz && f.genre === "fichier" && (vue === "image" || vue === "video") && (() => {
          const e = envoi?.id === f.id ? envoi : null;
          return (
            <>
              {e?.message && <span className={cn("hidden text-xs sm:inline", e.etat === "erreur" ? "text-red-300" : "text-emerald-300")} data-postiz-etat>{e.message}</span>}
              <BoutonIcone label={e?.etat === "erreur" ? `Postiz : ${e.message}` : e?.etat === "ok" ? e.message ?? "Dans Postiz" : "Envoyer à Postiz (pour publier)"}
                onClick={() => { if (e?.etat !== "envoi") void versPostiz(f.id); }}>
                {e?.etat === "envoi" ? <Loader2 className="h-5 w-5 animate-spin" /> : e?.etat === "ok" ? <Check className="h-5 w-5 text-emerald-300" /> : <Share2 className="h-5 w-5" />}
              </BoutonIcone>
            </>
          );
        })()}
        <a href={f.url} target="_blank" rel="noreferrer" aria-label="Ouvrir dans un onglet" title="Ouvrir dans un onglet"
          className="hidden h-9 w-9 items-center justify-center rounded-full hover:bg-white/15 sm:inline-flex"><ExternalLink className="h-5 w-5" /></a>
        <a href={telecharger} aria-label="Télécharger" title="Télécharger"
          className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/15"><Download className="h-5 w-5" /></a>
        <button ref={fermer} type="button" onClick={onFermer} aria-label="Fermer (Échap)" title="Fermer (Échap)"
          className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"><X className="h-5 w-5" /></button>
      </header>

      <div className="relative min-h-0 flex-1"
        onTouchStart={(e) => { const t = e.touches[0]; toucher.current = e.touches.length === 1 && !zoom ? { x: t.clientX, y: t.clientY } : null; }}
        onTouchEnd={(e) => {
          const d = toucher.current; toucher.current = null;
          if (!d) return;
          const t = e.changedTouches[0];
          const dx = t.clientX - d.x, dy = t.clientY - d.y;
          if (Math.abs(dx) > 60 && Math.abs(dx) > 1.5 * Math.abs(dy)) { if (dx < 0) suivant?.(); else precedent?.(); }
        }}>
        <div className={cn("absolute inset-0", zoom ? "overflow-auto" : "flex items-center justify-center overflow-hidden")} data-contenu={vue ?? "aucun"}>
          {vue === "image" && f.genre === "fichier" && (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={f.id} src={srcImage(f, zoom)} alt={f.nom} onClick={() => setZoom((z) => !z)}
              className={cn("select-none", zoom ? "max-w-none cursor-zoom-out" : "max-h-full max-w-full cursor-zoom-in object-contain")} />
          )}
          {vue === "pdf" && <iframe key={f.url} src={f.url} title={f.nom} className="h-full w-full bg-white" />}
          {vue === "office" && (
            <iframe key={f.id} src={`/api/fichiers/apercu/${f.id}`} title={f.nom} sandbox="" className="h-full w-full bg-white" />
          )}
          {vue === "video" && <video key={f.url} src={f.url} controls autoPlay playsInline className="max-h-full max-w-full" />}
          {vue === "audio" && <audio key={f.url} src={f.url} controls autoPlay className="w-[min(32rem,90vw)]" />}
          {vue === "texte" && (
            <pre className="h-full w-full max-w-4xl overflow-auto whitespace-pre-wrap break-words bg-white p-4 font-mono text-sm text-zinc-900">{texte ?? "Chargement…"}</pre>
          )}
          {!vue && (
            <div className="flex flex-col items-center gap-3 p-6 text-center">
              <FileQuestion className="h-14 w-14 text-white/50" />
              <p className="text-sm text-white/80">Pas d&apos;aperçu pour ce type de fichier.</p>
              <a href={telecharger} className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-medium text-zinc-900">
                <Download className="h-4 w-4" /> Télécharger
              </a>
            </div>
          )}
        </div>
        {precedent && <Fleche cote="gauche" onClick={precedent} />}
        {suivant && <Fleche cote="droite" onClick={suivant} />}
      </div>
    </div>,
    document.body,
  );
}

/** Photo : version 1600 px (rapide, HEIC déjà converti) ; taille réelle au zoom. GIF : toujours l'original (animé). */
function srcImage(f: ElementFichier, zoom: boolean) {
  return zoom || /\.gif$/i.test(f.nom) ? f.url : `${f.url}?w=1600`;
}

function BoutonIcone({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label}
      className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/15">{children}</button>
  );
}

function Fleche({ cote, onClick }: { cote: "gauche" | "droite"; onClick: () => void }) {
  const I = cote === "gauche" ? ChevronLeft : ChevronRight;
  return (
    <button type="button" onClick={onClick} aria-label={cote === "gauche" ? "Fichier précédent (←)" : "Fichier suivant (→)"}
      data-fleche={cote}
      className={cn("absolute top-1/2 z-10 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 text-white hover:bg-black/75",
        cote === "gauche" ? "left-2" : "right-2")}>
      <I className="h-6 w-6" />
    </button>
  );
}
