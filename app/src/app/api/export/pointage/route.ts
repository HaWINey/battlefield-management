import { refusFonction } from "@/lib/acces/garde";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prismaOrg } from "@/lib/organisation/db";
import { bornesJoursQuebec, splitOvertime, weekKey } from "@/lib/timeclock";

export const dynamic = "force-dynamic";

function csvCell(v: string | number): string {
  const s = String(v);
  return `"${s.replace(/"/g, '""')}"`;
}

export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const refusAcces = await refusFonction("pointage", request); // module 13 R6
  if (refusAcces) return refusAcces;
  const role = session?.user?.role;
  if (!session?.user || !["SUPERADMIN", "ADMIN", "OFFICE"].includes(role ?? "")) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }
  const { db } = await prismaOrg();

  const url = new URL(request.url);
  const fromStr = url.searchParams.get("from");
  const toStr = url.searchParams.get("to");
  // Jours de Québec : « du 1er au 15 » = du 1er 0 h au 16 0 h exclu, heure de Québec (un quart le 15 à 21 h compte).
  const bornes = bornesJoursQuebec(fromStr, toStr);
  const from = bornes.de ?? new Date(0);
  const to = bornes.a ?? new Date();

  const entries = await db.timeClockEntry.findMany({
    where: { clockOut: { not: null }, clockIn: { gte: from, lt: to } },
    include: { resource: true, project: true },
    orderBy: { clockIn: "asc" },
  });

  // Agrégation par employé (heures supp calculées par semaine).
  interface Agg {
    nom: string;
    cout: number | null;
    weeks: Map<string, number>;
  }
  const byEmp = new Map<string, Agg>();
  for (const e of entries) {
    const h = e.heuresTravaillees ? Number(e.heuresTravaillees) : 0;
    const agg =
      byEmp.get(e.resourceId) ??
      { nom: e.resource.nom, cout: e.resource.coutHoraire ? Number(e.resource.coutHoraire) : null, weeks: new Map() };
    const wk = weekKey(e.clockIn);
    agg.weeks.set(wk, (agg.weeks.get(wk) ?? 0) + h);
    byEmp.set(e.resourceId, agg);
  }

  const header = [
    "Employé",
    "Coût horaire",
    "Heures régulières",
    "Heures supplémentaires",
    "Total heures",
    "Coût estimé",
  ];
  const lines = [header.map(csvCell).join(",")];

  for (const agg of byEmp.values()) {
    let reg = 0;
    let supp = 0;
    for (const wkHours of agg.weeks.values()) {
      const s = splitOvertime(wkHours);
      reg += s.regular;
      supp += s.supp;
    }
    reg = Math.round(reg * 100) / 100;
    supp = Math.round(supp * 100) / 100;
    const cost =
      agg.cout != null ? Math.round((reg * agg.cout + supp * agg.cout * 1.5) * 100) / 100 : "";
    lines.push(
      [
        agg.nom,
        agg.cout ?? "",
        reg.toFixed(2),
        supp.toFixed(2),
        (reg + supp).toFixed(2),
        cost === "" ? "" : (cost as number).toFixed(2),
      ]
        .map(csvCell)
        .join(","),
    );
  }

  // BOM pour Excel + français.
  const csv = "﻿" + lines.join("\r\n");
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="pointage-${fromStr ?? "debut"}_${toStr ?? "fin"}.csv"`,
    },
  });
}
