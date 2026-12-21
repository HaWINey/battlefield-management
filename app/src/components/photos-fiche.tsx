"use client";

// Ajout de photos sur la fiche d'un lead ou d'un client, AVANT toute soumission et sans projet : les photos du
// chantier tel qu'il est (prises sur place, ou choisies dans le téléphone / l'ordinateur). Elles deviennent des
// Documents de la fiche (section Photos de Fichiers) ; celles d'un lead paraissent aussi sur la fiche de son client.
import { useRef } from "react";
import { Camera, ImagePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useUploader } from "@/components/upload-manager";

export function AjouterPhotos({ cible }: { cible: { leadId: string } | { clientId: string } }) {
  const fichiers = useRef<HTMLInputElement>(null);
  const appareil = useRef<HTMLInputElement>(null);
  const { enqueue } = useUploader();

  function envoyer(liste: FileList | null) {
    // File d'attente globale (widget en bas à droite) : l'envoi continue si on change de page, puis la fiche se recharge.
    const images = Array.from(liste ?? []).filter((f) => f.type.startsWith("image/") || /\.(heic|heif|jpe?g|png|webp)$/i.test(f.name));
    if (images.length) enqueue(images, { ...cible, categorie: "PHOTO" });
    if (fichiers.current) fichiers.current.value = "";
    if (appareil.current) appareil.current.value = "";
  }

  return (
    <div className="flex flex-wrap gap-2">
      <input ref={fichiers} type="file" accept="image/*,.heic,.heif" multiple className="hidden" onChange={(e) => envoyer(e.target.files)} />
      <Button type="button" variant="outline" size="sm" onClick={() => fichiers.current?.click()}>
        <ImagePlus className="h-4 w-4" /> Ajouter des photos
      </Button>
      <input ref={appareil} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => envoyer(e.target.files)} />
      <Button type="button" variant="outline" size="sm" onClick={() => appareil.current?.click()}>
        <Camera className="h-4 w-4" /> Prendre une photo
      </Button>
    </div>
  );
}
