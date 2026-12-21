import * as XLSX from "xlsx";
import { createElement } from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import { NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { auth } from "@/auth";
import { refusFonction } from "@/lib/acces/garde";
import { rolesPour } from "@/lib/securite/permissions";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { getIdentite } from "@/lib/organisation/parametres";
import { accentDocuments } from "@/lib/marque/marque";
import { OPERATRICE } from "@/lib/pdf/identite-operatrice";
import { formatDateTime } from "@/lib/utils";
import { RAPPORTS, lireOptions, ymd } from "@/lib/accounting/rapports-detail";
import { RapportPdf } from "@/lib/pdf/rapport-pdf";

export const dynamic = "force-dynamic";

type Db = Parameters<(typeof RAPPORTS)[string]["construire"]>[0];

/** Export Excel ou PDF d'un rapport comptable avec les options de la page (lot 5). */
export async function GET(request: Request, { params }: { params: { rapport: string } }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const refus = await refusFonction("comptabilite", request);
  if (refus) return refus;
  if (!(rolesPour("factures") as readonly Role[]).includes(session.user.role as Role)) {
    return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
  }
  const def = RAPPORTS[params.rapport];
  if (!def) return NextResponse.json({ error: "Rapport inconnu" }, { status: 404 });

  const sp = Object.fromEntries(new URL(request.url).searchParams.entries());
  const o = lireOptions(sp, { colonnes: def.colonnesDefaut });
  const org = await getOrgId();
  const db = prismaPourOrg(prisma, org) as unknown as Db;
  const t = await def.construire(db, o);
  const base = `${def.nom}-${ymd(o.de)}-au-${ymd(o.a)}`;

  if (sp.format === "pdf") {
    const id = await getIdentite(org);
    const accent = id.marque.operatrice ? OPERATRICE.roseDeep : accentDocuments(id.marque);
    const el = createElement(RapportPdf, { t, entreprise: id.nomEtRaison, accent, genere: formatDateTime(new Date()) }) as unknown as Parameters<typeof renderToBuffer>[0];
    const buf = await renderToBuffer(el);
    return new NextResponse(new Uint8Array(buf), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${base}.pdf"` },
    });
  }

  const retrait = (niveau: number, style?: string) => (style === "grand-total" || niveau === 0 ? "" : niveau === 2 ? "    " : "  ");
  const aoa: (string | number | null)[][] = [
    [t.titre],
    [t.sousTitre],
    [],
    [t.libelleColonne, ...t.colonnes.map((c) => c.label)],
    ...t.lignes.map((l) => [retrait(l.niveau, l.style) + l.label, ...l.valeurs.map((v) => (v === undefined ? null : v))]),
  ];
  if (t.note) aoa.push([], [t.note]);
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws["!cols"] = [{ wch: 42 }, ...t.colonnes.map((c) => ({ wch: c.type === "texte" ? 40 : 14 }))];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, def.titre.slice(0, 31));
  const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${base}.xlsx"`,
    },
  });
}
