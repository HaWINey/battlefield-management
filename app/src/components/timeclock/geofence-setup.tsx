"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { MapPin, Crosshair } from "lucide-react";
import { setProjectGeofence } from "@/lib/actions/timeclock";
import { DEFAULT_GEOFENCE_M } from "@/lib/timeclock";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function GeofenceSetup({
  projectId,
  lat,
  lng,
  rayonM,
}: {
  projectId: string;
  lat: number | null;
  lng: number | null;
  rayonM: number | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [latV, setLatV] = useState(lat?.toString() ?? "");
  const [lngV, setLngV] = useState(lng?.toString() ?? "");
  const [rayonV, setRayonV] = useState((rayonM ?? DEFAULT_GEOFENCE_M).toString());
  const [locating, setLocating] = useState(false);

  function useMyLocation() {
    if (!navigator.geolocation) {
      toast.error("Géolocalisation indisponible");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatV(pos.coords.latitude.toFixed(6));
        setLngV(pos.coords.longitude.toFixed(6));
        setLocating(false);
        toast.success("Position récupérée");
      },
      () => {
        setLocating(false);
        toast.error("Impossible d'obtenir la position");
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  }

  function save() {
    startTransition(async () => {
      const res = await setProjectGeofence(
        projectId,
        latV ? parseFloat(latV) : null,
        lngV ? parseFloat(lngV) : null,
        rayonV ? parseInt(rayonV, 10) : null,
      );
      if (res.ok) {
        toast.success("Géorepérage enregistré");
        router.refresh();
      } else {
        toast.error(res.error ?? "Erreur");
      }
    });
  }

  return (
    <div className="space-y-3">
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <MapPin className="h-4 w-4" /> Coordonnées du chantier (pour vérifier les poinçons sur place)
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <Label className="text-xs">Latitude</Label>
          <Input value={latV} onChange={(e) => setLatV(e.target.value)} placeholder="45.50" />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Longitude</Label>
          <Input value={lngV} onChange={(e) => setLngV(e.target.value)} placeholder="-73.56" />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Rayon (m)</Label>
          <Input
            type="number"
            value={rayonV}
            onChange={(e) => setRayonV(e.target.value)}
          />
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={useMyLocation} disabled={locating}>
          <Crosshair className="h-4 w-4" />
          {locating ? "Localisation…" : "Utiliser ma position"}
        </Button>
        <Button size="sm" onClick={save} disabled={pending}>
          {pending ? "Enregistrement…" : "Enregistrer"}
        </Button>
      </div>
    </div>
  );
}
