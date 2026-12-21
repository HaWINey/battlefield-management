"use client";

/**
 * Bouton « Image réaliste » : calcule, pour la vue courante, une image par lancer de rayons (rendu/photo.ts) dans une
 * fenêtre avec l'aperçu qui s'affine, la progression, « Annuler », puis « Télécharger » (et `surImage` pour que
 * l'éditeur la joigne au dossier). Le module de calcul n'est chargé qu'au clic.
 */

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { SourcePhoto } from "@/lib/configurateur-3d/rendu/photo";
import s from "./configurateur.module.css";
import p from "./bouton-photo.module.css";

interface Props {
  /** Le moteur monté (Vue3dPoignee.moteur()). */
  moteur: () => SourcePhoto | null;
  /** Nom du fichier téléchargé, sans extension (défaut « image-realiste »). */
  nomFichier?: string;
  /** Rappel quand l'image est prête (ex. l'éditeur la joint au dossier). */
  surImage?: (blob: Blob) => void | Promise<void>;
  /** Libellé du bouton de rappel (défaut « Joindre au dossier »), montré seulement si `surImage`. */
  libelleJoindre?: string;
  /** Libellé une fois l'image jointe (défaut « Joint au dossier »). */
  libelleFait?: string;
  echantillons?: number;
  className?: string;
  libelle?: string;
  /** Pas de bouton à lui : la fenêtre seulement, lancée par `poignee.current.lancer()` (barre d'outils de la page client). */
  sansBouton?: boolean;
  poignee?: React.MutableRefObject<{ lancer: () => void; occupe: boolean } | null>;
}

/**
 * Afficher le bouton ? Ordinateur : oui (un échec est expliqué dans la fenêtre). Cellulaire : seulement si l'appareil
 * peut (WebGL 2 + textures flottantes, test rapide fait au montage, module chargé en différé).
 */
export function usePhotoAffichee(): boolean {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    const cell = !!window.matchMedia?.("(pointer: coarse)").matches && Math.min(window.innerWidth, window.innerHeight) < 700;
    if (!cell) { setOk(true); return; }
    let annule = false;
    import("@/lib/configurateur-3d/rendu/photo").then((m) => { if (!annule) setOk(m.photoPossible().ok); }, () => undefined);
    return () => { annule = true; };
  }, []);
  return ok;
}

type Etat =
  | { k: "ferme" }
  | { k: "calcul"; fait: number; total: number }
  | { k: "fini"; url: string; blob: Blob; ms: number }
  | { k: "erreur"; message: string };

