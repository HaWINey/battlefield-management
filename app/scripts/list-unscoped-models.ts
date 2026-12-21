/**
 * Inventaire multi-entreprise (étape 7, T7.1) — lecture seule, aucune base requise.
 *
 *   npx tsx scripts/list-unscoped-models.ts [--json] [--src src]
 *
 * Lit le DMMF Prisma (Prisma.dmmf.datamodel.models) et sort :
 *  1. les modèles SANS organizationId, rangés par lot de migration (T7.2–T7.6) ;
 *  2. les contraintes uniques globales de ces modèles (à rendre composites avec organizationId) ;
 *  3. pour chaque lot, le nombre de fichiers de src/ qui appellent ses délégués Prisma ;
 *  4. les requêtes qui échappent à l'extension (new PrismaClient, $queryRaw, $executeRaw…).
 *
 * Le découpage en lots est dans src/lib/organisation/lots.ts (source du test R2) : un modèle absent
 * de toutes les listes est signalé « non classé ».
 */
import { Prisma } from "@prisma/client";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { ORG_SCOPED_MODELS } from "../src/lib/organisation/contexte";
import { HORS_ORGANISATION, LOTS_A_FAIRE, LOTS_FAITS } from "../src/lib/organisation/lots";

/** Uniques qui restent GLOBALES exprès : jetons aléatoires et identifiants de fournisseurs externes (lus sans organisation). */
const GLOBALES_VOULUES = new Set(["PartageFichier.jeton", "JetonActivation.empreinte", "PushAbonnement.endpoint", "SousTraitantMessage.providerId", "ReferrerMessage.providerId", "SiteVue.id"]);

const FK_SANS_RELATION = new Set(["TaskProductivityObservation.scheduleTaskId", "Estimate.quoteId"]);

const OPERATIONS = "findMany|findFirst|findFirstOrThrow|findUnique|findUniqueOrThrow|create|createMany|createManyAndReturn|update|updateMany|upsert|delete|deleteMany|count|aggregate|groupBy";
const delegue = (m: string) => m.charAt(0).toLowerCase() + m.slice(1);

function fichiers(dir: string): string[] {
  const out: string[] = [];
  for (const n of readdirSync(dir)) {
    if (n === "node_modules" || n.startsWith(".")) continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) out.push(...fichiers(p));
    else if (/\.(ts|tsx)$/.test(n)) out.push(p);
  }
  return out;
}

