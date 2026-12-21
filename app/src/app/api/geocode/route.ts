import { NextResponse } from "next/server";
import { auth } from "@/auth";

export const dynamic = "force-dynamic";

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    name?: string;
    housenumber?: string;
    street?: string;
    postcode?: string;
    city?: string;
    county?: string;
    countrycode?: string;
  };
}

export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }
  const q = new URL(request.url).searchParams.get("q")?.trim();
  if (!q || q.length < 3) return NextResponse.json({ results: [] });

  // Photon (OpenStreetMap) — gratuit, sans clé. Biais vers le Québec.
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=6&lang=fr&lat=46.8&lon=-71.2`;
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "BattlefieldManagement/1.0 (crm)" },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return NextResponse.json({ results: [] });
    const data = (await res.json()) as { features?: PhotonFeature[] };
    const results = (data.features ?? [])
      .filter((f) => f.properties?.countrycode === "CA" && f.geometry?.coordinates)
      .map((f) => {
        const p = f.properties!;
        const [lng, lat] = f.geometry!.coordinates!;
        const street = [p.housenumber, p.street ?? p.name].filter(Boolean).join(" ");
        const city = p.city ?? p.county ?? "";
        return {
          address: street || p.name || "",
          city,
          postalCode: p.postcode ?? "",
          lat,
          lng,
          label: [street || p.name, city, p.postcode].filter(Boolean).join(", "),
        };
      });
    return NextResponse.json({ results });
  } catch {
    return NextResponse.json({ results: [] });
  }
}
