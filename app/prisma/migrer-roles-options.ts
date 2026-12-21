/**
 * Plan 24 : rôles des options (BASE / CHOIX / AJOUT) des soumissions existantes NON signées.
 *   scripts/crm-script.sh app/prisma/migrer-roles-options.ts              → ESSAI À BLANC (rien n'est écrit, défaut)
 *   … --appliquer                                                          → écrit les rôles proposés
 *   … --appliquer --seulement SOU-2026-0098,SOU-2026-0111                  → seulement ces soumissions
 * Règles (lib/soumissions/montants.ts → proposerRoles) : une seule ligne → BASE ; « Ajout / En extra / en option » →
 * AJOUT ; autres lignes : deux ou plus → CHOIX « disposition », une seule → BASE ; gammes → CHOIX « gamme ».
 * Idempotent : une soumission déjà configurée (une ligne avec un rôle) n'est pas touchée. Jamais une soumission signée,
 * jamais un forfait (choix exclusifs d'avant). Écrit sur les lignes ET dans le brouillon (aiDraft.draft.options, par
 * numéro) pour que la regénération du PDF garde les rôles. Les « requiert » et l'option recommandée restent à poser par
 * L'admin (devis_options_configurer). Aucun PDF refait, rien n'est envoyé.
 */
import { PrismaClient, type Prisma } from "@prisma/client";
import { reglesOptions } from "../src/lib/soumissions/montants";

const APPLIQUER = process.argv.includes("--appliquer");
const iSeul = process.argv.indexOf("--seulement");
const SEULEMENT = iSeul > 0 ? new Set((process.argv[iSeul + 1] ?? "").split(",").map((s) => s.trim()).filter(Boolean)) : null;

const db = new PrismaClient();

async function main() {
  const lire = (avecRoles: boolean) => db.quote.findMany({
    where: { signedAt: null, status: { in: ["BROUILLON", "ENVOYE"] } },
    select: { id: true, numero: true, status: true, organizationId: true, aiDraft: true, client: { select: { name: true } }, lead: { select: { title: true } }, lignes: { orderBy: { ordre: "asc" }, select: { id: true, description: true, montant: true, ...(avecRoles ? { role: true, groupe: true, requiert: true, parDefaut: true } : {}) } } },
    orderBy: { numero: "asc" },
  });
  // Base pas encore migrée (essai à blanc avant le déploiement) : les colonnes de rôles n'existent pas encore.
  const quotes = await lire(true).catch((e: { code?: string }) => {
    if (e?.code !== "P2022" || APPLIQUER) throw e;
    console.log("(colonnes de rôles absentes : base pas encore migrée, lecture sans les rôles)");
    return lire(false);
  });
  let aEcrire = 0;
  for (const q of quotes) {
    if (SEULEMENT && !SEULEMENT.has(q.numero)) continue;
    if (q.lignes.length < 2) continue;
    const lignes = q.lignes.map((l) => ({ ...l, montant: Number(l.montant) }));
    if (lignes.some((l) => l.montant < 0) && !lignes.some((l) => /^forfait\s*\(/i.test(l.description))) {
      console.log(`! ${q.numero} : option à montant négatif (rabais en option) — à régler à la main, rien n'est écrit`);
      continue;
    }
    const structure = (q.aiDraft as { draft?: { structure?: string } } | null)?.draft?.structure ?? null;
    const r = reglesOptions(lignes, { structure });
    if (r.source !== "deduit") {
      if (r.source === "configure") console.log(`= ${q.numero} déjà configurée`);
      continue;
    }
    aEcrire++;
    console.log(`\n${q.numero} (${q.status}) — ${q.client?.name ?? q.lead?.title ?? "?"}`);
    for (const o of r.options) {
      console.log(`  ${o.role.padEnd(5)} ${(o.groupe ?? "").padEnd(11)} ${String(o.montant).padStart(10)} $  ${o.description.slice(0, 90)}`);
    }
    if (!APPLIQUER) continue;
    const parNumero = new Map(r.options.filter((o) => o.numero != null).map((o) => [o.numero!, o]));
    const brouillon = q.aiDraft as { draft?: { options?: { numero: number }[] } } | null;
    const draft = brouillon?.draft?.options
      ? { ...brouillon, draft: { ...brouillon.draft, options: brouillon.draft.options.map((op) => { const o = parNumero.get(op.numero); return o ? { ...op, role: o.role, groupe: o.groupe, requiert: o.requiert, parDefaut: o.parDefaut } : op; }) } }
      : null;
    await db.$transaction([
      ...r.options.map((o) => db.quoteLineItem.update({ where: { id: o.id }, data: { role: o.role, groupe: o.groupe, requiert: o.requiert, parDefaut: o.parDefaut } })),
      ...(draft ? [db.quote.update({ where: { id: q.id }, data: { aiDraft: draft as unknown as Prisma.InputJsonValue } })] : []),
    ]);
    console.log("  ✓ écrit");
  }
  console.log(`\n${aEcrire} soumission(s) ${APPLIQUER ? "configurée(s)" : "à configurer (ESSAI À BLANC : rien n'est écrit ; --appliquer pour écrire)"}.`);
}

main().finally(() => db.$disconnect());
