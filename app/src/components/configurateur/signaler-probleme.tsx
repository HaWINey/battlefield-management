"use client";

/**
 * « Signaler un problème » (J2) sur la page de suivi du client : description + jusqu'à 3 photos (réduites sur
 * l'appareil), envoyés à la route publique du projet. L'endroit touché dans la 3D (s'il y en a un) arrive dans
 * `element` ; son libellé est recalculé sur le serveur. Aucun prix, aucune donnée interne.
 */

import { useState } from "react";
import { reduireEnJpeg } from "./galerie-client";
import { MAX_PHOTOS_SIGNALEMENT, MAX_TEXTE_SIGNALEMENT, type ElementTouche } from "@/lib/configurateur-3d/signalement";

const bouton = "inline-flex min-h-10 items-center rounded-full border bg-card px-3.5 text-sm font-medium hover:border-primary hover:text-primary disabled:opacity-50";
const principal = "inline-flex min-h-10 items-center rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50";

export function FormulaireSignalement({ url, element, libelle, onAnnuler, onRetoucher, telephone }: {
  /** Route publique : /api/public/suivi/<projet>/<jeton>/signalement */
  url: string;
  element: Omit<ElementTouche, "libelle"> | null;
  /** Libellé montré au client (calculé sur la page, recalculé sur le serveur). */
  libelle: string | null;
  onAnnuler: () => void;
  /** Toucher un autre endroit (seulement avec la 3D). */
  onRetoucher?: () => void;
  telephone?: string;
}) {
  const [texte, setTexte] = useState("");
  const [photos, setPhotos] = useState<Blob[]>([]);
  const [etat, setEtat] = useState<{ genre: "pret" | "envoi" | "fini" | "erreur"; message?: string }>({ genre: "pret" });

  async function ajouterPhotos(fichiers: FileList | null) {
    if (!fichiers) return;
    const reduites: Blob[] = [];
    for (const f of Array.from(fichiers).slice(0, MAX_PHOTOS_SIGNALEMENT - photos.length)) {
      try { reduites.push(await reduireEnJpeg(f)); } catch { setEtat({ genre: "erreur", message: "Une photo n'a pas pu être lue : essayez-en une autre." }); }
    }
    setPhotos((p) => [...p, ...reduites].slice(0, MAX_PHOTOS_SIGNALEMENT));
  }

  async function envoyer() {
    setEtat({ genre: "envoi" });
    const fd = new FormData();
    fd.set("texte", texte);
    if (element) fd.set("element", JSON.stringify(element));
    photos.forEach((b, i) => fd.set(`photo${i}`, b, `photo${i}.jpg`));
    try {
      const r = await fetch(url, { method: "POST", body: fd });
      const d = (await r.json().catch(() => ({}))) as { numero?: string; erreur?: string };
      if (!r.ok) return setEtat({ genre: "erreur", message: d.erreur ?? "Envoi impossible pour le moment." });
      setEtat({ genre: "fini", message: d.numero });
    } catch {
      setEtat({ genre: "erreur", message: "Pas de connexion : réessayez dans un instant." });
    }
  }

  if (etat.genre === "fini") {
    return (
      <div className="rounded-lg border bg-card p-4 text-sm" data-signalement-envoye>
        <p className="font-medium">Merci, c&apos;est noté{etat.message ? ` (demande ${etat.message})` : ""}.</p>
        <p className="mt-1 text-muted-foreground">Notre équipe vous rappelle rapidement pour voir avec vous la suite.{telephone ? ` Pour une urgence : ${telephone}.` : ""}</p>
        <button type="button" className={`${bouton} mt-3`} onClick={onAnnuler}>Fermer</button>
      </div>
    );
  }
  return (
    <div className="space-y-3 rounded-lg border bg-card p-4 text-sm" data-signalement-formulaire>
      <p className="font-medium">Signaler un problème</p>
      {libelle ? (
        <p>Endroit : <strong>{libelle}</strong>{onRetoucher && <> · <button type="button" className="text-primary underline" onClick={onRetoucher}>toucher un autre endroit</button></>}</p>
      ) : onRetoucher ? (
        <p className="text-muted-foreground">Aucun endroit touché. <button type="button" className="text-primary underline" onClick={onRetoucher}>Toucher l&apos;endroit dans la 3D</button></p>
      ) : null}
      <label className="block">
        <span className="mb-1 block text-muted-foreground">Que se passe-t-il ?</span>
        <textarea className="min-h-24 w-full rounded-md border bg-background p-2" maxLength={MAX_TEXTE_SIGNALEMENT} value={texte} onChange={(e) => setTexte(e.target.value)}
          placeholder="Ex. : ce tiroir frotte en fermant depuis une semaine." data-signalement-texte />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <label className={bouton}>
          Ajouter une photo
          <input type="file" accept="image/*" capture="environment" className="sr-only" disabled={photos.length >= MAX_PHOTOS_SIGNALEMENT} onChange={(e) => { void ajouterPhotos(e.target.files); e.target.value = ""; }} />
        </label>
        {photos.length > 0 && <span className="text-muted-foreground">{photos.length} photo{photos.length > 1 ? "s" : ""} jointe{photos.length > 1 ? "s" : ""} <button type="button" className="underline" onClick={() => setPhotos([])}>retirer</button></span>}
      </div>
      {etat.genre === "erreur" && <p className="text-destructive" role="alert">{etat.message}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={principal} disabled={texte.trim().length < 3 || etat.genre === "envoi"} onClick={envoyer} data-signalement-envoyer>{etat.genre === "envoi" ? "Envoi…" : "Envoyer à l'équipe"}</button>
        <button type="button" className={bouton} onClick={onAnnuler}>Annuler</button>
      </div>
      <p className="text-xs text-muted-foreground">Votre message va directement à notre équipe, avec l&apos;endroit touché et vos photos.</p>
    </div>
  );
}

/** Sans 3D signée : le même formulaire derrière un bouton. */
export function SignalementSimple({ url, telephone }: { url: string; telephone?: string }) {
  const [ouvert, setOuvert] = useState(false);
  return ouvert ? <FormulaireSignalement url={url} element={null} libelle={null} onAnnuler={() => setOuvert(false)} telephone={telephone} />
    : <button type="button" className={bouton} onClick={() => setOuvert(true)} data-signaler>Signaler un problème</button>;
}