export function BoutonPhoto({ moteur, nomFichier = "image-realiste", surImage, libelleJoindre = "Joindre au dossier", libelleFait = "Joint au dossier", echantillons, className, libelle = "Image réaliste", sansBouton, poignee }: Props) {
  const [etat, setEtat] = useState<Etat>({ k: "ferme" });
  const [joint, setJoint] = useState<"non" | "envoi" | "oui">("non");
  const ac = useRef<AbortController | null>(null);
  const zone = useRef<HTMLDivElement>(null);
  const ratio = useRef("16 / 10");

  // libère l'URL de l'image et arrête un calcul en cours quand on ferme / démonte
  useEffect(() => () => { ac.current?.abort(); }, []);
  useEffect(() => { if (etat.k === "fini") { const u = etat.url; return () => URL.revokeObjectURL(u); } }, [etat]);

  async function lancer() {
    const m = moteur();
    if (!m) return;
    const c = m.renderer.domElement;
    ratio.current = `${c.clientWidth || c.width} / ${c.clientHeight || c.height}`;
    ac.current?.abort();
    const controle = new AbortController();
    ac.current = controle;
    setJoint("non");
    setEtat({ k: "calcul", fait: 0, total: echantillons ?? 0 });
    const t0 = performance.now();
    try {
      const { imageRealiste } = await import("@/lib/configurateur-3d/rendu/photo");
      const blob = await imageRealiste(m, {
        signal: controle.signal,
        ...(echantillons ? { echantillons } : {}),
        progression: (fait, total, apercu) => {
          setEtat({ k: "calcul", fait, total });
          // aperçu progressif : le canvas de travail est posé tel quel dans la fenêtre
          if (apercu && zone.current && apercu.parentElement !== zone.current) { zone.current.replaceChildren(apercu); }
        },
      });
      if (controle.signal.aborted) return;
      setEtat({ k: "fini", blob, url: URL.createObjectURL(blob), ms: Math.round(performance.now() - t0) });
    } catch (e) {
      if ((e as Error).name === "AbortError") { setEtat({ k: "ferme" }); return; }
      setEtat({ k: "erreur", message: (e as Error).name === "PhotoIndisponible" ? (e as Error).message : "L'image réaliste n'a pas pu être calculée sur cet appareil." });
    }
  }

  function fermer() { ac.current?.abort(); ac.current = null; setEtat({ k: "ferme" }); }

  function telecharger() {
    if (etat.k !== "fini") return;
    const a = document.createElement("a");
    a.href = etat.url;
    a.download = `${nomFichier}.${etat.blob.type === "image/jpeg" ? "jpg" : "png"}`;
    a.click();
  }

  async function joindre() {
    if (etat.k !== "fini" || !surImage) return;
    setJoint("envoi");
    try { await surImage(etat.blob); setJoint("oui"); } catch { setJoint("non"); }
  }

  const pct = etat.k === "calcul" && etat.total > 0 ? Math.round((100 * etat.fait) / etat.total) : 0;
  const fenetre = etat.k === "ferme" ? null : (
    <div className={s.voile} role="dialog" aria-modal="true" aria-label={libelle} onClick={(e) => { if (e.target === e.currentTarget && etat.k !== "calcul") fermer(); }}>
      <div className={s.recap} style={{ maxWidth: 760 }}>
        <h3>{libelle}</h3>
        <div className={p.cadre} style={{ ["--ratio" as string]: ratio.current }}>
          {etat.k === "fini"
            // eslint-disable-next-line @next/next/no-img-element -- image calculée dans le navigateur (blob:)
            ? <img src={etat.url} alt="Image réaliste de la vue" />
            : <div ref={zone} style={{ position: "absolute", inset: 0 }} />}
          {etat.k === "calcul" && etat.fait === 0 && <div className={p.attente}>Préparation de la scène…</div>}
        </div>
        {etat.k === "calcul" && (
          <>
            <div className={p.barre} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><span style={{ width: `${pct}%` }} /></div>
            <div className={p.ligne}><span>Calcul de la lumière… l&apos;image s&apos;affine.</span><span>{pct} %</span></div>
          </>
        )}
        {etat.k === "fini" && <div className={p.ligne}><span>Image prête.</span><span>{(etat.ms / 1000).toFixed(1)} s</span></div>}
        {etat.k === "erreur" && <p className={p.erreur}>{etat.message}</p>}
        <div className={p.boutons}>
          {etat.k === "calcul" && <button type="button" onClick={fermer}>Annuler</button>}
          {etat.k === "fini" && surImage && (
            <button type="button" onClick={joindre} disabled={joint !== "non"}>{joint === "oui" ? libelleFait : joint === "envoi" ? "Envoi…" : libelleJoindre}</button>
          )}
          {etat.k === "fini" && <button type="button" className={p.primaire} onClick={telecharger}>Télécharger</button>}
          {etat.k !== "calcul" && <button type="button" onClick={fermer}>Fermer</button>}
        </div>
      </div>
    </div>
  );

  if (poignee) poignee.current = { lancer: () => { void lancer(); }, occupe: etat.k === "calcul" };
  if (sansBouton) return fenetre && typeof document !== "undefined" ? createPortal(fenetre, document.body) : null;
  return (
    <>
      <button type="button" className={`${s.outil} ${className ?? ""}`} onClick={lancer} disabled={etat.k === "calcul"} title="Calcule une image quasi photo de la vue actuelle (quelques secondes)">
        {libelle}
      </button>
      {fenetre && typeof document !== "undefined" ? createPortal(fenetre, document.body) : null}
    </>
  );
}
