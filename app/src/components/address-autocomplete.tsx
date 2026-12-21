"use client";

import { useEffect, useRef, useState } from "react";
import { MapPin, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface Suggestion {
  address: string;
  city: string;
  postalCode: string;
  lat: number;
  lng: number;
  label: string;
}

interface Props {
  defaults?: {
    address?: string | null;
    city?: string | null;
    postalCode?: string | null;
    lat?: number | null;
    lng?: number | null;
  };
  label?: string;
  /** Afficher le champ code postal (certains modèles n'en ont pas). */
  showPostalCode?: boolean;
  /** Poster lat/lng en champs cachés (modèles géolocalisés). */
  withCoords?: boolean;
}

export function AddressAutocomplete({
  defaults,
  label = "Adresse",
  showPostalCode = true,
  withCoords = true,
}: Props) {
  const [address, setAddress] = useState(defaults?.address ?? "");
  const [city, setCity] = useState(defaults?.city ?? "");
  const [postalCode, setPostalCode] = useState(defaults?.postalCode ?? "");
  const [lat, setLat] = useState<number | null>(defaults?.lat ?? null);
  const [lng, setLng] = useState<number | null>(defaults?.lng ?? null);

  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const skipNext = useRef(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (skipNext.current) {
      skipNext.current = false;
      return;
    }
    const q = address.trim();
    if (q.length < 3) {
      setSuggestions([]);
      return;
    }
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}`);
        const data = await res.json();
        setSuggestions(data.results ?? []);
        setOpen(true);
      } catch {
        setSuggestions([]);
      } finally {
        setLoading(false);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [address]);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  function pick(s: Suggestion) {
    skipNext.current = true;
    setAddress(s.address);
    setCity(s.city);
    setPostalCode(s.postalCode);
    setLat(s.lat);
    setLng(s.lng);
    setOpen(false);
    setSuggestions([]);
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {withCoords && (
        <>
          <input type="hidden" name="lat" value={lat ?? ""} />
          <input type="hidden" name="lng" value={lng ?? ""} />
        </>
      )}

      <div className="relative space-y-2 sm:col-span-2" ref={boxRef}>
        <Label htmlFor="address">{label}</Label>
        <div className="relative">
          <Input
            id="address"
            name="address"
            autoComplete="off"
            value={address}
            onChange={(e) => {
              setAddress(e.target.value);
              setLat(null);
              setLng(null);
            }}
            onFocus={() => suggestions.length > 0 && setOpen(true)}
            placeholder="Commencez à taper l'adresse…"
          />
          <span className="absolute right-3 top-1/2 -translate-y-1/2">
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            ) : (
              <MapPin className="h-4 w-4 text-muted-foreground" />
            )}
          </span>
        </div>
        {open && suggestions.length > 0 && (
          <ul className="absolute z-50 mt-1 max-h-60 w-full overflow-auto rounded-md border bg-popover shadow-md">
            {suggestions.map((s, i) => (
              <li key={i}>
                <button
                  type="button"
                  onClick={() => pick(s)}
                  className="flex w-full items-start gap-2 px-3 py-2 text-left text-sm hover:bg-muted"
                >
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                  <span>{s.label}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-2">
        <Label htmlFor="city">Ville</Label>
        <Input id="city" name="city" value={city} onChange={(e) => setCity(e.target.value)} />
      </div>
      {showPostalCode && (
        <div className="space-y-2">
          <Label htmlFor="postalCode">Code postal</Label>
          <Input
            id="postalCode"
            name="postalCode"
            value={postalCode}
            onChange={(e) => setPostalCode(e.target.value)}
          />
        </div>
      )}
    </div>
  );
}
