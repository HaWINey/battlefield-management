"use client";

/**
 * Lot 6 — rapport de fin de journée en 30 secondes (téléphone d'abord). Ce qui a été fait (dictée du clavier), ce qui
 * bloque, heures (pré-remplies avec les heures pointées du jour), météo, photos. Un rapport par projet, par personne et
 * par jour : rouvrir la page = modifier. À l'enregistrement : résumé dans le canal du chantier ; blocage = alerte au bureau.
 *
 * Lot 5 (L5-03, L5-05) : le rapport passe par la FILE HORS LIGNE (genre « rapport », clé du projet et du jour : un 2e
 * enregistrement remplace le premier encore en attente), puis ses photos (genre « photo », jointes au rapport à leur
 * arrivée). Rien n'est perdu sans réseau ; le rapport s'enregistre même si une photo échoue. Le texte tapé est gardé
 * dans le téléphone (brouillon) jusqu'à la mise en file réussie.
 */
import { useCallback, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Mic } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { mettreEnFileTerrain } from "@/components/hors-ligne/use-file-terrain";
import { cleBrouillon, useBrouillon } from "@/components/hors-ligne/use-brouillon";
import { ChoixPhotos, MessageAttente, depuisPhotosLocales, mettrePhotosEnFile, phraseGarde, versPhotosLocales } from "./photos";
import { cleRapport, type ChargeRapport, type PhotoLocale } from "./envois-terrain";

const METEOS = ["Soleil", "Nuageux", "Pluie", "Neige", "Froid", "Vent"];

export interface RapportInitial { fait: string; bloque: string; heures: number | null; meteo: string; photos: { id: string; nom: string }[] }

interface ValeurRapport { fait: string; bloque: string; heures: string; meteo: string; photos: PhotoLocale[] }

