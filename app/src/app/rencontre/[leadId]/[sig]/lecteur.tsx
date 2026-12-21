"use client";

import { useRef } from "react";

/**
 * Lecteur de la vidéo de préparation : 1re lecture de la page = une vue comptée ; la progression (25/50/75/100 %)
 * est envoyée au fur et à mesure. Toujours « au mieux » : un envoi raté ne gêne jamais la lecture.
 */
export function Lecteur({ src, poster, compteur }: { src: string; poster: string | null; compteur: string }) {
  const vue = useRef<string | null>(null);
  const demande = useRef(false);
  const palier = useRef(0);

  const envoyer = (corps: object) =>
    fetch(compteur, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps), keepalive: true })
      .then((r) => r.json())
      .catch(() => null);

  const auPlay = () => {
    if (demande.current) return;
    demande.current = true;
    envoyer({}).then((r: { vue?: string } | null) => {
      if (r?.vue) vue.current = r.vue;
    });
  };

  const auTemps = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    const v = e.currentTarget;
    if (!v.duration || !vue.current) return;
    const p = Math.floor(((v.currentTime / v.duration) * 100) / 25) * 25;
    if (p > palier.current) {
      palier.current = p;
      envoyer({ vue: vue.current, progression: p });
    }
  };

  return (
    <video
      src={src}
      poster={poster ?? undefined}
      controls
      playsInline
      preload="metadata"
      onPlay={auPlay}
      onTimeUpdate={auTemps}
      onEnded={() => vue.current && palier.current < 100 && ((palier.current = 100), envoyer({ vue: vue.current, progression: 100 }))}
      className="mx-auto block aspect-[9/16] w-full max-w-[420px] rounded-2xl bg-foreground shadow-xl"
    />
  );
}
