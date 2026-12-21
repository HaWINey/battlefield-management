/**
 * Import de l'historique (lot H4) — saisie TRIMESTRIELLE de l'indice des prix de la construction (table de plateforme
 * IndicePrix, aucune organisation). Série par défaut IPPCR_QC : indice des prix de la construction de bâtiments
 * résidentiels, Statistique Canada, RMR de Québec (décision 5 du plan). Sans valeur saisie, l'ajustement se replie sur
 * 4 %/an (lib/historique/inflation.ts).
 *
 *   scripts/crm-script.sh app/scripts/indice-prix.ts 2026-07 168.4 [2026-08 169.0 …]
 *   scripts/crm-script.sh app/scripts/indice-prix.ts --liste
 */
import { prisma } from "../src/lib/prisma";
import { enregistrerIndice, indicesPrix } from "../src/lib/historique/estimateur-donnees";

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === "--liste" || !args.length) {
    for (const i of await indicesPrix()) process.stdout.write(`${i.mois}\t${i.valeur}\n`);
    return;
  }
  if (args.length % 2) throw new Error("Paires attendues : AAAA-MM valeur [AAAA-MM valeur …]");
  for (let i = 0; i < args.length; i += 2) {
    await enregistrerIndice(args[i], Number(args[i + 1].replace(",", ".")), "Statistique Canada (saisie manuelle)");
    process.stdout.write(`✓ ${args[i]} = ${args[i + 1]}\n`);
  }
}

main().finally(() => prisma.$disconnect());