export function RapportJour({ projectId, jour, initial, heuresPointees }: { projectId: string; /** AAAA-MM-JJ */ jour: string; initial: RapportInitial | null; heuresPointees: number | null }) {
  const router = useRouter();
  const [fait, setFait] = useState(initial?.fait ?? "");
  const [bloque, setBloque] = useState(initial?.bloque ?? "");
  const [heures, setHeures] = useState(initial?.heures != null ? String(initial.heures) : heuresPointees != null ? String(heuresPointees) : "");
  const [meteo, setMeteo] = useState(initial?.meteo ?? "");
  const [photos, setPhotos] = useState<File[]>([]);
  const [enCours, setEnCours] = useState(false);

  // Ce qui est déjà envoyé (ou en file) : le formulaire revenu à cet état n'a pas de brouillon à garder.
  const reference = useRef({ fait, bloque, heures, meteo });
  const valeur = useMemo<ValeurRapport>(() => ({ fait, bloque, heures, meteo, photos: versPhotosLocales(photos) }), [fait, bloque, heures, meteo, photos]);
  const vide = useCallback((v: ValeurRapport) => {
    const r = reference.current;
    return !v.photos.length && v.fait === r.fait && v.bloque === r.bloque && v.heures === r.heures && v.meteo === r.meteo;
  }, []);
  const restaurer = useCallback((v: ValeurRapport) => {
    setFait(v.fait ?? ""); setBloque(v.bloque ?? ""); setHeures(v.heures ?? ""); setMeteo(v.meteo ?? ""); setPhotos(depuisPhotosLocales(v.photos));
  }, []);
  const brouillon = useBrouillon(cleBrouillon("rapport", projectId, jour), valeur, restaurer, vide);

  const enregistrer = async () => {
    if (enCours) return;
    if (!fait.trim()) { toast.error("Écris ce qui a été fait aujourd'hui."); return; }
    setEnCours(true);
    try {
      const h = heures.trim() ? Number(heures.replace(",", ".")) : null;
      const charge: ChargeRapport = { projectId, jour, fait, bloque: bloque || null, heures: h != null && Number.isFinite(h) ? h : null, meteo: meteo || null };
      const r = await mettreEnFileTerrain({ genre: "rapport", charge, idClient: cleRapport(projectId, jour) });
      if (r.resultat === "pleine") { toast.error("Le téléphone n'a pas pu garder le rapport (mémoire pleine ?) : rien n'est perdu ici, réessaie."); return; }
      const p = photos.length ? await mettrePhotosEnFile(photos, projectId, { type: "rapport", projectId, jour }) : { gardees: 0, refusees: [] as File[] };
      reference.current = { fait, bloque, heures, meteo };
      setPhotos(p.refusees);
      if (!p.refusees.length) await brouillon.effacer();
      if (p.refusees.length) toast.error(`${p.refusees.length} photo${p.refusees.length > 1 ? "s" : ""} pas gardée${p.refusees.length > 1 ? "s" : ""} (mémoire pleine ?) : elles restent ici, réessaie.`);
      toast.success(phraseGarde(`${initial ? "Rapport modifié" : "Rapport enregistré"}${p.gardees ? ` avec ${p.gardees} photo${p.gardees > 1 ? "s" : ""}` : ""}`));
    } finally {
      setEnCours(false);
    }
  };

  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); void enregistrer(); }}>
      {brouillon.repris && <p className="rounded-md bg-muted px-3 py-2 text-sm">Brouillon repris : pas encore envoyé.</p>}
      <label className="block">
        <span className="text-base font-semibold">Ce qui a été fait</span>
        <span className="ml-2 inline-flex items-center gap-1 text-xs text-muted-foreground"><Mic className="h-3 w-3" /> micro du clavier pour dicter</span>
        <Textarea value={fait} onChange={(e) => setFait(e.target.value)} rows={5} required className="mt-1 text-base" placeholder="Ex. : armoires du bas posées, plomberie raccordée…" />
      </label>
      <label className="block">
        <span className="text-base font-semibold">Ce qui bloque</span> <span className="text-xs text-muted-foreground">(facultatif : le bureau sera averti)</span>
        <Textarea value={bloque} onChange={(e) => setBloque(e.target.value)} rows={2} className={cn("mt-1 text-base", bloque.trim() && "border-warning")} placeholder="Ex. : comptoir pas livré, attente de l'électricien…" />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="text-base font-semibold">Heures</span>
          <Input type="number" inputMode="decimal" step="0.25" min="0" max="24" value={heures} onChange={(e) => setHeures(e.target.value)} className="mt-1 h-12 text-base" />
          {heuresPointees != null && <span className="text-xs text-muted-foreground">Pointées aujourd&apos;hui : {String(heuresPointees).replace(".", ",")} h</span>}
        </label>
        <label className="block">
          <span className="text-base font-semibold">Météo</span>
          <Input value={meteo} onChange={(e) => setMeteo(e.target.value)} className="mt-1 h-12 text-base" placeholder="facultatif" />
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        {METEOS.map((m) => (
          <button key={m} type="button" onClick={() => setMeteo(meteo === m ? "" : m)} className={cn("min-h-12 rounded-full border px-4 text-base", meteo === m ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}>{m}</button>
        ))}
      </div>
      <div>
        <ChoixPhotos fichiers={photos} onChange={setPhotos} grand libelle="Ajouter des photos" />
        {initial?.photos.length ? <p className="mt-1 text-xs text-muted-foreground">Déjà jointes : {initial.photos.length} photo{initial.photos.length > 1 ? "s" : ""}.</p> : null}
      </div>
      <MessageAttente genres={["rapport", "photo"]} onTousPartis={() => router.refresh()} />
      <button type="submit" disabled={enCours} className="flex min-h-14 w-full items-center justify-center gap-2 rounded-md bg-primary px-4 text-base font-semibold text-primary-foreground disabled:opacity-60">
        {enCours && <Loader2 className="h-5 w-5 animate-spin" />} {initial ? "Modifier le rapport" : "Envoyer le rapport"}
      </button>
    </form>
  );
}
