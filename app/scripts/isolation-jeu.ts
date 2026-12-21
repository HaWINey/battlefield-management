/**
 * Étape 7 T7.11 — remplit une base JETABLE (migrée) pour le test de bout en bout (scripts/tests-isolation.sh) :
 * organisation A = org_principale, B = créée par creerOrganisation, une ligne de chaque modèle scopé dans A et B
 * (src/lib/organisation/jeu-isolation.ts, marqueurs « MARQUEUR-OPERATRICE-… » dans A), un utilisateur ADMIN membre
 * de B SEULEMENT (mot de passe de test) et un utilisateur de A (nom marqué).
 * Écrit le jeu en JSON (argv[2]) : lignes de A et B par modèle, TOUS les ids des lignes de A (toutes tables).
 * REFUSE toute base qui n'est pas la base jetable du script (nom « isolation » dans DATABASE_URL).
 */
import { writeFileSync } from "node:fs";
import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/prisma";
import { creerOrganisation } from "../src/lib/organisation/creation";
import { fabriquerJeu, MARQUEUR_A, MARQUEUR_B, tableDe } from "../src/lib/organisation/jeu-isolation";
import { ORG_SCOPED_MODELS } from "../src/lib/organisation/modeles";
import { CHART_ACCOUNTS } from "../src/lib/accounting/chart";

const A = "org_principale";

async function main() {
  const sortie = process.argv[2];
  const mdp = process.argv[3];
  if (!sortie || !mdp) throw new Error("usage : isolation-jeu.ts <sortie.json> <mot de passe de test>");
  if (!/@crm-iso-pg-[0-9]+:5432\/isolation/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base jetable de tests-isolation.sh seulement.");

  if ((await prisma.accountTemplate.count()) === 0) {
    await prisma.accountTemplate.createMany({
      data: CHART_ACCOUNTS.map((a) => ({ numero: a.numero, nom: a.nom, type: a.type, sousType: a.sousType, soldeNormal: a.soldeNormal, actif: a.actif ?? true })),
    });
  }
  const uA = await prisma.user.create({
    data: { email: "marqueur-op-a@test.local", name: `${MARQUEUR_A}-User`, passwordHash: "x", role: "ADMIN", memberships: { create: [{ organizationId: A, role: "ADMIN" }] } },
  });
  const uB = await prisma.user.create({
    data: { email: "admin-b@test.local", name: `${MARQUEUR_B}-Admin`, passwordHash: await bcrypt.hash(mdp, 10), role: "ADMIN" },
  });
  const B = (await creerOrganisation({ nom: `${MARQUEUR_B} Entreprise`, proprietaireId: uB.id, par: { id: uB.id, name: "test" } })).organizationId;
  const jeu = await fabriquerJeu(prisma, { A, B }, { [A]: uA.id, [B]: uB.id });
  if (jeu.echecs.length) throw new Error(`Fabrication impossible : ${JSON.stringify(jeu.echecs)}`);

  // Tous les ids des lignes de A (jeu ET lignes posées par les migrations), toutes tables scopées à colonne id.
  const idsA = new Set<string>([uA.id]);
  for (const m of ORG_SCOPED_MODELS) {
    const t = tableDe(m);
    const aId = await prisma.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 AND column_name='id'`, t);
    if (aId[0].n === 0n) continue;
    for (const r of await prisma.$queryRawUnsafe<{ id: string }[]>(`SELECT id FROM public."${t}" WHERE "organizationId" = $1`, A)) idsA.add(r.id);
  }
  const lignes = (org: "A" | "B") => Object.fromEntries([...jeu[org]].map(([m, l]) => [m, l.ligne]));
  const json = JSON.stringify(
    { A, B, userA: uA.id, userB: { id: uB.id, email: uB.email }, lignesA: lignes("A"), lignesB: lignes("B"), idsA: [...idsA], marqueur: MARQUEUR_A },
    (_k, v) => (typeof v === "bigint" ? String(v) : v),
  );
  writeFileSync(sortie, json);
  process.stdout.write(`jeu : ${jeu.A.size} modèles × 2 organisations, ${idsA.size} ids de A\n`);
}

main()
  .catch((e) => {
    process.stderr.write(`${(e as Error).stack}\n`);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
