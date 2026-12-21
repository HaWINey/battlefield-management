import { refusFonction } from "@/lib/acces/garde";
import type { Identite } from "@/lib/organisation/identite";
import { getIdentite } from "@/lib/organisation/parametres";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { getAnalystLlm, messageErreurIa } from "@/lib/llm";
import { runFinanceWatch } from "@/lib/accounting/finance-watch";
import { etatResultats, sommaireTaxes, fluxTresorerie, ageClients } from "@/lib/accounting/reports";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const systeme = (identite: Pick<Identite, "nom">) => `Tu es le vérificateur comptable IA de ${identite.nom} (Québec).
Tu reçois : l'état des résultats, le sommaire des taxes, le flux de trésorerie,
l'âge des comptes clients, et les détections automatiques (doublons possibles, anomalies).
Rends un diagnostic en français québécois : santé financière, points à corriger
en priorité, doublons à vérifier, risques TPS/TVQ. Puces courtes, chiffres à l'appui,
n'invente rien. Termine par les 3 actions concrètes de la semaine.`;

/** Diagnostic IA des finances (rôles bureau). */
export async function POST() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const refusAcces = await refusFonction("ia_assistant", undefined); // module 13 R6
  if (refusAcces) return refusAcces;
  const role = session?.user?.role;
  if (!session?.user || !role || !["SUPERADMIN", "ADMIN", "OFFICE"].includes(role)) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }
  if (!process.env.OPENROUTER_API_KEY) {
    return NextResponse.json({ error: "OPENROUTER_API_KEY non configurée." }, { status: 503 });
  }

  try {
    const debut = new Date(new Date().getFullYear(), 0, 1);
    const fin = new Date();
    const [watch, resultats, taxes, flux, ages] = await Promise.all([
      runFinanceWatch(),
      etatResultats(prisma, { dateFrom: debut, dateTo: fin }),
      sommaireTaxes(prisma, { dateFrom: debut, dateTo: fin }),
      fluxTresorerie(prisma, { dateFrom: debut, dateTo: fin }),
      ageClients(prisma, {}),
    ]);

    const snapshot = JSON.stringify(
      {
        periode: `${debut.toISOString().slice(0, 10)} → ${fin.toISOString().slice(0, 10)}`,
        resultats: {
          produits: Number(resultats.totalProduits),
          charges: Number(resultats.totalCharges),
          net: Number(resultats.resultatNet),
        },
        taxes,
        flux: {
          ouverture: Number(flux.ouverture),
          variation: Number(flux.variation),
          cloture: Number(flux.cloture),
        },
        comptesClients: { totalDu: Number(ages.totalDu) },
        detections: watch,
      },
      (_k, v) => (typeof v === "object" && v !== null && "toFixed" in v ? Number(v) : v),
      1,
    );

    const answer = await getAnalystLlm().complete({
      system: systeme(await getIdentite()),
      messages: [{ role: "user", content: `Voici les données :\n\`\`\`json\n${snapshot}\n\`\`\`` }],
      temperature: 0.3,
      maxTokens: 1200,
    });

    return NextResponse.json({ ok: true, answer });
  } catch (e) {
    return NextResponse.json({ error: messageErreurIa(e, "le diagnostic comptable IA").slice(0, 300) }, { status: 502 });
  }
}
