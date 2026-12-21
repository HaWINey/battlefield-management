/**
 * Rattrapage : demande STRUCTURÉE (Lead.details) des leads récents déjà en base (lib/leads/details.ts).
 *
 *   scripts/crm-script.sh app/scripts/structurer-leads.ts                 # ESSAI (défaut) : rien n'est écrit
 *   scripts/crm-script.sh app/scripts/structurer-leads.ts --appliquer
 *   options : --jours=120 (leads créés depuis N jours) ; --limite=300 (lot max) ; --sans-ia (aucun job IA) ;
 *             --refaire (recalcule aussi les leads déjà structurés) ; --org=<organizationId> (une seule entreprise)
 *
 * - Lecture déterministe (formulaires du site, guides, visualiseur, Meta, SoumissionRénovation, scan, messagerie) écrite
 *   directement ; texte libre → un job STRUCTURER_LEAD par lead (l'IA tourne dans le répartiteur de jobs, dans
 *   l'organisation du lead, budget IA de l'organisation compris). Aucun texto, aucun courriel.
 * - IDEMPOTENT : un lead déjà structuré est sauté (sauf --refaire) ; un job déjà en attente n'est pas doublé.
 * - Lead.description n'est jamais modifiée. Chaque écriture garde l'organisation du lead (where id + organizationId).
 * Coût IA estimé : ~0,003 $ US par lead à lire (Claude Haiku 4.5).
 */
import { Prisma, PrismaClient } from "@prisma/client";
import { extraireDeterministe, lireDetails } from "../src/lib/leads/details";

const arg = (nom: string) => process.argv.find((a) => a.startsWith(`--${nom}=`))?.split("=")[1];
const drapeau = (nom: string) => process.argv.includes(`--${nom}`);

async function main() {
  const appliquer = drapeau("appliquer");
  const sansIa = drapeau("sans-ia");
  const refaire = drapeau("refaire");
  const jours = Math.max(1, Number(arg("jours") ?? 120));
  const limite = Math.min(2000, Math.max(1, Number(arg("limite") ?? 300)));
  const org = arg("org");
  const prisma = new PrismaClient();
  try {
    const leads = await prisma.lead.findMany({
      where: {
        createdAt: { gte: new Date(Date.now() - jours * 86_400_000) },
        ...(org ? { organizationId: org } : {}),
        ...(refaire ? {} : { details: { equals: Prisma.DbNull } }),
      },
      select: { id: true, organizationId: true, source: true, description: true, qualificationData: true, city: true, address: true, postalCode: true, details: true },
      orderBy: { createdAt: "desc" },
      take: limite,
    });
    const bilan = { vus: leads.length, formulaire: 0, texte: 0, iaPlanifiee: 0, iaDejaEnAttente: 0, rien: 0, parOrganisation: {} as Record<string, number> };
    for (const l of leads) {
      if (!refaire && lireDetails(l.details)) continue;
      const { details, iaUtile } = extraireDeterministe(l);
      bilan.parOrganisation[l.organizationId] = (bilan.parOrganisation[l.organizationId] ?? 0) + 1;
      if (!details && !iaUtile) {
        bilan.rien++;
        continue;
      }
      if (details?.methode === "formulaire") bilan.formulaire++;
      else if (details) bilan.texte++;
      if (appliquer) {
        await prisma.lead.updateMany({
          where: { id: l.id, organizationId: l.organizationId },
          data: { details: details ? (details as unknown as Prisma.InputJsonValue) : Prisma.DbNull },
        });
      }
      if (!iaUtile || sansIa) continue;
      const deja = await prisma.scheduledJob.findFirst({
        where: { organizationId: l.organizationId, type: "STRUCTURER_LEAD", status: { in: ["PENDING", "RUNNING"] }, payload: { path: ["leadId"], equals: l.id } },
        select: { id: true },
      });
      if (deja) {
        bilan.iaDejaEnAttente++;
        continue;
      }
      bilan.iaPlanifiee++;
      if (appliquer) {
        // Étalés de 20 s en 20 s : quelques appels par passage du répartiteur.
        await prisma.scheduledJob.create({
          data: { organizationId: l.organizationId, type: "STRUCTURER_LEAD", runAt: new Date(Date.now() + bilan.iaPlanifiee * 20_000), status: "PENDING", payload: { leadId: l.id } },
        });
      }
    }
    process.stdout.write(
      `${JSON.stringify({ mode: appliquer ? "APPLIQUÉ" : "ESSAI (rien écrit ; --appliquer pour écrire)", jours, limite, ...bilan, coutIaEstimeUsd: Math.round(bilan.iaPlanifiee * 0.003 * 1000) / 1000 }, null, 2)}\n`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  process.stderr.write(`✗ ${(e as Error).message}\n`);
  process.exit(1);
});
