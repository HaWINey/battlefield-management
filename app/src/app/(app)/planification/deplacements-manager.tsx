"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Car, MapPin } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { lienCarte } from "@/components/liens-contact";
import type { ConfigDeplacements } from "@/lib/deplacements/calcul";
import { enregistrerDeplacements } from "./deplacements-actions";

function Nombre({ id, label, aide, valeur, onChange }: { id: string; label: string; aide: string; valeur: number; onChange: (n: number) => void }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-2">
        <Input id={id} type="number" min={0} max={240} className="w-24" value={valeur} onChange={(e) => onChange(Number(e.target.value))} />
        <span className="text-sm text-muted-foreground">min</span>
      </div>
      <p className="text-xs text-muted-foreground">{aide}</p>
    </div>
  );
}

function Interrupteur({ label, aide, coche, onChange }: { label: string; aide: string; coche: boolean; onChange: (b: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input type="checkbox" className="mt-1 h-4 w-4 accent-[hsl(var(--primary))]" checked={coche} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="text-sm font-medium">{label}</span>
        <span className="block text-xs text-muted-foreground">{aide}</span>
      </span>
    </label>
  );
}

/** Réglages des déplacements : Réglages → Disponibilités (et Planification → Agenda). */
export function DeplacementsManager({ config }: { config: ConfigDeplacements }) {
  const router = useRouter();
  const [c, setC] = useState(config);
  const [enCours, setEnCours] = useState(false);
  const maj = <K extends keyof ConfigDeplacements>(k: K, v: ConfigDeplacements[K]) => setC((x) => ({ ...x, [k]: v }));

  async function enregistrer() {
    setEnCours(true);
    const r = await enregistrerDeplacements({
      adresseBureau: c.adresseBureau,
      margeMin: c.margeMin,
      tamponMin: c.tamponMin,
      trajetInconnuMin: c.trajetInconnuMin,
      retourBureau: c.retourBureau,
      traficGoogle: c.traficGoogle,
    });
    setEnCours(false);
    if (r.ok) {
      setC((x) => ({ ...x, bureau: r.position ?? null }));
      toast.success(r.position ? "Déplacements enregistrés — adresse du bureau trouvée" : "Déplacements enregistrés");
      router.refresh();
    } else toast.error(r.error ?? "Erreur");
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Car className="h-4 w-4" /> Déplacements</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        <p className="text-sm text-muted-foreground">
          Le temps de route est ajouté avant chaque visite dans Planification (depuis la visite précédente de la même personne, sinon depuis le bureau).
          Le bot et la réservation en ligne refusent les créneaux trop serrés, pour les visites comme pour les appels.
        </p>

        <div className="space-y-1">
          <Label htmlFor="adresse-bureau">Adresse du bureau</Label>
          <Input id="adresse-bureau" value={c.adresseBureau} placeholder="Ex. 2600 boul. Laurier, Québec, QC G1V 4T3" onChange={(e) => maj("adresseBureau", e.target.value)} />
          {c.bureau ? (
            <p className="flex items-center gap-1 text-xs text-muted-foreground">
              <MapPin className="h-3 w-3" /> Position trouvée :{" "}
              <a className="text-primary hover:underline" href={lienCarte(`${c.bureau.lat},${c.bureau.lng}`)} target="_blank" rel="noreferrer">
                vérifier sur la carte
              </a>
            </p>
          ) : (
            <p className="text-xs text-warning">Pas encore d&apos;adresse : la 1re visite de la journée prend le temps par défaut ci-dessous.</p>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <Nombre id="marge" label="Marge par trajet" aide="Stationnement, imprévus." valeur={c.margeMin} onChange={(n) => maj("margeMin", n)} />
          <Nombre id="tampon" label="Battement minimum" aide="Entre deux RDV ou appels, même sans route." valeur={c.tamponMin} onChange={(n) => maj("tamponMin", n)} />
          <Nombre id="inconnu" label="Trajet si adresse inconnue" aide="Quand le lieu n'est pas connu." valeur={c.trajetInconnuMin} onChange={(n) => maj("trajetInconnuMin", n)} />
        </div>

        <div className="space-y-3">
          <Interrupteur label="Trafic prévu (Google Maps)" aide="Heures de pointe comprises. Sinon : temps sans trafic (serveur OSRM)." coche={c.traficGoogle} onChange={(b) => maj("traficGoogle", b)} />
          <Interrupteur label="Afficher le retour au bureau" aide="Un bloc après la dernière visite de la journée." coche={c.retourBureau} onChange={(b) => maj("retourBureau", b)} />
        </div>

        <div className="flex justify-end">
          <Button onClick={enregistrer} disabled={enCours}>{enCours ? "Enregistrement…" : "Enregistrer"}</Button>
        </div>
      </CardContent>
    </Card>
  );
}
