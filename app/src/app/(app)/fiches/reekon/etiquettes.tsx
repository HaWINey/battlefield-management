"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Printer, Unplug } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Encadre } from "@/components/ui/encadre";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { FORMATS_ETIQUETTE, travailImpression, type FormatEtiquette, type Point } from "@/lib/reekon/etiquette";
import { dessinerApercu, dessinerEtiquette } from "@/lib/reekon/etiquette-dessin";
import { ImprimanteP1L, type EtatImprimante, type EvenementsImprimante } from "@/lib/reekon/imprimante";

/** Une imprimante par onglet (la connexion survit à la navigation côté client). */
let partagee: ImprimanteP1L | null = null;
function imprimantePartagee(): ImprimanteP1L | null {
  if (typeof window === "undefined") return null;
  partagee ??= new ImprimanteP1L();
  return partagee;
}

const LIBELLES: Record<EtatImprimante, string> = {
  absent: "Bluetooth web absent",
  debranche: "Débranchée",
  recherche: "Choix de l'imprimante…",
  connexion: "Connexion…",
  prete: "Prête",
  impression: "Impression…",
  erreur: "Problème",
};

/** Étiquettes REEKON P1L : brancher, composer, aperçu fidèle (points réellement imprimés), imprimer 1 à N copies. */
export function EtiquettesP1L({ titreInitial = "", lignesInitiales = [] }: { titreInitial?: string; lignesInitiales?: string[] }) {
  const [imprimante, setImprimante] = useState<ImprimanteP1L | null>(null);
  const [etat, setEtat] = useState<EvenementsImprimante["etat"]>({ etat: "debranche", message: null });
  const [file, setFile] = useState(0);
  const [titre, setTitre] = useState(titreInitial);
  const [lignes, setLignes] = useState<string[]>([0, 1, 2].map((i) => lignesInitiales[i] ?? ""));
  const [format, setFormat] = useState<FormatEtiquette>("30x50");
  const [copies, setCopies] = useState(1);
  const [erreur, setErreur] = useState<string | null>(null);
  const [image, setImage] = useState<Point[][] | null>(null);
  const apercu = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const p = imprimantePartagee();
    if (!p) return;
    setImprimante(p);
    setEtat(p.etat);
    setFile(p.enFile);
    const arrets = [p.on("etat", setEtat), p.on("file", setFile)];
    return () => arrets.forEach((f) => f());
  }, []);

  // Dessin hors écran → seuillage → aperçu des points qui seront imprimés.
  useEffect(() => {
    const brouillon = document.createElement("canvas");
    try {
      const img = dessinerEtiquette(brouillon, { titre, lignes }, format);
      setImage(img);
      if (apercu.current) dessinerApercu(apercu.current, img);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Dessin impossible.");
    }
  }, [titre, lignes, format]);

  const taille = useMemo(() => (image ? travailImpression(image).donnees.length : 0), [image]);
  const prete = etat.etat === "prete" || etat.etat === "impression";
  const enCours = etat.etat === "recherche" || etat.etat === "connexion";

  const imprimer = async () => {
    if (!imprimante || !image) return;
    setErreur(null);
    try {
      await imprimante.imprimer(image, format, copies);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Impression échouée.");
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-24" data-etiquettes-p1l>
      <h2 className="flex items-center gap-2 text-xl font-bold"><Printer className="h-5 w-5 text-primary" /> Étiquettes REEKON P1L</h2>
      <Encadre ton="warning" titre="Non essayé avec une vraie imprimante">
        Construit d&apos;après le guide du fabricant seulement. Faites un premier essai avec une seule copie.
      </Encadre>

      <div data-p1l-etat={etat.etat} className={cn("flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 p-3", prete ? "border-success-bord bg-success-doux" : etat.etat === "erreur" ? "border-destructive-bord bg-destructive-doux" : "border-dashed")}>
        <div className="min-w-0">
          <p className="flex items-center gap-2 font-semibold">{(enCours || etat.etat === "impression") && <Loader2 className="h-4 w-4 animate-spin" />}{LIBELLES[etat.etat]}{imprimante?.nom ? ` · ${imprimante.nom}` : ""}</p>
          {etat.message && <p className="text-sm text-muted-foreground">{etat.message}</p>}
          {file > 0 && <p className="text-sm text-muted-foreground">{file} étiquette{file > 1 ? "s" : ""} en file</p>}
        </div>
        {prete ? (
          <Button type="button" variant="outline" className="h-14 text-base" data-p1l-debrancher onClick={() => imprimante?.debrancher()}><Unplug className="h-5 w-5" /> Débrancher</Button>
        ) : (
          <Button type="button" className="h-14 text-base" data-p1l-brancher disabled={!imprimante || enCours || etat.etat === "absent"} onClick={() => void imprimante?.brancher()}><Printer className="h-5 w-5" /> Brancher l&apos;imprimante</Button>
        )}
      </div>

      <div className="space-y-2">
        <label className="block text-sm font-medium" htmlFor="p1l-titre">Titre</label>
        <Input id="p1l-titre" value={titre} onChange={(e) => setTitre(e.target.value)} maxLength={40} className="h-14 text-lg" placeholder="Ex. : Caisson B3" data-p1l-titre />
        {lignes.map((l, i) => (
          <Input key={i} value={l} maxLength={60} className="h-14 text-base" placeholder={`Ligne ${i + 1} (facultative)`} data-p1l-ligne={i}
            onChange={(e) => setLignes((ls) => ls.map((x, k) => (k === i ? e.target.value : x)))} />
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2">
        {(Object.keys(FORMATS_ETIQUETTE) as FormatEtiquette[]).map((f) => (
          <Button key={f} type="button" variant={format === f ? "default" : "outline"} className="h-14 text-base" data-p1l-format={f} onClick={() => setFormat(f)}>
            {FORMATS_ETIQUETTE[f].libelle}
          </Button>
        ))}
      </div>

      <div className="space-y-1">
        <p className="text-sm font-medium">Aperçu (points imprimés, 8 par mm)</p>
        <div className="overflow-hidden rounded-lg border bg-white p-2">
          <canvas ref={apercu} className="mx-auto block w-full max-w-[384px]" style={{ imageRendering: "pixelated" }} data-p1l-apercu />
        </div>
        <p className="text-xs text-muted-foreground">{FORMATS_ETIQUETTE[format].largeur} × {FORMATS_ETIQUETTE[format].hauteur} points · {taille} octets à envoyer</p>
      </div>

      <div className="flex items-center gap-2">
        <label className="flex items-center gap-2 text-sm font-medium">
          Copies
          <Input type="number" inputMode="numeric" min={1} max={20} value={copies} className="h-14 w-24 text-lg" data-p1l-copies
            onChange={(e) => setCopies(Math.max(1, Math.min(20, Number(e.target.value) || 1)))} />
        </label>
        <Button type="button" className="h-14 flex-1 text-lg" data-p1l-imprimer disabled={!prete || !image || (!titre.trim() && !lignes.some((l) => l.trim()))} onClick={() => void imprimer()}>
          <Printer className="h-5 w-5" /> Imprimer
        </Button>
      </div>

      {erreur && <Encadre ton="destructive" titre="Impression">{erreur}</Encadre>}
      <p className="text-sm text-muted-foreground">
        L&apos;imprimante ne dit pas quand l&apos;étiquette est sortie et ne peut pas annuler : le CRM attend 1,5 s (30 mm) ou 2,5 s (50 × 80 mm) entre deux étiquettes.
        Mêmes navigateurs que le ruban direct (Chrome ou Edge ; pas iPhone ni iPad).
      </p>
    </div>
  );
}
