import * as XLSX from "xlsx";
import { NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { auth } from "@/auth";
import { refusFonction } from "@/lib/acces/garde";
import { rolesPour } from "@/lib/securite/permissions";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { LISTES, lireParams } from "@/lib/accounting/listes";
import { aujourdhuiQuebec } from "@/lib/fuseau-quebec";

export const dynamic = "force-dynamic";

type Db = Parameters<(typeof LISTES)[string]["charger"]>[0];

/** Export Excel d'une liste comptable avec les filtres de la page (lot 0, plan « façon QuickBooks »). */
export async function GET(request: Request, { params }: { params: { liste: string } }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const refus = await refusFonction("comptabilite", request); // module 13 R6
  if (refus) return refus;
  if (!(rolesPour("factures") as readonly Role[]).includes(session.user.role as Role)) {
    return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
  }
  const def = LISTES[params.liste];
  if (!def) return NextResponse.json({ error: "Liste inconnue" }, { status: 404 });

  const sp = Object.fromEntries(new URL(request.url).searchParams.entries());
  const p = lireParams(sp, def);
  const db = prismaPourOrg(prisma, await getOrgId()) as unknown as Db;
  const r = await def.charger(db, p, true);

  const entete = def.colonnes.map((c) => c.label);
  const rangs: (string | number | null)[][] = r.lignes.map((l) =>
    def.colonnes.map((c) => {
      const v = l.valeurs[c.cle];
      return v === undefined ? null : v;
    }),
  );
  if (Object.keys(r.totaux).length) {
    rangs.push(def.colonnes.map((c, i) => (i === 0 ? "Total" : c.cle in r.totaux ? r.totaux[c.cle] : null)));
  }
  const ws = XLSX.utils.aoa_to_sheet([entete, ...rangs]);
  ws["!cols"] = def.colonnes.map((c) => ({ wch: c.type === "montant" ? 14 : c.type === "date" ? 12 : 28 }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, def.titre.slice(0, 31));
  const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
  const nom = `${def.nom}-${aujourdhuiQuebec()}.xlsx`;
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${nom}"`,
    },
  });
}
