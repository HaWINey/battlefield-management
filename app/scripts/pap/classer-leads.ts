/**
 * Reclassement des leads existants par type de travaux (plan 18 « Porte-à-porte », ticket T1.6).
 *
 *   scripts/crm-script.sh app/scripts/pap/classer-leads.ts --essai            # rien n'est écrit : répartition + non classés
 *   scripts/crm-script.sh app/scripts/pap/classer-leads.ts --appliquer        # écrit les types trouvés par les règles
 *   options : --ia (cas ambigus lus par l'IA tout de suite, « categorie_lead », ≈ 0,0007 $ US par lead ; sans --ia, en
 *             --appliquer, ils passent par un job STRUCTURER_LEAD { categorie: true }) ; --org=<organizationId> ;
 *             --limite=2000 ; --json (rapport complet en JSON)
 *
 * - Un type choisi À LA MAIN sur la fiche (details.categorieManuelle) n'est jamais remplacé ; sans résultat, le type déjà
 *   posé est gardé. Les types de départ sont semés par --appliquer seulement (en essai, ils sont pris en mémoire).
 * - --essai --ia appelle vraiment l'IA (coût réel cumulé dans ia:cout, seule écriture) sans écrire aucun type.
 * - IDEMPOTENT : relancé, il ne change que ce qui doit l'être (categorieTravauxId écrit en SQL, updatedAt intact).
 */
import { prisma } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { CATEGORIES_DEPART, assurerCategories, categoriesDe, classerLead, type CategorieLue, type ResultatClassement } from "@/lib/leads/categorie";

const arg = (nom: string) => process.argv.find((a) => a.startsWith(`--${nom}=`))?.split("=")[1];
const drapeau = (nom: string) => process.argv.includes(`--${nom}`);
const ecrire = (t: string) => process.stdout.write(`${t}\n`);

async function typesPourEssai(org: string): Promise<CategorieLue[]> {
  const existants = await prismaPourOrg(prisma, org).categorieTravaux.findMany({
    where: { organizationId: org, actif: true },
    orderBy: { ordre: "asc" },
    select: { id: true, code: true, libelle: true, couleur: true, icone: true, ordre: true, actif: true, motsCles: true },
  });
  if (existants.length) return existants;
  return CATEGORIES_DEPART.map((c) => ({ ...c, id: `depart:${c.code}`, actif: true }));
}

async function main() {
  const essai = drapeau("essai");
  const appliquer = drapeau("appliquer");
  if (essai === appliquer) {
    process.stderr.write("✗ Choisir --essai (rien n'est écrit) ou --appliquer.\n");
    process.exit(2);
  }
  const ia = drapeau("ia");
  const limite = Math.min(20000, Math.max(1, Number(arg("limite") ?? 2000)));
  const orgs = arg("org") ? [arg("org")!] : (await prisma.organization.findMany({ select: { id: true } })).map((o) => o.id);

  const parType: Record<string, number> = {};
  const parMethode: Record<string, number> = {};
  const nonClasses: { org: string; id: string; titre: string; raison: string }[] = [];
  const changements: { id: string; titre: string; code: string | null; methode: string; trouves?: Record<string, string[]> }[] = [];
  let vus = 0;
  let coutUsd = 0;
  let aTrancher = 0;

  for (const org of orgs) {
    await avecOrganisation(org, async () => {
      if (appliquer) await assurerCategories(org);
      const cats = appliquer ? await categoriesDe(org, { actifsSeulement: true }) : await typesPourEssai(org);
      const libelle = new Map(cats.map((c) => [c.code, c.libelle]));
      const leads = await prismaPourOrg(prisma, org).lead.findMany({
        where: { organizationId: org },
        select: { id: true, title: true },
        orderBy: { createdAt: "asc" },
        take: limite,
      });
      for (const l of leads) {
        vus++;
        let r: ResultatClassement;
        try {
          r = await classerLead(org, l.id, { ia: ia ? true : "job", ecrire: appliquer, categories: cats });
        } catch (e) {
          r = { methode: "aucun", code: null, ecrit: false };
          nonClasses.push({ org, id: l.id, titre: l.title, raison: `erreur IA : ${(e as Error).message.slice(0, 120)}` });
          parMethode.erreur = (parMethode.erreur ?? 0) + 1;
          parType["(non classé)"] = (parType["(non classé)"] ?? 0) + 1;
          continue;
        }
        coutUsd += r.coutUsd ?? 0;
        parMethode[r.methode] = (parMethode[r.methode] ?? 0) + 1;
        const cle = r.code ? (libelle.get(r.code) ?? r.code) : "(non classé)";
        parType[cle] = (parType[cle] ?? 0) + 1;
        if (r.methode === "ia-planifiee") aTrancher++;
        if (r.ecrit || (essai && r.code)) changements.push({ id: l.id, titre: l.title, code: r.code, methode: r.methode, trouves: r.trouves });
        if (!r.code) {
          const raison =
            r.raison ? r.raison
            : r.methode === "ia-planifiee" ? (appliquer ? "ambigu : job IA planifié" : "ambigu : à trancher par l'IA (--ia)")
            : r.methode === "aucun" ? (r.trouves && Object.keys(r.trouves).length ? `IA sans réponse (${JSON.stringify(r.trouves)})` : "aucun texte de projet")
            : r.methode;
          nonClasses.push({ org, id: l.id, titre: l.title, raison });
        }
      }
    });
  }

  const rapport = {
    mode: appliquer ? "APPLIQUÉ" : "ESSAI (rien écrit)",
    ia: ia ? "tout de suite" : appliquer ? "job STRUCTURER_LEAD" : "non (compte seulement)",
    vus,
    parType,
    parMethode,
    nonClasses: nonClasses.length,
    pourcentageNonClasses: vus ? Math.round((nonClasses.length / vus) * 1000) / 10 : 0,
    coutIaReelUsd: Math.round(coutUsd * 10000) / 10000,
    coutIaEstimeRestantUsd: Math.round(aTrancher * 0.0007 * 10000) / 10000,
  };
  if (drapeau("json")) {
    ecrire(JSON.stringify({ ...rapport, detailNonClasses: nonClasses, changements }, null, 2));
  } else {
    ecrire(JSON.stringify(rapport, null, 2));
    ecrire("\nNon classés :");
    for (const n of nonClasses) ecrire(`  - ${n.titre} (${n.id}) : ${n.raison}`);
  }
}

main()
  .catch((e) => {
    process.stderr.write(`✗ ${(e as Error).message}\n`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
