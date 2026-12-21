import { refusFonction } from "@/lib/acces/garde";
import { NextResponse } from "next/server";
import { currentUser } from "@/lib/session";
import { listerPermis } from "@/lib/permis-liste";
import { signalParCle } from "@/lib/scrapers/permis-quebec";

export const dynamic = "force-dynamic";

const cell = (v: string | null | undefined) => `"${String(v ?? "").replace(/"/g, '""')}"`;

/**
 * Export CSV (Excel français : « ; » + BOM) des permis filtrés — pour un publipostage
 * « À l'occupant » ou une tournée. Mêmes filtres que la page. ADMIN.
 */
export async function GET(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const refusAcces = await refusFonction("scraping_permis", request); // module 13 R6
  if (refusAcces) return refusAcces;
  if (user.role !== "SUPERADMIN" && user.role !== "ADMIN") return NextResponse.json({ error: "Réservé aux administrateurs" }, { status: 403 });
  const q = Object.fromEntries(new URL(request.url).searchParams);
  const rows = await listerPermis(q, 5000);
  const lignes = [
    ["Destinataire", "Adresse", "Ville", "Code postal", "Signal", "Ce que Exemple peut offrir", "Raison du permis", "Date du permis", "Numéro de permis", "Arrondissement"].map(cell).join(";"),
    ...rows.map((p) => {
      const s = signalParCle(p.signal);
      return ["À l'occupant", p.adresse.replace(/, Québec$/, ""), "Québec", p.codePostal, s?.libelle ?? p.signal, s?.services, p.raison,
        p.dateDelivrance.toISOString().slice(0, 10), p.numero, p.arrondissement].map(cell).join(";");
    }),
  ];
  const nom = `permis-quebec-${new Date().toISOString().slice(0, 10)}.csv`;
  return new Response("﻿" + lignes.join("\r\n") + "\r\n", {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${nom}"`, "Cache-Control": "private, no-store" },
  });
}
