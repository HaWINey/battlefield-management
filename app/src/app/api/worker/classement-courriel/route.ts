import { journal } from "@/lib/journal";
import { NextResponse } from "next/server";
import { classerNouveauxCourriels } from "@/lib/classement-courriel";
import { scannerCourrielsFactures, type BilanScanCourriel } from "@/lib/scan/courriel";
import { appelInterneValide } from "@/lib/securite/secret";
import { tacheOperatrice } from "@/lib/organisation/taches";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Cron hôte (toutes les 5 min) : ajoute les libellés Gmail (Facture, Paiement, Référencement…) aux nouveaux courriels de info@,
 * puis dépose les factures reçues (libellé Facture) dans la file des reçus du scanner (lib/scan/courriel.ts).
 */
export async function POST(request: Request) {
  if (!appelInterneValide(request)) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }
  try {
    // Boîte info@ de Exemple : organisation opératrice seulement (module 13 R1).
    const r = await tacheOperatrice(() => classerNouveauxCourriels());
    if (r.erreurs) journal.warn("[classement-courriel]", JSON.stringify(r));
    // Factures reçues → file du scanner. Son échec n'annule pas le classement (repris au passage suivant).
    let scan: BilanScanCourriel | { erreur: string };
    try {
      scan = await tacheOperatrice(() => scannerCourrielsFactures());
    } catch (e) {
      journal.error("[scan-courriel] passage :", (e as Error).message);
      scan = { erreur: (e as Error).message };
    }
    return NextResponse.json({ ok: true, ...r, scan });
  } catch (e) {
    journal.error("[classement-courriel] Erreur:", (e as Error).message);
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
}