export function inventaire(srcDir = "src") {
  const modeles = Prisma.dmmf.datamodel.models;
  const sansOrg = modeles.filter((m) => !m.fields.some((f) => f.name === "organizationId"));
  const avecOrg = modeles.filter((m) => m.fields.some((f) => f.name === "organizationId")).map((m) => m.name);
  const tousLots = [...LOTS_FAITS, ...LOTS_A_FAIRE];
  const nonClasses = modeles.map((m) => m.name).filter((n) => !HORS_ORGANISATION[n] && !(ORG_SCOPED_MODELS as readonly string[]).includes(n) && !tousLots.some((l) => l.modeles.includes(n)));

  // Uniques des modèles à scoper : @unique, @@unique et @id « métier » (clé sans valeur par défaut).
  const uniques = modeles
    .filter((m) => !HORS_ORGANISATION[m.name])
    .flatMap((m) => {
      // Clé étrangère vers un modèle SCOPÉ (déjà propre à une organisation) : l'unique peut rester globale.
      // Vers User (hors organisation) : non, un utilisateur peut être membre de plusieurs organisations.
      const fk = new Set(m.fields.filter((f) => f.relationFromFields?.length && !HORS_ORGANISATION[f.type]).flatMap((f) => f.relationFromFields ?? []));
      // Colonnes d'id d'un modèle scopé SANS relation Prisma déclarée (relevé à la main).
      const fkSansRelation = (c: string) => FK_SANS_RELATION.has(`${m.name}.${c}`);
      const brut = [
        ...m.fields.filter((f) => f.isUnique && !f.isId).map((f) => ({ champs: [f.name], id: false })),
        ...m.fields.filter((f) => f.isId && !f.hasDefaultValue && !(f.relationFromFields?.length)).map((f) => ({ champs: [f.name], id: true })),
        ...m.uniqueFields.map((c) => ({ champs: [...c], id: false })),
        ...(m.primaryKey ? [{ champs: [...m.primaryKey.fields], id: true }] : []),
      ];
      return brut.map((u) => {
        const nom = `${m.name}.${u.champs.join("+")}`;
        const statut = u.champs.includes("organizationId")
          ? "deja-composite"
          : GLOBALES_VOULUES.has(nom)
            ? "globale-voulue"
            : u.champs.some((c) => fk.has(c) || fkSansRelation(c))
              ? "cle-etrangere"
              : "a-rendre-composite";
        return { modele: m.name, champs: u.champs, id: u.id, statut };
      });
    });

  const sources = fichiers(srcDir).map((p) => ({ p: relative(process.cwd(), p), t: readFileSync(p, "utf8") }));
  const prod = sources.filter((s) => !/\.test\.tsx?$/.test(s.p));
  const usage = (m: string) => {
    const re = new RegExp(`\\.${delegue(m)}\\.(${OPERATIONS})\\b`);
    return prod.filter((s) => re.test(s.t)).map((s) => s.p);
  };
  const lots = tousLots.map((l) => {
    const fichiersLot = new Set(l.modeles.flatMap(usage));
    return {
      code: l.code, ticket: l.ticket, nom: l.nom, fait: LOTS_FAITS.includes(l), modeles: l.modeles.length, fichiers: fichiersLot.size,
      composites: uniques.filter((u) => l.modeles.includes(u.modele) && u.statut === "a-rendre-composite").length,
      detail: l.modeles.map((n) => ({ modele: n, fichiers: usage(n).length })),
    };
  });

  const brut = prod.flatMap((s) =>
    s.t.split("\n").flatMap((ligne, i) => (/new PrismaClient|\$queryRaw|\$executeRaw/.test(ligne) ? [{ fichier: s.p, ligne: i + 1, texte: ligne.trim().slice(0, 140) }] : [])),
  );
  return {
    total: modeles.length,
    avecOrganisation: avecOrg,
    scopes: [...ORG_SCOPED_MODELS],
    horsOrganisation: Object.keys(HORS_ORGANISATION).filter((n) => modeles.some((m) => m.name === n)),
    sansOrganisation: sansOrg.length,
    aMigrer: sansOrg.filter((m) => !HORS_ORGANISATION[m.name]).length,
    fichiersSource: prod.length,
    nonClasses,
    uniques,
    lots,
    brut,
  };
}

if (process.argv[1]?.endsWith("list-unscoped-models.ts")) {
  const i = process.argv.indexOf("--src");
  const r = inventaire(i > 0 ? process.argv[i + 1] : "src");
  if (process.argv.includes("--json")) {
    process.stdout.write(JSON.stringify(r, null, 2) + "\n");
  } else {
    console.log(`Modèles : ${r.total} ; avec organizationId : ${r.avecOrganisation.length} (${r.avecOrganisation.join(", ")})`);
    console.log(`Dans ORG_SCOPED_MODELS : ${r.scopes.join(", ")}`);
    console.log(`Sans organizationId : ${r.sansOrganisation} dont hors organisation ${r.horsOrganisation.length} (${r.horsOrganisation.join(", ")}) → à migrer : ${r.aMigrer}`);
    if (r.nonClasses.length) console.log(`⚠ Non classés (rangés dans « reste ») : ${r.nonClasses.join(", ")}`);
    console.log("\nLots :");
    for (const l of r.lots) {
      console.log(`  ${l.code} (${l.ticket}) ${l.nom}${l.fait ? " [FAIT]" : ""} : ${l.modeles} modèles, ${l.fichiers} fichiers, ${l.composites} uniques à rendre composites`);
      console.log(`      ${l.detail.map((d) => `${d.modele}(${d.fichiers})`).join(" ")}`);
    }
    const parStatut = (st: string) => r.uniques.filter((u) => u.statut === st);
    for (const [st, titre] of [["a-rendre-composite", "À rendre composites (clé métier)"], ["cle-etrangere", "Globales OK (contiennent une clé étrangère, déjà propre à une organisation)"], ["globale-voulue", "Globales voulues (jetons, identifiants externes)"], ["deja-composite", "Déjà composites"]]) {
      const l = parStatut(st);
      console.log(`\n${titre} : ${l.length}`);
      for (const u of l) console.log(`  ${u.modele}.${u.champs.join("+")}${u.id ? " (@id)" : ""}`);
    }
    console.log(`\nRequêtes hors extension (new PrismaClient / $queryRaw / $executeRaw) : ${r.brut.length}`);
    for (const b of r.brut) console.log(`  ${b.fichier}:${b.ligne}  ${b.texte}`);
  }
}
